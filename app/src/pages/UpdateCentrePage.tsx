import { useCallback, useEffect, useState } from 'react';
import { Bell, CheckCircle2, History, Sparkles } from 'lucide-react';
import { ErrorState, LoadingState } from '../components/Feedback';
import { useAuth } from '../contexts/AuthContext';
import { requireSupabase } from '../lib/supabase';
import { CAMPUS_CONNECT_VERSION } from '../config/campus-connect-version';

type Release = {
  id: string;
  version: string;
  title: string;
  summary: string;
  category_slug: string;
  published_at: string;
  critical: boolean;
  notes: Record<string, unknown>;
  target_roles: string[];
  target_school_ids: string[];
};

type Notification = {
  id: string;
  title: string;
  body: string;
  notification_type: string;
  target_role: string | null;
  target_school_id: string | null;
  target_all_schools: boolean;
  published_at: string;
};

const categoryLabels: Record<string, string> = {
  major: 'Major Update', minor: 'Minor Update', patch: 'Patch', hotfix: 'Hotfix', security: 'Security Update',
};

export function UpdateCentrePage() {
  const { user, activeMembership } = useAuth();
  const [releases, setReleases] = useState<Release[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reviewed, setReviewed] = useState<Set<string>>(new Set());

  const load = useCallback(async () => {
    if (!user || !activeMembership) return;
    setLoading(true);
    setError('');
    try {
      const client = requireSupabase();
      const [releaseResult, notificationResult, adoptionResult] = await Promise.all([
        client.from('platform_releases').select('id,version,title,summary,category_slug,published_at,critical,notes,target_roles,target_school_ids')
          .eq('status', 'published').order('published_at', { ascending: false }),
        client.from('release_notifications').select('id,title,body,notification_type,target_role,target_school_id,target_all_schools,published_at')
          .eq('status', 'published').order('published_at', { ascending: false }),
        client.from('release_adoptions').select('release_id,adopted_at').eq('user_id', user.id).eq('school_id', activeMembership.school_id),
      ]);
      if (releaseResult.error) throw releaseResult.error;
      if (notificationResult.error) throw notificationResult.error;
      if (adoptionResult.error) throw adoptionResult.error;
      const role = activeMembership.role;
      const schoolId = activeMembership.school_id;
      const visibleReleases = (releaseResult.data ?? [] as Release[]).filter((release) =>
        (release.target_roles.length === 0 || release.target_roles.includes(role))
        && (release.target_school_ids.length === 0 || release.target_school_ids.includes(schoolId)));
      const visibleNotifications = (notificationResult.data ?? [] as Notification[]).filter((notification) =>
        (notification.target_role === null || notification.target_role === role)
        && (notification.target_all_schools || notification.target_school_id === schoolId));
      setReleases(visibleReleases);
      setNotifications(visibleNotifications);
      setReviewed(new Set((adoptionResult.data ?? []).filter((row) => row.adopted_at).map((row) => row.release_id)));
      await client.from('release_adoptions').upsert(
        visibleReleases.map((release) => ({ release_id: release.id, user_id: user.id, school_id: schoolId })),
        { onConflict: 'release_id,user_id,school_id', ignoreDuplicates: true },
      );
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load the Update Centre.');
    } finally {
      setLoading(false);
    }
  }, [user, activeMembership?.role, activeMembership?.school_id]);

  useEffect(() => { void load(); }, [load]);

  async function markReviewed(releaseId: string) {
    if (!user || !activeMembership) return;
    const { error: updateError } = await requireSupabase().from('release_adoptions')
      .update({ adopted_at: new Date().toISOString() })
      .eq('release_id', releaseId).eq('user_id', user.id).eq('school_id', activeMembership.school_id);
    if (!updateError) setReviewed((current) => new Set(current).add(releaseId));
  }

  if (loading) return <main className="page"><LoadingState label="Loading Update Centre…" /></main>;
  return (
    <main className="page">
      <header className="page-header"><div><span className="eyebrow">Campus Connect software</span><h1>Update Centre</h1><p>Current version, release history and notifications relevant to your role and school.</p></div></header>
      {error && <ErrorState message={error} />}
      <section className="content-card">
        <div className="system-owner-panel-heading"><div><span className="eyebrow">Current application version</span><h2>{CAMPUS_CONNECT_VERSION}</h2><p>Authoritative version source: Campus Connect application configuration.</p></div><Sparkles size={22} /></div>
      </section>
      {notifications.length > 0 && <section className="content-card"><div className="system-owner-panel-heading"><div><span className="eyebrow">Relevant notifications</span><h2>What is new</h2></div><Bell size={20} /></div>{notifications.map((item) => <article key={item.id} className="system-owner-update-item"><div><strong>{item.title}</strong><p>{item.body}</p><small>{item.notification_type.replaceAll('_', ' ')} · {new Date(item.published_at).toLocaleString()}</small></div></article>)}</section>}
      <section className="content-card">
        <div className="system-owner-panel-heading"><div><span className="eyebrow">Release history</span><h2>{releases.length} published release{releases.length === 1 ? '' : 's'}</h2></div><History size={20} /></div>
        {!releases.length && <p>No published releases are currently relevant to this role and school.</p>}
        {releases.map((release) => <article key={release.id} className="system-owner-update-item">
          <div><strong>{release.version} · {release.title}</strong><p>{release.summary}</p><small>{categoryLabels[release.category_slug] ?? release.category_slug} · {new Date(release.published_at).toLocaleString()}{release.critical ? ' · Critical' : ''}</small>
            {Array.isArray(release.notes?.features) && <p><b>New features:</b> {(release.notes.features as string[]).join(', ')}</p>}
            {Array.isArray(release.notes?.improvements) && <p><b>Improvements:</b> {(release.notes.improvements as string[]).join(', ')}</p>}
            {Array.isArray(release.notes?.fixes) && <p><b>Bug fixes:</b> {(release.notes.fixes as string[]).join(', ')}</p>}
            {Array.isArray(release.notes?.security) && <p><b>Security:</b> {(release.notes.security as string[]).join(', ')}</p>}
          </div>
          <button className="button button-secondary" type="button" onClick={() => void markReviewed(release.id)} disabled={reviewed.has(release.id)}>{reviewed.has(release.id) ? <><CheckCircle2 size={14} /> Reviewed</> : 'Mark reviewed'}</button>
        </article>)}
      </section>
    </main>
  );
}
