import { useCallback, useEffect, useState } from 'react';
import { Download, RefreshCw, ShieldCheck } from 'lucide-react';
import { EmptyState, ErrorState, LoadingState } from '../components/Feedback';
import { useAuth } from '../contexts/AuthContext';
import { requireSupabase } from '../lib/supabase';
import type { StudentLoginPdfCredential } from '../lib/student-login-pdf';
import { archiveStudentLoginPdf, archiveStudentLoginPdfs, downloadArchivedStudentLoginPdf } from '../lib/student-login-pdf-archive';

type PreviewRow = {
  studentId: string;
  studentNumber: string;
  name: string;
  loginIdentifier: string;
  hasLoginPdf: boolean;
  className?: string | null;
  status: 'create' | 'skip' | 'missing' | 'collision';
};
type Summary = {
  created: StudentLoginPdfCredential[];
  skipped: string[];
  failed: Array<{ studentId: string; name: string; error: string }>;
};

export function StudentCredentialSetupPage() {
  const { activeMembership } = useAuth();
  const schoolId = activeMembership?.school_id;
  const isAdmin = activeMembership?.role === 'school_admin';
  const [preview, setPreview] = useState<PreviewRow[]>([]);
  const [loginDomain, setLoginDomain] = useState('');
  const [expiryHours, setExpiryHours] = useState(72);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [showPdfPrompt, setShowPdfPrompt] = useState(false);
  const [schoolBrand, setSchoolBrand] = useState({
    name: activeMembership?.school.name ?? 'School',
    contactEmail: null as string | null,
    contactPhone: null as string | null,
    address: null as string | null,
    website: null as string | null,
    primaryColor: null as string | null,
    logoUrl: null as string | null,
    timezone: null as string | null,
    portalFeatures: [] as string[],
  });

  const loadPreview = useCallback(async () => {
    if (!schoolId) return;
    setLoading(true);
    setError('');
    try {
      const client = requireSupabase();
      const [schoolResult, setupResult, moduleResult] = await Promise.all([
        client.from('schools').select('name,contact_email,contact_phone,address,website,primary_color,logo_path,timezone')
          .eq('id', schoolId).maybeSingle(),
        client.from('student_credential_setup')
          .select('login_domain,temporary_password_expiry_hours')
          .eq('school_id', schoolId).maybeSingle(),
        client.from('school_module_settings').select('module_timetable,module_announcements,module_assignments,module_learning,module_attendance,module_assessment_results,module_library,module_events,module_calendar')
          .eq('school_id', schoolId).maybeSingle(),
      ]);
      if (schoolResult.error) throw schoolResult.error;
      if (setupResult.error && setupResult.error.code !== 'PGRST116') throw setupResult.error;
      if (moduleResult.error) throw moduleResult.error;
      if (schoolResult.data) setSchoolBrand({
        name: schoolResult.data.name,
        contactEmail: schoolResult.data.contact_email,
        contactPhone: schoolResult.data.contact_phone,
        address: schoolResult.data.address,
        website: schoolResult.data.website,
        primaryColor: schoolResult.data.primary_color,
        logoUrl: schoolResult.data.logo_path,
        timezone: schoolResult.data.timezone,
        portalFeatures: [
          moduleResult.data?.module_timetable !== false ? 'Your timetable' : null,
          moduleResult.data?.module_announcements !== false ? 'School announcements' : null,
          moduleResult.data?.module_assignments !== false ? 'Assignments' : null,
          moduleResult.data?.module_learning !== false ? 'Learning materials' : null,
          moduleResult.data?.module_attendance !== false ? 'Attendance' : null,
          moduleResult.data?.module_assessment_results !== false ? 'Published results' : null,
          moduleResult.data?.module_library ? 'Library catalogue and your loans' : null,
          moduleResult.data?.module_events !== false || moduleResult.data?.module_calendar !== false ? 'School events and calendar dates' : null,
          'Positive recognition shared by your school',
        ].filter((feature): feature is string => Boolean(feature)),
      });
      const configuredDomain = setupResult.data?.login_domain ?? '';
      setLoginDomain(configuredDomain);
      setExpiryHours(setupResult.data?.temporary_password_expiry_hours ?? 72);
      if (!configuredDomain) {
        setPreview([]);
        setError('Configure a student login domain in School Settings before provisioning accounts.');
        return;
      }
      const { data, error: invokeError } = await client.functions.invoke('student-credential-setup', {
        body: { schoolId, mode: 'preview', loginDomain: configuredDomain, expiryHours: setupResult.data?.temporary_password_expiry_hours ?? 72 },
      });
      if (invokeError) throw invokeError;
      if (data?.error) throw new Error(data.error);
      const rows = (data.preview ?? []) as PreviewRow[];
      const studentIds = rows.map((row) => row.studentId);
      if (studentIds.length) {
        const { data: classData, error: classError } = await client.from('students')
          .select('id,school_classes(name)')
          .eq('school_id', schoolId)
          .in('id', studentIds);
        if (classError) throw classError;
        const classNames = new Map((classData ?? []).map((row) => {
          const relation = row.school_classes as { name: string } | { name: string }[] | null;
          return [row.id, Array.isArray(relation) ? relation[0]?.name ?? null : relation?.name ?? null] as const;
        }));
        setPreview(rows.map((row) => ({ ...row, className: classNames.get(row.studentId) ?? null })));
      } else {
        setPreview(rows);
      }
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not preview student account setup.');
    } finally {
      setLoading(false);
    }
  }, [schoolId]);

  useEffect(() => { void loadPreview(); }, [loadPreview]);

  useEffect(() => {
    setSummary(null);
    setShowPdfPrompt(false);
  }, [schoolId]);

  useEffect(() => {
    if (!summary?.created.length) return;
    const expiresAt = Math.min(...summary.created.map((credential) => new Date(credential.expiresAt).getTime()));
    const timeout = window.setTimeout(() => {
      setSummary((current) => current
        ? { ...current, created: current.created.filter((credential) => new Date(credential.expiresAt).getTime() > Date.now()) }
        : null);
    }, Math.max(0, expiresAt - Date.now()));
    return () => window.clearTimeout(timeout);
  }, [summary]);

  async function provision(reset = false, studentIds?: string[]) {
    if (!schoolId || !loginDomain) return;
    setWorking(true);
    setError('');
    setNotice('');
    setSummary(null);
    try {
      const { data, error: invokeError } = await requireSupabase().functions.invoke('student-credential-setup', {
        body: {
          schoolId,
          mode: reset ? 'reset' : 'provision',
          studentIds,
          loginDomain,
          expiryHours,
        },
      });
      if (invokeError) throw invokeError;
      if (data?.error) throw new Error(data.error);
      const classNames = new Map(preview.map((row) => [row.studentId, row.className]));
      const result: Summary = {
        created: ((data.created ?? []) as StudentLoginPdfCredential[]).map((credential) => ({
          ...credential,
          className: classNames.get(credential.studentId) ?? null,
        })),
        skipped: (data.skipped ?? []) as string[],
        failed: (data.failed ?? []) as Summary['failed'],
      };
      const archiveFailures = await archiveStudentLoginPdfs(schoolId, result.created, schoolBrand, signInUrl());
      await loadPreview();
      setSummary(result);
      setNotice(`${result.created.length} account(s) created or reset, ${result.skipped.length} skipped, ${result.failed.length} failed. Encrypted login PDFs are archived for later download.`);
      if (archiveFailures.length) {
        setError(`Account setup succeeded, but PDF archiving failed for ${archiveFailures.map((failure) => failure.name).join(', ')}. Download or retry while the temporary credentials are still available.`);
      }
      if (result.created.length) setShowPdfPrompt(true);
    } catch (provisionError) {
      setError(provisionError instanceof Error ? provisionError.message : 'Student account setup could not be completed.');
    } finally {
      setWorking(false);
    }
  }

  function signInUrl() {
    return `${window.location.origin}/login`;
  }

  async function downloadPdf(credential: StudentLoginPdfCredential, alreadyConfirmed = false) {
    if (!alreadyConfirmed && !window.confirm('This PDF contains a temporary password, which may be expired. Store and share it securely. Continue?')) {
      return;
    }
    setError('');
    try {
      if (!schoolId) throw new Error('Choose a school before downloading student login PDFs.');
      const alreadyArchived = preview.some((row) => row.studentId === credential.studentId && row.hasLoginPdf);
      if (!alreadyArchived) await archiveStudentLoginPdf(schoolId, credential, schoolBrand, signInUrl());
      await downloadArchivedStudentLoginPdf(schoolId, credential.studentId);
      await loadPreview();
    } catch (downloadError) {
      setError(downloadError instanceof Error ? downloadError.message : 'The student login PDF could not be generated.');
    }
  }

  async function downloadArchivedPdf(studentId: string) {
    if (!schoolId || !window.confirm('This archived PDF contains a temporary password that may no longer work. Continue with the download?')) return;
    setError('');
    try {
      await downloadArchivedStudentLoginPdf(schoolId, studentId);
    } catch (downloadError) {
      setError(downloadError instanceof Error ? downloadError.message : 'The archived student login PDF could not be downloaded.');
    }
  }

  async function resetStudent(studentId: string) {
    await provision(true, [studentId]);
  }

  if (!isAdmin) return <div className="page-stack"><ErrorState message="Only a school administrator can set up or reset student portal accounts." /></div>;

  const createCount = preview.filter((row) => row.status === 'create').length;
  const skipCount = preview.filter((row) => row.status === 'skip').length;
  const missingCount = preview.filter((row) => row.status === 'missing').length;
  const collisionCount = preview.filter((row) => row.status === 'collision').length;

  return <div className="page-stack">
    <header className="page-heading">
      <div><span className="eyebrow">Student accounts</span><h1>Set up student portal accounts</h1><p>Preview and confirm a one-time setup. Existing accounts are never overwritten or given a new password.</p></div>
      <button className="button button-quiet" type="button" onClick={() => void loadPreview()} disabled={loading || working}><RefreshCw size={15} />Refresh preview</button>
    </header>
    {error && <ErrorState message={error} />}
    {notice && <p className="inline-success" role="status">{notice}</p>}
    {loading ? <LoadingState label="Preparing account setup preview…" /> : <>
      <section className="content-card">
        <div className="section-heading"><div><span className="eyebrow">Configuration</span><h2>Login namespace</h2></div><ShieldCheck size={18} /></div>
        {loginDomain ? <>
          <p><strong>{loginDomain}</strong></p>
          <p className="panel-footnote">This identifier is for signing in only. It is not an email mailbox, and the school does not need to operate email for this domain.</p>
        </> : <p>Open <strong>School Settings → Portals & communication</strong> to configure the login domain.</p>}
      </section>

      <section className="content-card">
        <div className="section-heading"><div><span className="eyebrow">Preview</span><h2>Eligible student accounts</h2></div></div>
        <div className="student-quality-metrics">
          <span><strong>{createCount}</strong><small>Accounts to create</small></span>
          <span><strong>{skipCount}</strong><small>Existing accounts to skip</small></span>
          <span><strong>{missingCount}</strong><small>Missing ID or name</small></span>
          <span><strong>{collisionCount}</strong><small>Identifier collisions</small></span>
        </div>
        {preview.length ? <div className="table-scroll"><table>
          <thead><tr><th>Student</th><th>Student ID</th><th>Proposed login identifier</th><th>Result</th></tr></thead>
          <tbody>{preview.map((row) => <tr key={row.studentId}>
            <td>{row.name}{row.className && <small>{row.className}</small>}</td><td>{row.studentNumber || 'Missing'}</td>
            <td><code>{row.loginIdentifier || 'Not available'}</code></td>
            <td>
              <span className={`attendance-state-chip state-${row.status}`}>{row.status}</span>
              {row.hasLoginPdf && <button className="button button-quiet" type="button" onClick={() => void downloadArchivedPdf(row.studentId)} disabled={working}><Download size={15} />Download login PDF</button>}
              {row.status === 'skip' && <button className="button button-quiet" type="button" onClick={() => void resetStudent(row.studentId)} disabled={working}>Reset password</button>}
            </td>
          </tr>)}</tbody>
        </table></div> : <EmptyState title="No eligible students" detail="All active students already have accounts or no student records are available." />}
      </section>

      {preview.length > 0 && loginDomain && (
        <section className="content-card">
          <div className="section-heading"><div><span className="eyebrow">Confirmation</span><h2>Create {createCount} account{createCount === 1 ? '' : 's'}</h2></div></div>
          {missingCount + collisionCount > 0 && <p className="panel-footnote">Resolve missing names/IDs or identifier collisions before provisioning; those records will not be created.</p>}
          <label className="field"><span>Temporary password expiry</span>
            <select value={expiryHours} onChange={(event) => setExpiryHours(Number(event.target.value))}>
              <option value={24}>24 hours</option><option value={72}>72 hours</option><option value={168}>7 days</option><option value={720}>30 days</option>
            </select>
          </label>
          <button className="button button-primary" type="button" onClick={() => void provision(false)} disabled={working || createCount === 0}>
            {working ? 'Creating accounts…' : `Confirm and create ${createCount} account${createCount === 1 ? '' : 's'}`}
          </button>
        </section>
      )}

      {summary && (
        <section className="content-card">
          <div className="section-heading"><div><span className="eyebrow">Summary</span><h2>Provisioning result</h2></div></div>
          {summary.created.length > 0 && <p>{summary.created.length} account(s) created with temporary credentials. Encrypted PDF copies remain available to authorized administrators after the passwords expire.</p>}
          {summary.skipped.length > 0 && <p>{summary.skipped.length} existing account(s) skipped.</p>}
          {summary.failed.length > 0 && <div>{summary.failed.map((failure) => <p key={failure.studentId}><strong>{failure.name}:</strong> {failure.error}</p>)}</div>}
          {summary.created.length > 0 && <div className="action-row">
            {summary.created.map((credential) => <button key={credential.studentId} type="button" className="button button-quiet" onClick={() => void downloadPdf(credential)}><Download size={15} />PDF for {credential.name}</button>)}
          </div>}
        </section>
      )}
    </>}

    {showPdfPrompt && summary?.created.length ? <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowPdfPrompt(false); }}>
      <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="pdf-prompt-title">
        <div className="modal-heading"><div><span className="eyebrow">Sensitive handover</span><h2 id="pdf-prompt-title">Would you like to download the login-information PDFs now?</h2></div></div>
        <p>Each PDF contains a temporary password. An encrypted copy is archived for authorized downloads later, including after expiry; an expired password will no longer sign in.</p>
        <div className="action-row">
          <button className="button button-primary" type="button" onClick={() => {
            void (async () => {
              for (const credential of summary.created) await downloadPdf(credential, true);
              setShowPdfPrompt(false);
            })();
          }}><Download size={15} />Download individual PDFs</button>
          <button className="button button-quiet" type="button" onClick={() => setShowPdfPrompt(false)}>Not now</button>
        </div>
      </section>
    </div> : null}
  </div>;
}
