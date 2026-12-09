import { useCallback, useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { requireSupabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';

type UpdateLog = {
  id: string;
  title: string;
  message: string;
  target_role: string;
};

export function UpdateLogBanner() {
  const { user, activeMembership } = useAuth();
  const [logs, setLogs] = useState<UpdateLog[]>([]);
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadLogs = useCallback(async () => {
    if (!user || !activeMembership) return;
    setLoading(true);
    setError('');
    try {
      const client = requireSupabase();
      const [logsResult, dismissedResult] = await Promise.all([
        client.from('system_update_logs')
          .select('id, title, message, target_role')
          .eq('is_active', true)
          .eq('target_role', activeMembership.role),
        client.from('user_dismissed_update_logs')
          .select('update_log_id')
          .eq('user_id', user.id),
      ]);
      if (logsResult.error) throw logsResult.error;
      if (dismissedResult.error) throw dismissedResult.error;
      const allLogs = (logsResult.data ?? []) as UpdateLog[];
      const dismissedIds = new Set((dismissedResult.data ?? []).map((row) => row.update_log_id));
      const undismissed = allLogs.filter((log) => !dismissedIds.has(log.id));
      setLogs(undismissed);
      setDismissed(dismissedIds);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load updates.');
    } finally {
      setLoading(false);
    }
  }, [user, activeMembership?.role, activeMembership?.school_id]);

  useEffect(() => { void loadLogs(); }, [loadLogs]);

  async function dismissLog(logId: string) {
    if (!user) return;
    try {
      const { error: insertError } = await requireSupabase()
        .from('user_dismissed_update_logs')
        .insert({ user_id: user.id, update_log_id: logId });
      if (insertError) throw insertError;
      setLogs((current) => current.filter((log) => log.id !== logId));
      setDismissed((current) => new Set([...current, logId]));
    } catch (dismissError) {
      console.error('Could not dismiss update log.', dismissError);
    }
  }

  if (loading || error) return null;
  if (logs.length === 0) return null;

  return (
    <>
      {logs.map((log) => (
        <section key={log.id} className="update-log-banner">
          <div className="update-log-content">
            <span className="update-log-title">{log.title}</span>
            <p>{log.message}</p>
          </div>
          <button className="update-log-dismiss" title="Dismiss" onClick={() => void dismissLog(log.id)}>
            <X size={16} />
          </button>
        </section>
      ))}
    </>
  );
}
