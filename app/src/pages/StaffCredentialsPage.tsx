import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, KeyRound, RefreshCw, Search, ShieldCheck } from 'lucide-react';
import { EmptyState, ErrorState, LoadingState, SuccessMessage } from '../components/Feedback';
import { useAuth } from '../contexts/AuthContext';
import { requireSupabase } from '../lib/supabase';
import { createTeacherLoginPdf, type TeacherLoginPdfFeature } from '../lib/teacher-login-pdf';
import { archiveTeacherLoginPdf, downloadArchivedTeacherLoginPdf } from '../lib/teacher-login-pdf-archive';

type TeacherCredentialRow = {
  teacherId: string;
  name: string;
  employeeNumber: string;
  active: boolean;
  hasCredentials: boolean;
  loginIdentifier: string | null;
  mustChangePassword: boolean | null;
  handoverExpiresAt: string | null;
  hasArchivedPdf: boolean;
};

function isTeacherCredentialRow(value: unknown): value is TeacherCredentialRow {
  if (!value || typeof value !== 'object') return false;
  const row = value as Partial<TeacherCredentialRow>;
  return typeof row.teacherId === 'string'
    && typeof row.name === 'string'
    && typeof row.employeeNumber === 'string'
    && typeof row.active === 'boolean'
    && typeof row.hasCredentials === 'boolean'
    && (typeof row.loginIdentifier === 'string' || row.loginIdentifier === null)
    && (typeof row.mustChangePassword === 'boolean' || row.mustChangePassword === null)
    && (typeof row.handoverExpiresAt === 'string' || row.handoverExpiresAt === null)
    && typeof row.hasArchivedPdf === 'boolean';
}

function isTeacherPdfFeature(value: unknown): value is TeacherLoginPdfFeature {
  if (!value || typeof value !== 'object') return false;
  const feature = value as Partial<TeacherLoginPdfFeature>;
  return typeof feature.key === 'string'
    && typeof feature.title === 'string'
    && typeof feature.introduction === 'string'
    && Array.isArray(feature.steps)
    && feature.steps.every((step) => typeof step === 'string')
    && typeof feature.tip === 'string';
}

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

function expiryLabel(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Expiry unavailable'
    : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

export function StaffCredentialsPage() {
  const { activeMembership } = useAuth();
  const schoolId = activeMembership?.school_id;
  const isAdmin = activeMembership?.role === 'school_admin';
  const [teachers, setTeachers] = useState<TeacherCredentialRow[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [workingTeacherId, setWorkingTeacherId] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadTeachers = useCallback(async () => {
    if (!schoolId || !isAdmin) {
      setTeachers([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const { data, error: invokeError } = await requireSupabase().functions.invoke('teacher-credential-setup', {
        body: { schoolId, mode: 'list' },
      });
      if (invokeError) throw invokeError;
      if (data?.error) throw new Error(data.error);
      if (!data || !Array.isArray(data.teachers) || !data.teachers.every(isTeacherCredentialRow)) {
        throw new Error('Staff credential directory returned an invalid response.');
      }
      setTeachers(data.teachers);
    } catch (loadError) {
      setError(errorMessage(loadError, 'Could not load teacher credential records.'));
    } finally {
      setLoading(false);
    }
  }, [schoolId, isAdmin]);

  useEffect(() => {
    void loadTeachers();
  }, [loadTeachers]);

  const filteredTeachers = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return teachers.filter((teacher) => !needle
      || `${teacher.name} ${teacher.employeeNumber} ${teacher.loginIdentifier ?? ''}`.toLowerCase().includes(needle));
  }, [teachers, query]);
  const issuedCount = teachers.filter((teacher) => teacher.hasCredentials).length;
  const activeCount = teachers.filter((teacher) => teacher.active).length;

  async function createCredentials(teacher: TeacherCredentialRow) {
    if (!schoolId || !teacher.active) return;
    const mode = teacher.hasCredentials ? 'reset' : 'provision';
    if (mode === 'reset'
      && !window.confirm(`Reset ${teacher.name}’s teacher portal password and replace their saved PDF?`)) {
      return;
    }

    setWorkingTeacherId(teacher.teacherId);
    setError('');
    setNotice('');
    try {
      const { data, error: invokeError } = await requireSupabase().functions.invoke('teacher-credential-setup', {
        body: { schoolId, teacherId: teacher.teacherId, mode },
      });
      if (invokeError) throw invokeError;
      if (data?.error) throw new Error(data.error);
      if (!data || typeof data.teacherId !== 'string'
        || typeof data.name !== 'string'
        || typeof data.employeeNumber !== 'string'
        || typeof data.loginIdentifier !== 'string'
        || typeof data.temporaryPassword !== 'string'
        || typeof data.expiresAt !== 'string'
        || !data.school || typeof data.school !== 'object'
        || !Array.isArray(data.features)
        || !data.features.every(isTeacherPdfFeature)) {
        throw new Error('Teacher credential setup returned an invalid response.');
      }

      const schoolData = data.school as Record<string, unknown>;
      const { doc, filename } = await createTeacherLoginPdf({
        teacherId: data.teacherId,
        name: data.name,
        employeeNumber: data.employeeNumber,
        loginIdentifier: data.loginIdentifier,
        temporaryPassword: data.temporaryPassword,
        expiresAt: data.expiresAt,
      }, {
        name: typeof schoolData.name === 'string' ? schoolData.name : activeMembership?.school.name ?? 'School',
        contactEmail: typeof schoolData.contact_email === 'string' ? schoolData.contact_email : null,
        contactPhone: typeof schoolData.contact_phone === 'string' ? schoolData.contact_phone : null,
        address: typeof schoolData.address === 'string' ? schoolData.address : null,
        website: typeof schoolData.website === 'string' ? schoolData.website : null,
        primaryColor: typeof schoolData.primary_color === 'string' ? schoolData.primary_color : null,
        logoUrl: typeof schoolData.logo_path === 'string' ? schoolData.logo_path : null,
        timezone: typeof schoolData.timezone === 'string' ? schoolData.timezone : null,
      }, data.features, `${window.location.origin}/login`);

      const pdf = new Uint8Array(doc.output('arraybuffer'));
      doc.save(filename);
      setTeachers((current) => current.map((row) => row.teacherId === teacher.teacherId
        ? {
          ...row,
          hasCredentials: true,
          loginIdentifier: data.loginIdentifier,
          mustChangePassword: true,
          handoverExpiresAt: data.expiresAt,
          hasArchivedPdf: false,
        }
        : row));

      try {
        await archiveTeacherLoginPdf(schoolId, teacher.teacherId, pdf);
        setTeachers((current) => current.map((row) => row.teacherId === teacher.teacherId
          ? { ...row, hasArchivedPdf: true }
          : row));
        setNotice(`Credentials and the current feature guide for ${data.name} were downloaded and securely archived.`);
      } catch (archiveError) {
        setError(`The credentials PDF was downloaded, but its encrypted archive failed: ${errorMessage(archiveError, 'Archive failed.')}`);
      }
    } catch (credentialError) {
      setError(errorMessage(credentialError, 'Teacher credentials could not be generated.'));
    } finally {
      setWorkingTeacherId('');
    }
  }

  async function downloadPdf(teacher: TeacherCredentialRow) {
    if (!schoolId || !teacher.hasArchivedPdf) return;
    if (!window.confirm('This archived PDF contains a temporary password that may no longer work. Continue with the download?')) return;
    setError('');
    setNotice('');
    setWorkingTeacherId(teacher.teacherId);
    try {
      await downloadArchivedTeacherLoginPdf(schoolId, teacher.teacherId);
    } catch (downloadError) {
      setError(errorMessage(downloadError, 'The archived teacher login PDF could not be downloaded.'));
    } finally {
      setWorkingTeacherId('');
    }
  }

  if (!isAdmin) {
    return <div className="page-stack"><ErrorState message="Only a school administrator can create or download staff login credentials." /></div>;
  }

  return <div className="page-stack staff-credentials-page">
    <header className="page-heading">
      <div>
        <span className="eyebrow">{activeMembership?.school.name}</span>
        <h1>Staff login credentials</h1>
        <p>Generate teacher portal credentials and secure PDFs. Students and their credential records are not included here.</p>
      </div>
      <button className="button button-quiet" type="button" onClick={() => void loadTeachers()} disabled={loading || Boolean(workingTeacherId)}>
        <RefreshCw size={15} />Refresh
      </button>
    </header>

    {error && <ErrorState message={error} />}
    {notice && <SuccessMessage message={notice} />}

    <section className="staff-credential-overview" aria-label="Staff credential status">
      <article><span>Teacher profiles</span><strong>{teachers.length}</strong></article>
      <article><span>Active teachers</span><strong>{activeCount}</strong></article>
      <article><span>Credentials issued</span><strong>{issuedCount}</strong></article>
      <p><ShieldCheck size={16} />Temporary passwords expire on the configured schedule and must be changed at first sign-in. Saved PDFs are encrypted.</p>
    </section>

    <section className="content-card staff-credentials-card">
      <div className="section-heading">
        <div><span className="eyebrow">Teacher accounts</span><h2>Generate credentials and PDFs</h2></div>
        <KeyRound size={18} className="muted-icon" />
      </div>
      <label className="table-search staff-credentials-search">
        <Search size={16} />
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search teacher name, ID, or login" aria-label="Search staff credential records" />
      </label>

      {loading ? <LoadingState label="Loading staff credential records…" />
        : filteredTeachers.length === 0
          ? <EmptyState title={query ? 'No matching teachers' : 'No teacher profiles found'} detail={query ? 'Try another name, employee ID, or login.' : 'Create teacher profiles in Staff & teachers before issuing credentials.'} />
          : <div className="accounting-table-wrap">
            <table className="accounting-table staff-credentials-table">
              <thead><tr><th>Teacher</th><th>Employee ID</th><th>Portal login</th><th>Credential status</th><th>Actions</th></tr></thead>
              <tbody>
                {filteredTeachers.map((teacher) => <tr key={teacher.teacherId}>
                  <td><strong>{teacher.name}</strong>{!teacher.active && <small className="staff-credential-inactive">Inactive profile</small>}</td>
                  <td>{teacher.employeeNumber || 'ID required'}</td>
                  <td className="staff-credential-login">{teacher.loginIdentifier ?? 'Not generated'}</td>
                  <td>
                    {!teacher.hasCredentials ? 'Not issued'
                      : teacher.mustChangePassword
                        ? `Temporary password · ${teacher.handoverExpiresAt ? expiryLabel(teacher.handoverExpiresAt) : 'expiry unavailable'}`
                        : 'Password changed'}
                  </td>
                  <td>
                    <div className="staff-credentials-actions">
                      <button
                        className={`button ${teacher.hasCredentials ? 'button-quiet' : 'button-primary'}`}
                        type="button"
                        onClick={() => void createCredentials(teacher)}
                        disabled={!teacher.active || Boolean(workingTeacherId)}
                      >
                        <KeyRound size={14} />
                        {workingTeacherId === teacher.teacherId
                          ? 'Preparing PDF…'
                          : teacher.hasCredentials ? 'Reset & generate PDF' : 'Generate credentials'}
                      </button>
                      {teacher.hasArchivedPdf && <button
                        className="button button-quiet"
                        type="button"
                        onClick={() => void downloadPdf(teacher)}
                        disabled={Boolean(workingTeacherId)}
                      >
                        <Download size={14} />Saved PDF
                      </button>}
                    </div>
                  </td>
                </tr>)}
              </tbody>
            </table>
          </div>}
    </section>
  </div>;
}
