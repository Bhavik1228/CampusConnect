import { useCallback, useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Printer,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { EmptyState, ErrorState, LoadingState } from '../components/Feedback';
import { requireSupabase } from '../lib/supabase';

interface AuditLog {
  id: string;
  actor_id: string | null;
  actor_name: string | null;
  action: string;
  target_table: string;
  target_id: string | null;
  metadata: { changed_columns?: string[]; outcome?: string } | null;
  created_at: string;
  total_count: number;
}

interface AuditSummary {
  total_count: number;
  created_count: number;
  updated_count: number;
  deleted_count: number;
  today_count: number;
}

interface ActorOption {
  id: string;
  name: string;
}

const PAGE_SIZE = 100;

function formatDate(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

function formatArea(value: string) {
  return value.replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function getChanges(log: AuditLog) {
  if (log.metadata?.outcome) return formatArea(log.metadata.outcome);
  return log.metadata?.changed_columns?.map(formatArea).join(', ') || 'No field detail';
}

function actionLabel(action: string) {
  if (action === 'public_result_lookup') return 'Public result lookup';
  if (action === 'insert') return 'Created';
  if (action === 'update') return 'Updated';
  if (action === 'delete') return 'Deleted';
  return formatArea(action);
}

function csvValue(value: string | number | null | undefined) {
  const text = value == null ? '' : String(value);
  return `"${text.replace(/"/g, '""')}"`;
}

export function AuditLogPage() {
  const { activeMembership } = useAuth();
  const schoolId = activeMembership?.school_id;
  const canView = activeMembership?.role === 'school_admin'
    || activeMembership?.role === 'auditor'
    || activeMembership?.role === 'compliance_audit_officer';

  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [summary, setSummary] = useState<AuditSummary>({
    total_count: 0,
    created_count: 0,
    updated_count: 0,
    deleted_count: 0,
    today_count: 0,
  });
  const [actors, setActors] = useState<ActorOption[]>([]);
  const [action, setAction] = useState('');
  const [targetTable, setTargetTable] = useState('');
  const [actorId, setActorId] = useState('');
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const [printedAt, setPrintedAt] = useState('');
  const [printRows, setPrintRows] = useState<AuditLog[]>([]);

  const filterDateFrom = dateFrom ? new Date(`${dateFrom}T00:00:00.000Z`).toISOString() : null;
  const filterDateTo = dateTo ? new Date(`${dateTo}T00:00:00.000Z`).setDate(new Date(`${dateTo}T00:00:00.000Z`).getDate() + 1) : null;
  const filterDateToIso = filterDateTo ? new Date(filterDateTo).toISOString() : null;

  const loadLogs = useCallback(async () => {
    if (!schoolId || !canView) {
      setLogs([]);
      setTotal(0);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError('');
    try {
      const supabase = requireSupabase();
      const params = {
        target_school: schoolId,
        action_filter: action || null,
        table_filter: targetTable.trim() || null,
        actor_filter: actorId || null,
        search_filter: search.trim() || null,
        date_from: filterDateFrom,
        date_to: filterDateToIso,
      };
      const [rowsResult, summaryResult] = await Promise.all([
        supabase.rpc('list_school_audit_logs', {
          ...params,
          page_limit: PAGE_SIZE,
          page_offset: page * PAGE_SIZE,
        }),
        supabase.rpc('get_school_audit_summary', params),
      ]);
      if (rowsResult.error) throw rowsResult.error;
      if (summaryResult.error) throw summaryResult.error;

      const rows = (rowsResult.data ?? []) as AuditLog[];
      setLogs(rows);
      setTotal(rows[0]?.total_count ?? 0);
      setSummary((summaryResult.data?.[0] ?? {
        total_count: 0,
        created_count: 0,
        updated_count: 0,
        deleted_count: 0,
        today_count: 0,
      }) as AuditSummary);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load this school’s audit history.');
    } finally {
      setLoading(false);
    }
  }, [action, actorId, canView, filterDateFrom, filterDateToIso, page, schoolId, search, targetTable]);

  useEffect(() => { void loadLogs(); }, [loadLogs]);

  useEffect(() => {
    if (!schoolId || !canView) return;
    let active = true;
    void requireSupabase()
      .from('school_memberships')
      .select('profile_id, profiles(full_name)')
      .eq('school_id', schoolId)
      .order('profile_id')
      .then(({ data, error: actorError }) => {
        if (!active) return;
        if (actorError) {
          setError(actorError.message);
          return;
        }
        const options = (data ?? []).map((membership: {
          profile_id: string;
          profiles: { full_name: string | null }[] | null;
        }) => ({
          id: membership.profile_id,
          name: membership.profiles?.[0]?.full_name?.trim() || 'Unnamed member',
        }));
        setActors(options.sort((left, right) => left.name.localeCompare(right.name)));
      });
    return () => { active = false; };
  }, [canView, schoolId]);

  function resetFilters() {
    setAction('');
    setTargetTable('');
    setActorId('');
    setSearch('');
    setDateFrom('');
    setDateTo('');
    setPage(0);
  }

  async function getMatchingRows() {
    if (!schoolId) return [];
    const { data, error: exportError } = await requireSupabase().rpc('list_school_audit_logs', {
      target_school: schoolId,
      action_filter: action || null,
      table_filter: targetTable.trim() || null,
      actor_filter: actorId || null,
      search_filter: search.trim() || null,
      date_from: filterDateFrom,
      date_to: filterDateToIso,
      page_limit: 5000,
      page_offset: 0,
    });
    if (exportError) throw exportError;
    return (data ?? []) as AuditLog[];
  }

  async function exportCsv() {
    setExporting(true);
    setError('');
    try {
      const rows = await getMatchingRows();
      const heading = ['When', 'Actor', 'Action', 'Area', 'Changed fields', 'Record'];
      const body = rows.map((log) => [
        formatDate(log.created_at),
        log.actor_name || 'System / public',
        actionLabel(log.action),
        formatArea(log.target_table),
        getChanges(log),
        log.target_id || '',
      ]);
      const csv = [heading, ...body]
        .map((row) => row.map((cell) => csvValue(cell)).join(','))
        .join('\r\n');
      const blob = new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `audit-log-${new Date().toISOString().slice(0, 10)}.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (exportError) {
      setError(exportError instanceof Error ? exportError.message : 'Could not export this audit report.');
    } finally {
      setExporting(false);
    }
  }

  async function printLogs() {
    setExporting(true);
    setError('');
    try {
      const rows = await getMatchingRows();
      setPrintRows(rows);
      setPrintedAt(formatDate(new Date().toISOString()));
      window.setTimeout(() => window.print(), 50);
    } catch (printError) {
      setError(printError instanceof Error ? printError.message : 'Could not prepare this audit report for printing.');
    } finally {
      setExporting(false);
    }
  }

  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const firstResult = total === 0 ? 0 : page * PAGE_SIZE + 1;
  const lastResult = Math.min(total, (page + 1) * PAGE_SIZE);

  return (
    <div className="page-stack audit-page">
      <div className="page-heading audit-heading">
        <div>
          <span className="eyebrow">School administration</span>
          <h1>Audit log</h1>
          <p>School-wide activity, changes, and public access events.</p>
        </div>
        <div className="audit-heading-actions">
          <button className="button button-quiet" type="button" onClick={() => void loadLogs()} disabled={loading}>
            <RefreshCw size={16} className={loading ? 'is-spinning' : ''} />Refresh
          </button>
          <button className="button button-quiet" type="button" onClick={() => void exportCsv()} disabled={exporting || total === 0}>
            <Download size={16} />Export CSV
          </button>
          <button className="button button-primary" type="button" onClick={() => void printLogs()} disabled={exporting || total === 0}>
            <Printer size={16} />Print report
          </button>
        </div>
      </div>

      {!canView && <ErrorState message="This school role cannot view its audit history." />}
      {error && <ErrorState message={error} />}

      {canView && (
        <>
          <section className="audit-summary" aria-label="Audit summary">
            <article><span>Matching events</span><strong>{summary.total_count.toLocaleString()}</strong><small>All filtered activity</small></article>
            <article><span>Created</span><strong>{summary.created_count.toLocaleString()}</strong><small>New records</small></article>
            <article><span>Updated</span><strong>{summary.updated_count.toLocaleString()}</strong><small>Record changes</small></article>
            <article><span>Deleted</span><strong>{summary.deleted_count.toLocaleString()}</strong><small>Removed records</small></article>
            <article><span>Today</span><strong>{summary.today_count.toLocaleString()}</strong><small>UTC calendar day</small></article>
          </section>

          <section className="audit-workbench">
            <div className="audit-filter-bar">
              <label className="audit-search">
                <Search size={16} />
                <input value={search} onChange={(event) => { setSearch(event.target.value); setPage(0); }} placeholder="Search actor, area, field, record, or action" />
                {search && <button type="button" onClick={() => { setSearch(''); setPage(0); }} aria-label="Clear search"><X size={14} /></button>}
              </label>
              <label className="field audit-filter-field"><span>Action</span>
                <select value={action} onChange={(event) => { setAction(event.target.value); setPage(0); }}>
                  <option value="">All actions</option>
                  <option value="insert">Created</option>
                  <option value="update">Updated</option>
                  <option value="delete">Deleted</option>
                  <option value="public_result_lookup">Public result lookup</option>
                </select>
              </label>
              <label className="field audit-filter-field"><span>Actor</span>
                <select value={actorId} onChange={(event) => { setActorId(event.target.value); setPage(0); }}>
                  <option value="">All actors</option>
                  {actors.map((actor) => <option key={actor.id} value={actor.id}>{actor.name}</option>)}
                </select>
              </label>
              <label className="field audit-filter-field"><span>Area</span>
                <input value={targetTable} onChange={(event) => { setTargetTable(event.target.value.trim()); setPage(0); }} placeholder="e.g. students" maxLength={80} />
              </label>
              <label className="field audit-filter-field"><span>From</span>
                <input type="date" value={dateFrom} onChange={(event) => { setDateFrom(event.target.value); setPage(0); }} />
              </label>
              <label className="field audit-filter-field"><span>To</span>
                <input type="date" value={dateTo} min={dateFrom || undefined} onChange={(event) => { setDateTo(event.target.value); setPage(0); }} />
              </label>
              {(action || targetTable || actorId || search || dateFrom || dateTo) && (
                <button className="audit-reset" type="button" onClick={resetFilters}>Clear filters</button>
              )}
            </div>

            {loading ? <LoadingState label="Loading school activity…" /> : logs.length === 0
              ? <EmptyState title="No matching activity" detail="Try broadening the filters or clear the search." />
              : (
                <div className="audit-table-wrap">
                  <table className="audit-table">
                    <thead>
                      <tr>
                        <th>When</th>
                        <th>Actor</th>
                        <th>Action</th>
                        <th>Area</th>
                        <th>Changed fields</th>
                        <th>Record</th>
                      </tr>
                    </thead>
                    <tbody>
                      {logs.map((log) => (
                        <tr key={log.id}>
                          <td><time dateTime={log.created_at}>{formatDate(log.created_at)}</time></td>
                          <td><span className="audit-actor">{log.actor_name || 'System / public'}</span></td>
                          <td><span className={`audit-action audit-action-${log.action}`}>{actionLabel(log.action)}</span></td>
                          <td><span className="audit-area">{formatArea(log.target_table)}</span></td>
                          <td><span className="audit-changes" title={getChanges(log)}>{getChanges(log)}</span></td>
                          <td><code>{log.target_id ? `${log.target_id.slice(0, 8)}…` : '—'}</code></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

            <div className="audit-pagination">
              <span>{total === 0 ? '0 events' : `${firstResult.toLocaleString()}–${lastResult.toLocaleString()} of ${total.toLocaleString()} events`}</span>
              <div>
                <button className="button button-quiet" type="button" onClick={() => setPage((current) => Math.max(0, current - 1))} disabled={page === 0 || loading}>
                  <ChevronLeft size={16} />Previous
                </button>
                <span className="audit-page-number">Page {page + 1} of {pageCount}</span>
                <button className="button button-quiet" type="button" onClick={() => setPage((current) => current + 1)} disabled={(page + 1) * PAGE_SIZE >= total || loading}>
                  Next<ChevronRight size={16} />
                </button>
              </div>
            </div>
          </section>
        </>
      )}

      <section className="audit-print-report" aria-hidden="true">
        <header>
          <div>
            <span>School activity report</span>
            <h1>{activeMembership?.school?.name || 'School audit log'}</h1>
            <p>
              Audit log
              {action ? ` · ${actionLabel(action)}` : ''}
              {targetTable ? ` · ${formatArea(targetTable)}` : ''}
              {dateFrom ? ` · From ${dateFrom}` : ''}
              {dateTo ? ` · To ${dateTo}` : ''}
            </p>
        </div>
        </header>
        <small>Generated {printedAt || formatDate(new Date().toISOString())} · {printRows.length} of {total.toLocaleString()} matching events</small>
        <table>
          <thead><tr><th>When</th><th>Actor</th><th>Action</th><th>Area</th><th>Changed fields</th><th>Record</th></tr></thead>
          <tbody>{printRows.map((log) => (
            <tr key={log.id}>
              <td>{formatDate(log.created_at)}</td>
              <td>{log.actor_name || 'System / public'}</td>
              <td>{actionLabel(log.action)}</td>
              <td>{formatArea(log.target_table)}</td>
              <td>{getChanges(log)}</td>
              <td>{log.target_id ? log.target_id : '—'}</td>
            </tr>
          ))}</tbody>
        </table>
        <footer>Campus Connect · School activity record</footer>
      </section>
    </div>
  );
}
