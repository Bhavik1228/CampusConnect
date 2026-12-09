import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Bell, GraduationCap, Mail, RefreshCw, ShieldCheck, Trash2, UserRound } from 'lucide-react';
import { ErrorState, LoadingState } from '../components/Feedback';
import { requireSupabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';

type StudentRow = {
  id: string;
  student_number: string;
  first_name: string;
  last_name: string;
  email: string | null;
  class_id: string | null;
  school_classes: { name: string } | null;
  has_credential: boolean;
};

type CredentialPreview = {
  student_id: string;
  student_number: string;
  name: string;
  email: string;
  temporary_password: string;
};

const EMPTY_FORM = { subdomain: '' };

export function StudentCredentialSetupPage() {
  const { activeMembership, user } = useAuth();
  const schoolId = activeMembership?.school_id;
  const isAdmin = activeMembership?.role === 'school_admin';
  const [students, setStudents] = useState<StudentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [generated, setGenerated] = useState<CredentialPreview[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [form, setForm] = useState({ subdomain: '' });

  const loadStudents = useCallback(async () => {
    if (!schoolId) return;
    setLoading(true);
    setError('');
    try {
      const client = requireSupabase();
      const [studentsResult, credentialsResult] = await Promise.all([
        client.from('students')
          .select('id, student_number, first_name, last_name, email, class_id, school_classes(name)')
          .eq('school_id', schoolId)
          .order('last_name').order('first_name'),
        client.from('student_credentials')
          .select('student_id')
          .eq('school_id', schoolId),
      ]);
      if (studentsResult.error) throw studentsResult.error;
      if (credentialsResult.error) throw credentialsResult.error;

      const credentialStudentIds = new Set((credentialsResult.data ?? []).map((row) => row.student_id));
      const rows = (studentsResult.data ?? []).map((student) => ({
        ...student,
        has_credential: credentialStudentIds.has(student.id),
      })) as StudentRow[];
      setStudents(rows);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load students.');
    } finally {
      setLoading(false);
    }
  }, [schoolId]);

  useEffect(() => { void loadStudents(); }, [loadStudents]);

  const studentsWithoutCredentials = students.filter((student) => !student.has_credential);
  const allHaveCredentials = students.length > 0 && studentsWithoutCredentials.length === 0;

  async function generateCredentials(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!schoolId || !user) return;
    if (!form.subdomain.trim()) {
      setError('Please enter the school subdomain.');
      return;
    }
    if (studentsWithoutCredentials.length === 0) return;
    setGenerating(true);
    setError('');
    try {
      const client = requireSupabase();
      const { data, error: invokeError } = await client.functions.invoke('student-credential-setup', {
        body: {
          schoolId,
          subdomain: form.subdomain.trim().toLowerCase().replace(/[^a-z0-9-]/g, '-'),
        },
      });
      if (invokeError) throw invokeError;
      if (data?.error) throw new Error(data.error);
      const previews = (data?.previews ?? []) as CredentialPreview[];
      setGenerated(previews);
      setNotice(`Credentials generated for ${previews.length} student${previews.length === 1 ? '' : 's'}. Temporary passwords are shown below — copy them now, they won't be shown again.`);
      await loadStudents();
    } catch (invokeError) {
      setError(invokeError instanceof Error ? invokeError.message : 'Could not generate credentials.');
    } finally {
      setGenerating(false);
    }
  }

  async function regenerateStudent(studentId: string) {
    if (!schoolId || !user) return;
    setGenerating(true);
    setError('');
    try {
      const client = requireSupabase();
      const { data, error: invokeError } = await client.functions.invoke('student-credential-setup', {
        body: {
          schoolId,
          subdomain: form.subdomain.trim().toLowerCase().replace(/[^a-z0-9-]/g, '-'),
          studentIds: [studentId],
        },
      });
      if (invokeError) throw invokeError;
      if (data?.error) throw new Error(data.error);
      const previews = (data?.previews ?? []) as CredentialPreview[];
      setGenerated(previews);
      setNotice('Credential regenerated. Copy the temporary password now.');
      await loadStudents();
    } catch (invokeError) {
      setError(invokeError instanceof Error ? invokeError.message : 'Could not regenerate credential.');
    } finally {
      setGenerating(false);
    }
  }

  const subdomainLabel = schoolId ? `${form.subdomain || 'school'}.campusconnect.example` : '';

  return (
    <main className="page-stack">
      <header className="page-heading">
        <div>
          <span className="eyebrow">Student account setup</span>
          <h1>Generate student login credentials</h1>
          <p>Create Campus Connect accounts for students who don't have one yet. Each student gets a one-time login email with a temporary password.</p>
        </div>
      </header>
      {error && <ErrorState message={error} />}
      {notice && <p className="inline-success" role="status">{notice}</p>}
      {!isAdmin && <ErrorState message="Only a school administrator can generate student credentials." />}
      {loading ? <LoadingState label="Loading students…" /> : allHaveCredentials && (
        <div className="content-card">
          <ShieldCheck size={20} />
          <div>
            <strong>All students have accounts.</strong>
            <p>The credential generation button will no longer appear. New students admitted to this school will need accounts created individually.</p>
          </div>
          <button className="button button-quiet" onClick={() => void loadStudents()}><RefreshCw size={15} /> Refresh</button>
        </div>
      )}
      {!allHaveCredentials && isAdmin && <>
        <section className="content-card">
          <div className="section-heading">
            <div>
              <span className="eyebrow">School subdomain</span>
              <h2>Configure email domain</h2>
              <p>Student login emails use this subdomain. Example: <code>{subdomainLabel || 's12345john@school.campusconnect.example'}</code></p>
            </div>
          </div>
          <form className="accounting-form" onSubmit={generateCredentials}>
            <label className="field">
              <span>School subdomain</span>
              <input required maxLength={60} value={form.subdomain} onChange={(event) => setForm((current) => ({ ...current, subdomain: event.target.value }))} placeholder="myschool" />
              <small>Only lowercase letters, numbers, and hyphens. This becomes the part before @ in student login emails.</small>
            </label>
            <p className="accounting-help">
              Generated email format: <code>s{studentNumber}{firstName}@{subdomain}</code>
              <br />
              Students receive a temporary password by email and must change it on first login.
            </p>
            {studentsWithoutCredentials.length > 0 && (
              <div className="staff-form-actions">
                <button className="button button-primary" type="submit" disabled={generating || !form.subdomain.trim()}>
                  {generating ? 'Generating…' : `Generate credentials for ${studentsWithoutCredentials.length} student${studentsWithoutCredentials.length === 1 ? '' : 's'}`}
                </button>
              </div>
            )}
          </form>
        </section>

        {generated.length > 0 && (
          <section className="content-card">
            <div className="section-heading">
              <div>
                <span className="eyebrow">Generated credentials</span>
                <h2>{generated.length} credential{generated.length === 1 ? '' : 's'} created</h2>
                <p>Copy these now. Temporary passwords are shown only once.</p>
              </div>
              <Mail size={18} />
            </div>
            <div className="accounting-table-wrap">
              <table className="accounting-table">
                <thead>
                  <tr><th>Student</th><th>Student ID</th><th>Login email</th><th>Temporary password</th></tr>
                </thead>
                <tbody>
                  {generated.map((cred) => (
                    <tr key={cred.student_id}>
                      <td>{cred.name}</td>
                      <td>{cred.student_number}</td>
                      <td><code>{cred.email}</code></td>
                      <td>
                        <code>{cred.temporary_password}</code>
                        <button className="icon-button" title="Copy password" onClick={() => {
                          navigator.clipboard.writeText(cred.temporary_password);
                        }}>
                          <ShieldCheck size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="accounting-help">
              Tell each student to go to the login page, enter their email and temporary password, then create a new password.
            </p>
          </section>
        )}

        <section className="content-card">
          <div className="section-heading">
            <div>
              <span className="eyebrow">Students without accounts</span>
              <h2>{studentsWithoutCredentials.length} student{studentsWithoutCredentials.length === 1 ? '' : 's'} need accounts</h2>
            </div>
          </div>
          {studentsWithoutCredentials.length === 0 ? (
            <p className="system-owner-muted">All students already have Campus Connect accounts.</p>
          ) : (
            <div className="accounting-table-wrap">
              <table className="accounting-table">
                <thead>
                  <tr><th>Name</th><th>Student ID</th><th>Class</th><th>Action</th></tr>
                </thead>
                <tbody>
                  {studentsWithoutCredentials.map((student) => (
                    <tr key={student.id}>
                      <td>{student.first_name} {student.last_name}</td>
                      <td>{student.student_number}</td>
                      <td>{student.school_classes?.name ?? 'Not assigned'}</td>
                      <td>
                        <button className="icon-button" title="Generate credential" onClick={() => void regenerateStudent(student.id)} disabled={generating}>
                          <Mail size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </>}
    </main>
  );
}
