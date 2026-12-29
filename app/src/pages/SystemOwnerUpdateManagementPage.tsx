import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Bell, RefreshCw, Rocket } from 'lucide-react';
import { ErrorState, LoadingState } from '../components/Feedback';
import { useAuth } from '../contexts/AuthContext';
import { invokeSystemOwnerAction } from '../lib/system-owner-actions';

type Release = {
  id: string;
  version: string;
  title: string;
  summary: string;
  category_slug: string;
  status: string;
  scheduled_at: string | null;
  published_at: string | null;
  critical: boolean;
};

const EMPTY = { version: '', title: '', summary: '', categorySlug: 'patch', scheduledAt: '', critical: false, targetRole: '', targetSchoolId: '' };

export function SystemOwnerUpdateManagementPage() {
  const { user } = useAuth();
  const [releases, setReleases] = useState<Release[]>([]);
  const [form, setForm] = useState(EMPTY);
  const [notification, setNotification] = useState({ title: '', body: '', targetRole: '', targetSchoolId: '' });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError('');
    try {
      const { data, error: requestError } = await invokeSystemOwnerAction({ body: { action: 'list-releases' } });
      if (requestError) throw requestError;
      if (!Array.isArray(data?.releases)) throw new Error('Invalid release response.');
      setReleases(data.releases as Release[]);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load releases.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => { void load(); }, [load]);

  async function createRelease(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      const targetRoles = form.targetRole ? [form.targetRole] : [];
      const targetSchoolIds = form.targetSchoolId ? [form.targetSchoolId] : [];
      const { error: requestError } = await invokeSystemOwnerAction({
        body: {
          action: 'create-release', version: form.version.trim(), title: form.title.trim(), summary: form.summary.trim(),
          categorySlug: form.categorySlug, scheduledAt: form.scheduledAt ? new Date(form.scheduledAt).toISOString() : null,
          critical: form.critical, targetRoles, targetSchoolIds, notes: {},
        },
      });
      if (requestError) throw requestError;
      setForm(EMPTY);
      setNotice('Release draft or schedule created. Publishing remains a separate authorised action.');
      await load();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not create release.');
    } finally {
      setSaving(false);
    }
  }

  async function publishRelease(releaseId: string) {
    setSaving(true);
    setError('');
    try {
      const { error: requestError } = await invokeSystemOwnerAction({ body: { action: 'publish-release', releaseId } });
      if (requestError) throw requestError;
      setNotice('Release published in the release-management records. Application deployment is not implied.');
      await load();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not publish release.');
    } finally {
      setSaving(false);
    }
  }

  async function createNotification(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      const { error: requestError } = await invokeSystemOwnerAction({
        body: {
          action: 'create-release-notification', releaseId: null, notificationType: 'release_available',
          title: notification.title.trim(), body: notification.body.trim(),
          targetRole: notification.targetRole || null, targetSchoolId: notification.targetSchoolId || null,
        },
      });
      if (requestError) throw requestError;
      setNotification({ title: '', body: '', targetRole: '', targetSchoolId: '' });
      setNotice('Release notification published for the selected audience.');
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not publish notification.');
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <main className="system-owner-page"><LoadingState label="Loading update management…" /></main>;
  return (
    <main className="system-owner-page">
      <header className="system-owner-header"><div><span className="eyebrow">Formal release management</span><h1>Update Management</h1><p>Draft, schedule, publish and notify. Publishing records does not deploy application code.</p></div><button className="icon-button" onClick={() => void load()} title="Refresh"><RefreshCw size={16} /></button></header>
      {error && <ErrorState message={error} />}{notice && <p className="inline-success" role="status">{notice}</p>}
      <section className="content-card system-owner-panel"><div className="system-owner-panel-heading"><div><span className="eyebrow">New release</span><h2>Create draft or schedule</h2><p>Use CC-MAJOR.MINOR.PATCH. Scheduled records are stored; automatic publishing is not configured.</p></div><Rocket size={20} /></div>
        <form className="accounting-form" onSubmit={createRelease}>
          <div className="staff-form-grid">
            <label className="field"><span>Version</span><input required pattern="CC-[0-9]+\.[0-9]+\.[0-9]+" value={form.version} onChange={(e) => setForm({ ...form, version: e.target.value })} placeholder="CC-1.0.0" /></label>
            <label className="field"><span>Category</span><select value={form.categorySlug} onChange={(e) => setForm({ ...form, categorySlug: e.target.value })}><option value="major">Major Update</option><option value="minor">Minor Update</option><option value="patch">Patch</option><option value="hotfix">Hotfix</option><option value="security">Security Update</option></select></label>
            <label className="field"><span>Title</span><input required maxLength={160} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></label>
            <label className="field"><span>Schedule (Africa/Dar_es_Salaam)</span><input type="datetime-local" value={form.scheduledAt} onChange={(e) => setForm({ ...form, scheduledAt: e.target.value })} /></label>
            <label className="field"><span>Summary</span><textarea required rows={4} maxLength={2000} value={form.summary} onChange={(e) => setForm({ ...form, summary: e.target.value })} /></label>
            <label className="field"><span>Target role (blank = all)</span><input value={form.targetRole} onChange={(e) => setForm({ ...form, targetRole: e.target.value })} placeholder="school_admin" /></label>
            <label className="field"><span>Target school UUID (blank = all)</span><input value={form.targetSchoolId} onChange={(e) => setForm({ ...form, targetSchoolId: e.target.value })} /></label>
            <label className="field"><span>Critical</span><input type="checkbox" checked={form.critical} onChange={(e) => setForm({ ...form, critical: e.target.checked })} /></label>
          </div><div className="staff-form-actions"><button className="button button-primary" disabled={saving}>{saving ? 'Saving…' : 'Create release record'}</button></div>
        </form>
      </section>
      <section className="content-card system-owner-panel"><div className="system-owner-panel-heading"><div><span className="eyebrow">Release history</span><h2>{releases.length} records</h2></div><RefreshCw size={18} /></div>{releases.map((release) => <article key={release.id} className="system-owner-update-item"><div><strong>{release.version} · {release.title}</strong><p>{release.summary}</p><small>{release.category_slug} · {release.status} · {release.scheduled_at ? `Scheduled ${new Date(release.scheduled_at).toLocaleString()}` : release.published_at ? `Published ${new Date(release.published_at).toLocaleString()}` : 'Draft'}{release.critical ? ' · Critical' : ''}</small></div>{release.status !== 'published' && <button className="button button-secondary" disabled={saving} onClick={() => void publishRelease(release.id)}>Publish record</button>}</article>)}</section>
      <section className="content-card system-owner-panel"><div className="system-owner-panel-heading"><div><span className="eyebrow">Release notification</span><h2>Publish audience notification</h2></div><Bell size={18} /></div><form className="accounting-form" onSubmit={createNotification}><div className="staff-form-grid"><label className="field"><span>Title</span><input required maxLength={160} value={notification.title} onChange={(e) => setNotification({ ...notification, title: e.target.value })} /></label><label className="field"><span>Role (blank = all)</span><input value={notification.targetRole} onChange={(e) => setNotification({ ...notification, targetRole: e.target.value })} /></label><label className="field"><span>School UUID (blank = all)</span><input value={notification.targetSchoolId} onChange={(e) => setNotification({ ...notification, targetSchoolId: e.target.value })} /></label>      <label className="field"><span>Message</span><textarea required rows={3} maxLength={2000} value={notification.body} onChange={(e) => setNotification({ ...notification, body: e.target.value })} /></label></div><div className="staff-form-actions"><button className="button button-primary" disabled={saving}>{saving ? 'Publishing…' : 'Publish notification'}</button></div></form></section>
    </main>
  );
}
