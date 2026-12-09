import { useCallback, useEffect, useState } from 'react';
import { Download, RefreshCw, ShieldCheck } from 'lucide-react';
import { EmptyState, ErrorState, LoadingState } from '../components/Feedback';
import { useAuth } from '../contexts/AuthContext';
import { requireSupabase } from '../lib/supabase';
import { createStudentLoginBundle, createStudentLoginPdf, type StudentLoginPdfCredential } from '../lib/student-login-pdf';

type PreviewRow = {
  studentId: string;
  studentNumber: string;
  name: string;
  loginIdentifier: string;
  status: 'create' | 'skip' | 'missing' | 'collision';
};
type Summary = {
  created: StudentLoginPdfCredential[];
  skipped: string[];
  failed: Array<{ studentId: string; name: string; error: string }>;
};

export function StudentCredentialSetupPage() {
  const { activeMembership, user } = useAuth();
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
  });

  const loadPreview = useCallback(async () => {
    if (!schoolId) return;
    setLoading(true);
    setError('');
    try {
      const client = requireSupabase();
      const [schoolResult, setupResult] = await Promise.all([
        client.from('schools').select('name,contact_email,contact_phone,address,website,primary_color')
          .eq('id', schoolId).maybeSingle(),
        client.from('student_credential_setup')
          .select('login_domain,temporary_password_expiry_hours')
          .eq('school_id', schoolId).maybeSingle(),
      ]);
      if (schoolResult.error) throw schoolResult.error;
      if (setupResult.error && setupResult.error.code !== 'PGRST116') throw setupResult.error;
      if (schoolResult.data) setSchoolBrand({
        name: schoolResult.data.name,
        contactEmail: schoolResult.data.contact_email,
        contactPhone: schoolResult.data.contact_phone,
        address: schoolResult.data.address,
        website: schoolResult.data.website,
        primaryColor: schoolResult.data.primary_color,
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
      setPreview((data.preview ?? []) as PreviewRow[]);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not preview student account setup.');
    } finally {
      setLoading(false);
    }
  }, [schoolId]);

  useEffect(() => { void loadPreview(); }, [loadPreview]);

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
      const result: Summary = {
        created: (data.created ?? []) as StudentLoginPdfCredential[],
        skipped: (data.skipped ?? []) as string[],
        failed: (data.failed ?? []) as Summary['failed'],
      };
      setSummary(result);
      setNotice(`${result.created.length} account(s) created or reset, ${result.skipped.length} skipped, ${result.failed.length} failed.`);
      if (result.created.length) setShowPdfPrompt(true);
      await loadPreview();
    } catch (provisionError) {
      setError(provisionError instanceof Error ? provisionError.message : 'Student account setup could not be completed.');
    } finally {
      setWorking(false);
    }
  }

  function signInUrl() {
    return `${window.location.origin}/login`;
  }

  function downloadPdf(credential: StudentLoginPdfCredential) {
    if (new Date(credential.expiresAt).getTime() <= Date.now()) {
      setError('The temporary-password handover window for this credential has expired. Use Reset password to create a new credential.');
      return;
    }
    const output = createStudentLoginPdf(credential, schoolBrand, signInUrl());
    output.doc.save(output.filename);
    void requireSupabase().from('student_account_audit').insert({
      school_id: schoolId,
      student_id: credential.studentId,
      actor_id: user?.id ?? null,
      action: 'pdf_generated',
      outcome: 'success',
      detail: 'An authorized administrator generated a student login-information PDF.',
    });
  }

  function downloadBundle() {
    if (!summary?.created.length) return;
    const available = summary.created.filter((credential) => new Date(credential.expiresAt).getTime() > Date.now());
    if (!available.length) {
      setError('The temporary-password handover window has expired. Reset passwords before generating PDFs.');
      return;
    }
    const output = createStudentLoginBundle(available, schoolBrand, signInUrl());
    output.doc.save(output.filename);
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
            <td>{row.name}</td><td>{row.studentNumber || 'Missing'}</td>
            <td><code>{row.loginIdentifier || 'Not available'}</code></td>
            <td>
              <span className={`attendance-state-chip state-${row.status}`}>{row.status}</span>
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
          {summary.created.length > 0 && <p>{summary.created.length} account(s) created with temporary credentials.</p>}
          {summary.skipped.length > 0 && <p>{summary.skipped.length} existing account(s) skipped.</p>}
          {summary.failed.length > 0 && <div>{summary.failed.map((failure) => <p key={failure.studentId}><strong>{failure.name}:</strong> {failure.error}</p>)}</div>}
          {summary.created.length > 0 && <div className="action-row">
            {summary.created.map((credential) => <button key={credential.studentId} type="button" className="button button-quiet" onClick={() => downloadPdf(credential)}><Download size={15} />{credential.name}</button>)}
            {summary.created.length > 1 && <button type="button" className="button button-primary" onClick={downloadBundle}><Download size={15} />Download bundle</button>}
          </div>}
        </section>
      )}
    </>}

    {showPdfPrompt && summary?.created.length ? <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowPdfPrompt(false); }}>
      <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="pdf-prompt-title">
        <div className="modal-heading"><div><span className="eyebrow">Sensitive handover</span><h2 id="pdf-prompt-title">Would you like to generate login-information PDFs?</h2></div></div>
        <p>Each PDF contains a temporary password. Download and share it privately with the appropriate student or guardian.</p>
        <div className="action-row">
          <button className="button button-primary" type="button" onClick={() => { summary.created.forEach((credential) => downloadPdf(credential)); if (summary.created.length > 1) downloadBundle(); setShowPdfPrompt(false); }}><Download size={15} />Generate PDFs</button>
          <button className="button button-quiet" type="button" onClick={() => setShowPdfPrompt(false)}>Not now</button>
        </div>
      </section>
    </div> : null}
  </div>;
}
