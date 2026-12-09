import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Bell, RefreshCw, Trash2 } from 'lucide-react';
import { ErrorState, LoadingState } from '../components/Feedback';
import { requireSupabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import type { AppRole, SystemUpdateLog } from '../types/database';

type UpdateLogForm = {
  title: string;
  message: string;
  targetRole: AppRole | '';
};

const EMPTY_FORM: UpdateLogForm = { title: '', message: '', targetRole: '' };

const roleLabels: Record<AppRole, string> = {
  system_admin: 'System admin',
  school_admin: 'School admin',
  academic_coordinator: 'Academic coordinator',
  teacher: 'Teacher',
  student: 'Student',
  parent: 'Parent',
  finance_manager: 'Finance manager',
  accountant: 'Accountant',
  bursar: 'Bursar',
  cashier: 'Cashier',
  accounts_payable_officer: 'Accounts payable officer',
  auditor: 'Auditor / read-only reviewer',
  librarian: 'Librarian',
  website_editor: 'Website editor',
  website_publisher: 'Website publisher',
  admissions_officer: 'Admissions officer',
  hr_staff_administrator: 'HR / staff administrator',
  transport_manager: 'Transport manager',
  facilities_manager: 'Facilities manager',
  it_support_technician: 'IT support technician',
  safeguarding_officer: 'Safeguarding officer',
  procurement_officer: 'Procurement officer',
  compliance_audit_officer: 'Compliance / audit officer',
  nurse: 'School nurse',
  doctor: 'School doctor',
  secretary: 'School secretary',
};

export function SystemOwnerUpdateLogPage() {
  const { user } = useAuth();
  const [logs, setLogs] = useState<SystemUpdateLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<string>('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [form, setForm] = useState<UpdateLogForm>(EMPTY_FORM);

  const loadLogs = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError('');
    try {
      const { data, error: queryError } = await requireSupabase()
        .from('system_update_logs')
        .select('id, title, message, target_role, created_by, created_at, is_active')
        .order('created_at', { ascending: false });
      if (queryError) throw queryError;
      setLogs((data ?? []) as SystemUpdateLog[]);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load update logs.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => { void loadLogs(); }, [loadLogs]);

  async function createLog(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user) return;
    if (!form.title.trim() || !form.message.trim() || !form.targetRole) return;
    setSaving(true);
    setError('');
    try {
      const { error: insertError } = await requireSupabase()
        .from('system_update_logs')
        .insert({
          title: form.title.trim(),
          message: form.message.trim(),
          target_role: form.targetRole,
          created_by: user.id,
          is_active: true,
        });
      if (insertError) throw insertError;
      setForm(EMPTY_FORM);
      setNotice('Update log created. Users with the selected role will see it on their next login.');
      await loadLogs();
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : 'Could not create the update log.');
    } finally {
      setSaving(false);
    }
  }

  async function deactivateLog(logId: string) {
    if (!user) return;
    setDeleting(logId);
    setError('');
    try {
      const { error: updateError } = await requireSupabase()
        .from('system_update_logs')
        .update({ is_active: false })
        .eq('id', logId);
      if (updateError) throw updateError;
      setNotice('Update log deactivated. Users will no longer see it.');
      await loadLogs();
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : 'Could not deactivate the update log.');
    } finally {
      setDeleting('');
    }
  }

  if (loading) return <main className="system-owner-page"><LoadingState label="Loading update logs…" /></main>;

  const activeLogs = logs.filter((log) => log.is_active);
  const inactiveLogs = logs.filter((log) => !log.is_active);

  return (
    <main className="system-owner-page">
      <header className="system-owner-header">
        <div>
          <span className="eyebrow">Platform communications</span>
          <h1>Update log</h1>
          <p>Write update messages that appear to users with the selected role on their next login. Each user can dismiss a log once.</p>
        </div>
      </header>
      {error && <ErrorState message={error} />}
      {notice && <p className="inline-success" role="status">{notice}</p>}
      <section className="content-card system-owner-panel">
        <div className="system-owner-panel-heading">
          <div>
            <span className="eyebrow">New update</span>
            <h2>Create update log</h2>
            <p>Choose a role to target. Only users with that role will see this message.</p>
          </div>
          <Bell size={18} />
        </div>
        <form className="accounting-form" onSubmit={createLog}>
          <div className="staff-form-grid">
            <label className="field">
              <span>Title</span>
              <input required maxLength={120} value={form.title} onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))} placeholder="e.g. New timetable view available" />
            </label>
            <label className="field">
              <span>Target role</span>
              <select required value={form.targetRole} onChange={(event) => setForm((current) => ({ ...current, targetRole: event.target.value as AppRole }))}>
                <option value="">Select a role</option>
                {Object.entries(roleLabels).map(([role, label]) => <option key={role} value={role as AppRole}>{label}</option>)}
              </select>
            </label>
            <label className="field">
              <span>Message</span>
              <textarea required rows={4} maxLength={2000} value={form.message} onChange={(event) => setForm((current) => ({ ...current, message: event.target.value }))} placeholder="What should users know? Keep it short and actionable." />
            </label>
          </div>
          <div className="staff-form-actions">
            <button className="button button-primary" type="submit" disabled={saving}>
              {saving ? 'Sending…' : 'Push update'}
            </button>
          </div>
        </form>
      </section>
      {activeLogs.length > 0 && (
        <section className="content-card system-owner-panel">
          <div className="system-owner-panel-heading">
            <div>
              <span className="eyebrow">Active updates</span>
              <h2>{activeLogs.length} active update{activeLogs.length === 1 ? '' : 's'}</h2>
              <p>Users see these on login until they dismiss them.</p>
            </div>
            <button type="button" className="icon-button" onClick={() => void loadLogs()} title="Refresh" aria-label="Refresh update logs">
              <RefreshCw size={16} />
            </button>
          </div>
          <div className="system-owner-update-list">
            {activeLogs.map((log) => (
              <article key={log.id} className="system-owner-update-item">
                <div>
                  <strong>{log.title}</strong>
                  <p>{log.message}</p>
                  <small>Role: {roleLabels[log.target_role as AppRole] ?? log.target_role} · Posted {new Date(log.created_at).toLocaleDateString()}</small>
                </div>
                <button className="icon-button" title="Deactivate update" onClick={() => void deactivateLog(log.id)} disabled={saving || deleting === log.id}>
                  {deleting === log.id ? <RefreshCw size={14} /> : <Trash2 size={14} />}
                </button>
              </article>
            ))}
          </div>
        </section>
      )}
      {inactiveLogs.length > 0 && (
        <section className="content-card system-owner-panel">
          <div className="system-owner-panel-heading">
            <div>
              <span className="eyebrow">History</span>
              <h2>{inactiveLogs.length} deactivated update{inactiveLogs.length === 1 ? '' : 's'}</h2>
            </div>
          </div>
          <div className="system-owner-update-list">
            {inactiveLogs.map((log) => (
              <article key={log.id} className="system-owner-update-item system-owner-update-item-inactive">
                <div>
                  <strong>{log.title}</strong>
                  <p>{log.message}</p>
                  <small>Role: {roleLabels[log.target_role as AppRole] ?? log.target_role} · Deactivated {new Date(log.created_at).toLocaleDateString()}</small>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}
      {!activeLogs.length && !inactiveLogs.length && <p className="system-owner-muted">No update logs yet. Create your first update above.</p>}
    </main>
  );
}
