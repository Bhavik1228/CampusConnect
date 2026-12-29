import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronDown, ExternalLink } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { ErrorState, LoadingState } from '../components/Feedback';
import { useAuth } from '../contexts/AuthContext';
import { requireSupabase } from '../lib/supabase';

type ReadinessItem = {
  key: string;
  label: string;
  module: string;
  direct_route: string;
  responsible_department: string;
  priority: 'Critical' | 'Recommended';
  critical: boolean;
  recommendation: boolean;
  status: 'complete' | 'incomplete';
  complete: boolean;
  completion_date: string | null;
  detail: string;
};

type ReadinessData = {
  overall_percentage: number;
  completed: number;
  incomplete: number;
  critical_issues: number;
  recommended_actions: number;
  items: ReadinessItem[];
  verified_at: string;
};

export function SchoolReadinessPage() {
  const { activeMembership } = useAuth();
  const navigate = useNavigate();
  const [data, setData] = useState<ReadinessData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState<string[]>([]);

  const load = useCallback(async () => {
    const schoolId = activeMembership?.school_id;
    if (!schoolId) return;
    setLoading(true);
    setError('');
    try {
      const { data: result, error: rpcError } = await requireSupabase().rpc('get_school_readiness_2027', { target_school: schoolId });
      if (rpcError) throw rpcError;
      if (!result || typeof result !== 'object') throw new Error('The readiness centre returned invalid data.');
      setData(result as ReadinessData);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not load the readiness centre.');
    } finally {
      setLoading(false);
    }
  }, [activeMembership?.school_id]);

  useEffect(() => { void load(); }, [load]);
  const items = useMemo(() => data?.items ?? [], [data]);

  if (loading) return <LoadingState label="Verifying actual 2027 readiness conditions…" />;
  if (error) return <ErrorState message={error} />;
  if (!data) return <ErrorState message="The readiness centre is unavailable." />;
  return (
    <main className="readiness-page">
      <section className="readiness-hero">
        <span className="eyebrow">2027 School Readiness Centre</span>
        <h1>Prepare your school for the new academic year</h1>
        <p>Completion is calculated from actual underlying records. Manual toggles cannot mark a requirement complete.</p>
        <div className="readiness-score"><strong>{data.overall_percentage.toFixed(1)}%</strong><span>overall readiness</span></div>
      </section>
      <section className="readiness-summary">
        <article><strong>{data.completed}</strong><span>Completed</span></article>
        <article><strong>{data.incomplete}</strong><span>Incomplete</span></article>
        <article><strong>{data.critical_issues}</strong><span>Critical issues</span></article>
        <article><strong>{data.recommended_actions}</strong><span>Recommended actions</span></article>
      </section>
      <section className="readiness-checklist" aria-label="2027 readiness checklist">
        {items.map((item) => {
          const open = expanded.includes(item.key);
          return <article className={`readiness-item ${item.complete ? 'complete' : 'incomplete'}`} key={item.key}>
            <button className="readiness-item-toggle" type="button" aria-expanded={open} onClick={() => setExpanded((current) => open ? current.filter((key) => key !== item.key) : [...current, item.key])}>
              <span className="readiness-status">{item.complete ? 'Complete' : 'Incomplete'}</span>
              <span><strong>{item.label}</strong><small>{item.module} · {item.responsible_department}</small></span>
              <span className={`priority priority-${item.priority.toLowerCase()}`}>{item.priority}</span>
              <ChevronDown size={18} className={open ? 'expanded' : ''} />
            </button>
            {open && <div className="readiness-item-detail">
              <p>{item.detail}</p>
              <dl>
                <div><dt>Responsible department</dt><dd>{item.responsible_department}</dd></div>
                <div><dt>Completion date</dt><dd>{item.completion_date ? new Date(item.completion_date).toLocaleString() : 'Not verified'}</dd></div>
                <div><dt>Priority</dt><dd>{item.priority}</dd></div>
              </dl>
              <button className="button button-quiet" type="button" onClick={() => navigate(item.direct_route)}>Open {item.module} <ExternalLink size={15} /></button>
            </div>}
          </article>;
        })}
      </section>
      <p className="readiness-verified">Conditions verified {new Date(data.verified_at).toLocaleString()}.</p>
    </main>
  );
}
