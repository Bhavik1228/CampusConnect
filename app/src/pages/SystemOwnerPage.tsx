import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Activity, AlertTriangle, Building2, CalendarDays, Check, CircleDollarSign, Database, ExternalLink, GraduationCap,
  HardDrive, History, KeyRound, LifeBuoy, RefreshCw, Server, ShieldAlert, UserRound, UsersRound, X,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { ErrorState, LoadingState } from '../components/Feedback';
import { requireSupabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { invokeSystemOwnerAction } from '../lib/system-owner-actions';
import { CAMPUS_CONNECT_VERSION } from '../config/campus-connect-version';

type Dashboard = {
  generatedAt?: string;
  stats: {
    schools: number;
    activeSchools: number;
    suspendedSchools: number;
    users: number;
    students: number;
    teachers: number;
    pendingStorageRequests: number;
  };
  managedStorageConfigured: boolean;
  pendingSupportCases: number;
  securityAlerts: { windowDays: number; count: number; latestAt: string | null };
  openIncidents: {
    count: number;
    items: { id: string; title: string; severity: string; status: string; started_at: string; affected_services: string }[];
  };
  roles: { role: string; users: number }[];
  recentSchools: { id: string; name: string; platform_status: 'active' | 'suspended'; managed_storage_enabled: boolean; created_at: string }[];
  recentActivity: { id: string; action: string; target_type: string; target_id: string | null; details: Record<string, unknown>; created_at: string; actor_name: string | null }[];
  storageRequests: { id: string; school_id: string; school_name: string; requested_by: string; requester_name: string | null; requester_email: string | null; message: string; status: string; created_at: string }[];
  alerts: { schoolsWithoutAdmin: number; suspendedSchools: number };
  setupHealth: {
    totalSchools: number;
    checkedSchools: number;
    staleSchools: number;
    schools: {
      schoolId: string;
      schoolName: string;
      score: number | null;
      status: string;
      stale: boolean;
      lastCheckedAt: string | null;
    }[];
  };
  performance: {
    windowDays: number;
    sampleCount: number;
    metrics: { name: string; count: number; p75: number | null }[];
  };
};
type UsageRange = { fromDate: string; throughDate: string; schoolId: string };
type UsageDaily = {
  date: string;
  pageRenders: number;
  apiSamples: number;
  databaseSamples: number;
  activeUsers: number;
  activeSessions: number;
  activeSchools: number;
};
type UsageSchool = {
  schoolId: string;
  schoolName: string;
  hasTelemetry: boolean;
  events: number;
  pageRenders: number;
  apiSamples: number;
  databaseSamples: number;
  activeUsers: number;
  activeSessions: number;
  modulesUsed: number;
  lastActivity: string | null;
};
type UsageAnalytics = {
  fromDate: string;
  throughDate: string;
  selectedSchoolId: string | null;
  registeredSchools: number;
  reportingSchools: number;
  coveragePercent: number | null;
  totals: {
    events: number;
    pageRenders: number;
    apiSamples: number;
    databaseSamples: number;
    activeUsers: number;
    activeSessions: number;
    lastActivity: string | null;
  };
  previousTotals: { events: number | null; activeUsers: number | null };
  comparisonAvailable: boolean;
  daily: UsageDaily[];
  schools: UsageSchool[];
  schoolOptions: { schoolId: string; schoolName: string }[];
};
type SystemHealth = {
  observedAt: string;
  checks: { name: string; status: string; latencyMs: number | null; message: string }[];
  uptimeHistory: {
    windowDays: number;
    windowStart: string;
    components: {
      name: string;
      sampleCount: number;
      uptimePercent: number | null;
      lastStatus: string | null;
      firstCheckedAt: string | null;
      lastCheckedAt: string | null;
      incidents: { startedAt: string; recoveredAt: string | null; durationSeconds: number }[];
    }[];
  };
};
type DeploymentStatus = {
  id: string;
  name: string;
  url: string;
  inspectorUrl: string;
  state: string;
  createdAt: number;
  readyAt: number | null;
  commit: { message: string; sha: string; branch: string };
};

function isDeploymentStatus(value: unknown): value is DeploymentStatus {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const deployment = value as Record<string, unknown>;
  if (typeof deployment.commit !== 'object' || deployment.commit === null || Array.isArray(deployment.commit)) return false;
  const commit = deployment.commit as Record<string, unknown>;
  return typeof deployment.id === 'string'
    && typeof deployment.name === 'string'
    && typeof deployment.url === 'string'
    && typeof deployment.inspectorUrl === 'string'
    && typeof deployment.state === 'string'
    && typeof deployment.createdAt === 'number'
    && Number.isFinite(deployment.createdAt)
    && (deployment.readyAt === null || (typeof deployment.readyAt === 'number' && Number.isFinite(deployment.readyAt)))
    && typeof commit.message === 'string'
    && typeof commit.sha === 'string'
    && typeof commit.branch === 'string';
}

function formatLabel(value: string) {
  return value.replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatDate(value: string | number) {
  return new Date(value).toLocaleString();
}

function statusClass(value: string) {
  return value.toLowerCase().replaceAll(' ', '-').replaceAll('_', '-');
}

function formatDuration(seconds: number) {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (days) return `${days}d ${hours}h`;
  if (hours) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

function dateDaysAgo(days: number, throughDate = new Date().toISOString().slice(0, 10)) {
  const date = new Date(`${throughDate}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

function defaultUsageRange(): UsageRange {
  const throughDate = new Date().toISOString().slice(0, 10);
  return { fromDate: dateDaysAgo(29, throughDate), throughDate, schoolId: '' };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isUsageAnalytics(value: unknown): value is UsageAnalytics {
  if (!isRecord(value) || !isRecord(value.totals) || !isRecord(value.previousTotals)) return false;
  return typeof value.fromDate === 'string'
    && typeof value.throughDate === 'string'
    && (value.selectedSchoolId === null || typeof value.selectedSchoolId === 'string')
    && typeof value.registeredSchools === 'number'
    && typeof value.reportingSchools === 'number'
    && (typeof value.coveragePercent === 'number' || value.coveragePercent === null)
    && typeof value.totals.events === 'number'
    && typeof value.totals.pageRenders === 'number'
    && typeof value.totals.apiSamples === 'number'
    && typeof value.totals.databaseSamples === 'number'
    && typeof value.totals.activeUsers === 'number'
    && typeof value.totals.activeSessions === 'number'
    && (typeof value.totals.lastActivity === 'string' || value.totals.lastActivity === null)
    && (typeof value.previousTotals.events === 'number' || value.previousTotals.events === null)
    && (typeof value.previousTotals.activeUsers === 'number' || value.previousTotals.activeUsers === null)
    && typeof value.comparisonAvailable === 'boolean'
    && Array.isArray(value.daily)
    && value.daily.every((day) => isRecord(day)
      && typeof day.date === 'string'
      && typeof day.pageRenders === 'number'
      && typeof day.apiSamples === 'number'
      && typeof day.databaseSamples === 'number'
      && typeof day.activeUsers === 'number'
      && typeof day.activeSessions === 'number'
      && typeof day.activeSchools === 'number')
    && Array.isArray(value.schools)
    && value.schools.every((school) => isRecord(school)
      && typeof school.schoolId === 'string'
      && typeof school.schoolName === 'string'
      && typeof school.hasTelemetry === 'boolean'
      && typeof school.events === 'number'
      && typeof school.activeUsers === 'number'
      && (typeof school.lastActivity === 'string' || school.lastActivity === null))
    && Array.isArray(value.schoolOptions)
    && value.schoolOptions.every((school) => isRecord(school)
      && typeof school.schoolId === 'string'
      && typeof school.schoolName === 'string');
}

function periodComparison(current: number, previous: number | null, available: boolean) {
  if (!available || previous === null) return 'No previous-period comparison';
  if (previous === 0) return current === 0 ? 'No change from previous period' : 'New activity this period';
  const change = ((current - previous) / previous) * 100;
  return `${change > 0 ? '+' : ''}${change.toFixed(1)}% vs previous period`;
}

function formatDay(value: string) {
  return new Date(`${value}T12:00:00.000Z`).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

export function SystemOwnerPage() {
  const { user } = useAuth();
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [systemHealth, setSystemHealth] = useState<SystemHealth | null>(null);
  const [systemHealthError, setSystemHealthError] = useState('');
  const [deploymentStatus, setDeploymentStatus] = useState<DeploymentStatus | null>(null);
  const [deploymentStatusError, setDeploymentStatusError] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const [healthQuery, setHealthQuery] = useState('');
  const [pendingAction, setPendingAction] = useState('');
  const [usageRange, setUsageRange] = useState<UsageRange>(defaultUsageRange);
  const [appliedUsageRange, setAppliedUsageRange] = useState<UsageRange>(defaultUsageRange);
  const [usageAnalytics, setUsageAnalytics] = useState<UsageAnalytics | null>(null);
  const [dailyUsage, setDailyUsage] = useState<UsageAnalytics | null>(null);
  const [monthlyUsage, setMonthlyUsage] = useState<UsageAnalytics | null>(null);
  const [usageLoading, setUsageLoading] = useState(true);
  const [usageError, setUsageError] = useState('');

  const loadDashboard = useCallback(async (background = false) => {
    if (!user) return;
    if (background) setRefreshing(true);
    else setLoading(true);
    setError('');
    setSystemHealth(null);
    setSystemHealthError('');
    setDeploymentStatus(null);
    setDeploymentStatusError('');
    try {
      const { data: authorization, error: authorizationError } = await requireSupabase().functions.invoke('system-owner-admin', {
        body: { action: 'check' },
      });
      if (authorizationError) throw authorizationError;
      if (authorization?.authorized !== true) throw new Error('This panel is restricted to the Campus Connect system owner.');
      const [dashboardResult, healthResult, deploymentResult] = await Promise.all([
        requireSupabase().functions.invoke('system-owner-admin', { body: { action: 'dashboard' } }),
        requireSupabase().functions.invoke('system-owner-admin', { body: { action: 'system-health' } }),
        requireSupabase().functions.invoke('system-owner-admin', { body: { action: 'deployment-status' } }),
      ]);
      const { data, error: dashboardError } = dashboardResult;
      if (dashboardError) throw dashboardError;
      if (!data?.dashboard?.stats || !data.dashboard.setupHealth) throw new Error('The system owner service returned an invalid dashboard response.');
      setDashboard(data.dashboard as Dashboard);
      if (healthResult.error) {
        setSystemHealth(null);
        setSystemHealthError(healthResult.error.message);
      } else if (Array.isArray(healthResult.data?.checks)
        && typeof healthResult.data?.observedAt === 'string'
        && healthResult.data?.uptimeHistory
        && Array.isArray(healthResult.data.uptimeHistory.components)) {
        setSystemHealth(healthResult.data as SystemHealth);
        setSystemHealthError('');
      } else {
        setSystemHealth(null);
        setSystemHealthError('The system health service returned an invalid response.');
      }
      if (deploymentResult.error) {
        setDeploymentStatusError(deploymentResult.error.message);
      } else if (deploymentResult.data?.deploymentStatus === null) {
        setDeploymentStatus(null);
      } else if (isDeploymentStatus(deploymentResult.data?.deploymentStatus)) {
        setDeploymentStatus(deploymentResult.data.deploymentStatus);
      } else {
        setDeploymentStatusError('The deployment status service returned an invalid response.');
      }
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load the system owner dashboard.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user]);

  const loadUsageAnalytics = useCallback(async () => {
    if (!user) return;
    setUsageLoading(true);
    setUsageError('');
    setUsageAnalytics(null);
    setDailyUsage(null);
    setMonthlyUsage(null);
    try {
      const today = new Date().toISOString().slice(0, 10);
      const invokeAnalytics = (fromDate: string, throughDate: string) =>
        requireSupabase().functions.invoke('system-owner-admin', {
          body: {
            action: 'usage-analytics',
            fromDate,
            throughDate,
            schoolId: appliedUsageRange.schoolId || null,
          },
        });
      const rangeIncludesToday = appliedUsageRange.fromDate <= today && appliedUsageRange.throughDate >= today;
      const [rangeResult, monthlyResult, dailyResult] = await Promise.all([
        invokeAnalytics(appliedUsageRange.fromDate, appliedUsageRange.throughDate),
        invokeAnalytics(dateDaysAgo(29, today), today),
        rangeIncludesToday ? Promise.resolve(null) : invokeAnalytics(today, today),
      ]);
      for (const result of [rangeResult, monthlyResult, dailyResult]) {
        if (result?.error) throw result.error;
      }
      const range = rangeResult.data?.usageAnalytics;
      const daily = rangeIncludesToday ? range : dailyResult?.data?.usageAnalytics;
      const monthly = monthlyResult.data?.usageAnalytics;
      if (!isUsageAnalytics(range) || !isUsageAnalytics(daily) || !isUsageAnalytics(monthly)) {
        throw new Error('The system owner service returned invalid usage analytics.');
      }
      setUsageAnalytics(range);
      setDailyUsage(daily);
      setMonthlyUsage(monthly);
    } catch (loadError) {
      setUsageError(loadError instanceof Error ? loadError.message : 'Could not load platform usage analytics.');
    } finally {
      setUsageLoading(false);
    }
  }, [appliedUsageRange, user]);

  useEffect(() => { void loadDashboard(); }, [loadDashboard]);
  useEffect(() => { void loadUsageAnalytics(); }, [loadUsageAnalytics]);

  const filteredSchools = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return (dashboard?.recentSchools ?? []).filter((school) => !needle || school.name.toLocaleLowerCase().includes(needle));
  }, [dashboard?.recentSchools, query]);
  const filteredSetupHealthSchools = useMemo(() => {
    const needle = healthQuery.trim().toLocaleLowerCase();
    return (dashboard?.setupHealth.schools ?? []).filter((school) =>
      !needle
      || school.schoolName.toLocaleLowerCase().includes(needle)
      || school.status.toLocaleLowerCase().includes(needle));
  }, [dashboard?.setupHealth.schools, healthQuery]);
  const getPerformanceMetric = (name: string) => dashboard?.performance.metrics.find((metric) => metric.name === name);
  const formatPerformanceMetric = (name: string) => {
    const metric = getPerformanceMetric(name);
    if (!metric || metric.p75 === null) return '—';
    return name === 'cls' ? metric.p75.toFixed(3) : `${Math.round(metric.p75)} ms`;
  };

  function applyUsageFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const today = new Date().toISOString().slice(0, 10);
    const rangeDays = (Date.parse(`${usageRange.throughDate}T00:00:00.000Z`)
      - Date.parse(`${usageRange.fromDate}T00:00:00.000Z`)) / 86400000;
    if (usageRange.fromDate > usageRange.throughDate || usageRange.throughDate > today || rangeDays > 89) {
      setUsageError('Choose a valid date range of up to 90 days ending today or earlier.');
      return;
    }
    setAppliedUsageRange(usageRange);
  }

  function viewSchoolAnalytics(schoolId: string) {
    const nextRange = { ...appliedUsageRange, schoolId };
    setUsageRange(nextRange);
    setAppliedUsageRange(nextRange);
  }

  const today = new Date().toISOString().slice(0, 10);
  const dailyActiveUsers = dailyUsage?.daily.find((day) => day.date === today)?.activeUsers ?? 0;
  const monthlyActiveUsers = monthlyUsage?.totals.activeUsers ?? 0;
  const maxDailyActiveUsers = Math.max(1, ...(usageAnalytics?.daily.map((day) => day.activeUsers) ?? []));
  const maxRoleUsers = Math.max(1, ...(dashboard?.roles.map((role) => role.users) ?? []));
  const attentionCount = dashboard
    ? dashboard.stats.pendingStorageRequests
      + dashboard.pendingSupportCases
      + dashboard.securityAlerts.count
      + dashboard.openIncidents.count
      + dashboard.alerts.schoolsWithoutAdmin
      + dashboard.stats.suspendedSchools
    : 0;
  const healthIssues = systemHealth?.checks.filter((check) => check.status !== 'pass').length ?? 0;
  const platformStatus = !systemHealth
    ? systemHealthError ? 'Service checks unavailable' : 'Service checks pending'
    : healthIssues
      ? `${healthIssues} service check${healthIssues === 1 ? '' : 's'} need attention`
      : 'All monitored services operational';

  async function setSchoolStatus(schoolId: string, status: 'active' | 'suspended') {
    setPendingAction(schoolId);
    setError('');
    setNotice('');
    try {
      const { error: actionError } = await invokeSystemOwnerAction({
        body: { action: 'set-school-status', schoolId, status },
      });
      if (actionError) throw actionError;
      setNotice(status === 'suspended' ? 'School suspended. Workspace access has been disabled.' : 'School reactivated.');
      await loadDashboard(true);
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : 'Could not update school status.');
    } finally {
      setPendingAction('');
    }
  }

  async function reviewStorageRequest(requestId: string, decision: 'approved' | 'denied') {
    setPendingAction(requestId);
    setError('');
    setNotice('');
    try {
      const { error: actionError } = await invokeSystemOwnerAction({
        body: { action: 'review-storage-request', requestId, decision },
      });
      if (actionError) throw actionError;
      setNotice(decision === 'approved' ? 'Managed storage enabled for the school.' : 'Managed-storage request denied.');
      await loadDashboard(true);
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : 'Could not review the storage request.');
    } finally {
      setPendingAction('');
    }
  }

  if (loading) return <main className="system-owner-page"><LoadingState label="Verifying owner access and loading platform data…" /></main>;

  return (
    <main className="system-owner-page">
      <header className="system-owner-header">
        <div><span className="eyebrow">Platform overview</span><h1>System owner dashboard</h1><p>Cross-school activity, platform health, and operational priorities.</p><small>Campus Connect {CAMPUS_CONNECT_VERSION}</small></div>
        <div className="system-owner-header-actions">
          <button className="button button-quiet" onClick={() => { void loadDashboard(true); void loadUsageAnalytics(); }} disabled={refreshing || usageLoading}><RefreshCw size={15} className={refreshing || usageLoading ? 'system-owner-spinning' : ''} /> Refresh</button>
        </div>
      </header>
      {error && <ErrorState message={error} />}
      {notice && <p className="inline-success" role="status">{notice}</p>}
      {dashboard && <>
        <section className="system-owner-pulse" aria-label="Platform pulse">
          <div className="system-owner-pulse-intro">
            <span className={`system-owner-pulse-status${systemHealth ? healthIssues ? ' attention' : ' healthy' : ' pending'}`}>
              <span aria-hidden="true" />{platformStatus}
            </span>
            <h2>Platform at a glance</h2>
            <p>School activity, service health, and operational work in one place.</p>
          </div>
          <div className="system-owner-pulse-metrics">
            <div><span>Items to review</span><strong>{attentionCount.toLocaleString()}</strong></div>
            <div><span>Services monitored</span><strong>{systemHealth ? `${systemHealth.checks.length - healthIssues} / ${systemHealth.checks.length}` : '—'}</strong></div>
            <div><span>Latest deployment</span><strong>{deploymentStatus ? formatLabel(deploymentStatus.state) : 'Not available'}</strong></div>
          </div>
          <nav className="system-owner-pulse-actions" aria-label="Platform shortcuts">
            <Link to="/system-owner/schools"><Building2 size={16} />Manage schools</Link>
            <Link to="/system-owner/errors/incidents"><AlertTriangle size={16} />Review incidents</Link>
            <Link to="/system-owner/api-health"><Server size={16} />Service health</Link>
          </nav>
          <p className="system-owner-pulse-updated">
            Snapshot updated {dashboard.generatedAt ? formatDate(dashboard.generatedAt) : 'during this session'}
          </p>
        </section>
        <section className="system-owner-stat-grid" aria-label="Platform summary metrics">
          <article className="system-owner-stat">
            <span><Building2 size={17} /></span><small>Registered schools</small>
            <strong>{dashboard.stats.schools.toLocaleString()}</strong>
            <p>{dashboard.stats.activeSchools.toLocaleString()} active · {dashboard.stats.suspendedSchools.toLocaleString()} inactive</p>
            <Link to="/system-owner/schools">Manage schools</Link>
          </article>
          <article className="system-owner-stat">
            <span><UserRound size={17} /></span><small>Registered users</small>
            <strong>{dashboard.stats.users.toLocaleString()}</strong><p>Unique Campus Connect accounts</p>
          </article>
          <article className="system-owner-stat">
            <span><GraduationCap size={17} /></span><small>Students</small>
            <strong>{dashboard.stats.students.toLocaleString()}</strong><p>Across registered schools</p>
          </article>
          <article className="system-owner-stat">
            <span><UsersRound size={17} /></span><small>Teachers</small>
            <strong>{dashboard.stats.teachers.toLocaleString()}</strong><p>Across registered schools</p>
          </article>
          <article className="system-owner-stat">
            <span><Activity size={17} /></span><small>Daily active users</small>
            <strong>{usageLoading ? '…' : dailyUsage ? dailyActiveUsers.toLocaleString() : '—'}</strong>
            <p>Distinct accounts with telemetry today</p>
          </article>
          <article className="system-owner-stat">
            <span><CalendarDays size={17} /></span><small>Monthly active users</small>
            <strong>{usageLoading ? '…' : monthlyUsage ? monthlyActiveUsers.toLocaleString() : '—'}</strong>
            <p>Distinct accounts in the last 30 days</p>
          </article>
          <article className="system-owner-stat">
            <span><LifeBuoy size={17} /></span><small>Pending support cases</small>
            <strong>{dashboard.pendingSupportCases.toLocaleString()}</strong>
            <p><Link to="/system-owner/support">Open support centre</Link></p>
          </article>
          <article className="system-owner-stat">
            <span><ShieldAlert size={17} /></span><small>Sign-in alert groups · 30 days</small>
            <strong>{dashboard.securityAlerts.count.toLocaleString()}</strong>
            <p>{dashboard.securityAlerts.latestAt ? `Latest ${formatDate(dashboard.securityAlerts.latestAt)}` : 'No alerts recorded'}</p>
          </article>
          <article className="system-owner-stat">
            <span><AlertTriangle size={17} /></span><small>Unresolved incidents</small>
            <strong>{dashboard.openIncidents.count.toLocaleString()}</strong>
            <p><Link to="/system-owner/errors/incidents">Review incident log</Link></p>
          </article>
        </section>

        <section className="content-card system-owner-panel" id="platform-activity">
          <div className="system-owner-panel-heading">
            <div><span className="eyebrow">Usage analytics</span><h2>Platform activity</h2>
              <p>Activity recorded by school workspaces. Active users are distinct signed-in profiles with telemetry.</p>
            </div>
          <div className="system-owner-header-actions"><Link className="button button-quiet" to="/system-owner/usage-analytics">Detailed analytics</Link><Activity size={18} /></div>
          </div>
          <form className="system-owner-usage-filters" onSubmit={applyUsageFilters}>
            <label><span>From</span><input type="date" required value={usageRange.fromDate} min={dateDaysAgo(89, today)} max={today} onChange={(event) => setUsageRange((current) => ({ ...current, fromDate: event.target.value }))} /></label>
            <label><span>Through</span><input type="date" required value={usageRange.throughDate} min={usageRange.fromDate} max={today} onChange={(event) => setUsageRange((current) => ({ ...current, throughDate: event.target.value }))} /></label>
            <label className="system-owner-usage-school-filter"><span>School</span>
              <select value={usageRange.schoolId} onChange={(event) => setUsageRange((current) => ({ ...current, schoolId: event.target.value }))}>
                <option value="">All schools</option>
                {(usageAnalytics?.schoolOptions ?? []).map((school) => <option key={school.schoolId} value={school.schoolId}>{school.schoolName}</option>)}
              </select>
            </label>
            <button type="submit" className="button button-secondary" disabled={usageLoading}><CalendarDays size={15} /> Apply filters</button>
          </form>
          {usageError && <ErrorState message={usageError} />}
          {!usageAnalytics && usageLoading && <LoadingState label="Loading school activity analytics…" />}
          {usageAnalytics && <>
            <div className="system-owner-usage-metrics">
              <article><span>Active users in period</span><strong>{usageAnalytics.totals.activeUsers.toLocaleString()}</strong><small>{periodComparison(usageAnalytics.totals.activeUsers, usageAnalytics.previousTotals.activeUsers, usageAnalytics.comparisonAvailable)}</small></article>
              <article><span>Recorded events</span><strong>{usageAnalytics.totals.events.toLocaleString()}</strong><small>{periodComparison(usageAnalytics.totals.events, usageAnalytics.previousTotals.events, usageAnalytics.comparisonAvailable)}</small></article>
              <article><span>Page views</span><strong>{usageAnalytics.totals.pageRenders.toLocaleString()}</strong><small>{usageAnalytics.totals.activeSessions.toLocaleString()} distinct sessions</small></article>
              <article><span>API / database samples</span><strong>{(usageAnalytics.totals.apiSamples + usageAnalytics.totals.databaseSamples).toLocaleString()}</strong><small>{usageAnalytics.totals.apiSamples.toLocaleString()} API · {usageAnalytics.totals.databaseSamples.toLocaleString()} database</small></article>
            </div>
            <div className="system-owner-usage-chart-heading">
              <div><strong>Daily active users</strong><small>{usageAnalytics.fromDate} – {usageAnalytics.throughDate}</small></div>
              <span>{usageAnalytics.reportingSchools.toLocaleString()} of {usageAnalytics.registeredSchools.toLocaleString()} schools reporting</span>
            </div>
            <div className="system-owner-usage-chart" role="img" aria-label={`Daily active users from ${usageAnalytics.fromDate} through ${usageAnalytics.throughDate}`}>
              {usageAnalytics.daily.length ? usageAnalytics.daily.map((day) => (
                <div className="system-owner-usage-bar-column" key={day.date} title={`${formatDay(day.date)}: ${day.activeUsers} active users, ${day.pageRenders} page views`}>
                  <span className="system-owner-usage-bar-value">{day.activeUsers || ''}</span>
                  <div className="system-owner-usage-bar-track"><span style={{ height: `${day.activeUsers ? Math.max(4, day.activeUsers / maxDailyActiveUsers * 100) : 0}%` }} /></div>
                  <small>{formatDay(day.date)}</small>
                </div>
              )) : <p className="system-owner-muted">No activity was recorded for this range.</p>}
            </div>
            <p className="system-owner-muted">Comparison uses the immediately preceding period of equal length when telemetry is available. Coverage: {usageAnalytics.coveragePercent === null ? '—' : `${usageAnalytics.coveragePercent}%`}. {usageAnalytics.totals.lastActivity ? `Last recorded activity ${formatDate(usageAnalytics.totals.lastActivity)}.` : 'No telemetry has been recorded in this period.'}</p>
            <div className="system-owner-panel-heading">
              <div><span className="eyebrow">School drill-down</span><h3>Activity by school</h3></div>
              <Link className="button button-quiet" to="/system-owner/schools">School management</Link>
            </div>
            <div className="system-owner-usage-school-list" aria-label="School activity results">
              {usageAnalytics.schools.map((school) => (
                <article key={school.schoolId}>
                  <div><strong>{school.schoolName}</strong><small>{school.hasTelemetry ? `Last activity ${school.lastActivity ? formatDate(school.lastActivity) : 'not available'}` : 'No telemetry in this period'}</small></div>
                  <span>{school.activeUsers.toLocaleString()} users</span>
                  <span>{school.events.toLocaleString()} events</span>
                  <button type="button" className="button button-quiet" disabled={usageLoading || appliedUsageRange.schoolId === school.schoolId} onClick={() => viewSchoolAnalytics(school.schoolId)}>
                    {appliedUsageRange.schoolId === school.schoolId ? 'Selected' : 'View'}
                  </button>
                </article>
              ))}
            </div>
          </>}
        </section>
      </>}
      <section className="content-card system-owner-panel">
        <div className="system-owner-panel-heading"><div><span className="eyebrow">Production deployment</span><h2>Deployment status</h2><p>Latest production deployment reported by Vercel.</p></div><History size={18} /></div>
        {deploymentStatusError && <ErrorState message={deploymentStatusError} />}
        {deploymentStatus && <>
          <div className="system-owner-release-meta">
            <span className={`health-status ${deploymentStatus.state === 'READY' ? 'health-status-operational' : deploymentStatus.state === 'ERROR' ? 'health-status-failed' : deploymentStatus.state === 'CANCELED' ? 'health-status-unavailable' : 'health-status-degraded'}`}>{formatLabel(deploymentStatus.state)}</span>
            <span>{deploymentStatus.name}</span>
            <span>{formatDate(deploymentStatus.readyAt ?? deploymentStatus.createdAt)}</span>
            {deploymentStatus.commit.sha && <code>{deploymentStatus.commit.sha}</code>}
          </div>
          <p>{deploymentStatus.commit.message || 'Vercel did not provide a linked commit message.'}</p>
          <div className="system-owner-header-actions">
            <a className="button button-quiet" href={deploymentStatus.inspectorUrl} target="_blank" rel="noreferrer">Vercel details <ExternalLink size={14} /></a>
            <Link className="button button-secondary" to="/system-owner/releases">Release history</Link>
          </div>
        </>}
        {!deploymentStatus && !deploymentStatusError && <p className="system-owner-muted">No production deployment was returned by Vercel.</p>}
      </section>
      <section className="content-card system-owner-panel">
        <div className="system-owner-panel-heading"><div><span className="eyebrow">Live service checks</span><h2>System health overview</h2><p>Live connectivity checks for the application, database, authentication, and storage.</p></div><Server size={18} /></div>
        {systemHealthError && <ErrorState message={systemHealthError} />}
        {systemHealth && <>
          <div className="system-owner-stat-grid" aria-label="System health checks">
            {systemHealth.checks.map((check) => {
              const Icon = check.name === 'database' ? Database
                : check.name === 'authentication' ? KeyRound
                  : check.name === 'storage' ? HardDrive : Server;
              return <article className="system-owner-stat" key={check.name}>
                <span><Icon size={17} /></span>
                <small>{formatLabel(check.name)}</small>
                <strong className={`health-status health-status-${statusClass(check.status)}`}>{formatLabel(check.status)}</strong>
                <p>{check.latencyMs === null ? check.message : `${check.latencyMs} ms · ${check.message}`}</p>
              </article>;
            })}
          </div>
          <p className="system-owner-muted">Last checked {formatDate(systemHealth.observedAt)}. A successful check confirms the service responds; it is not a full data-integrity audit.</p>
          <div className="system-owner-panel-heading"><div><span className="eyebrow">Last {systemHealth.uptimeHistory.windowDays} days</span><h3>Uptime history</h3><p>Availability is calculated from recorded checks. Outage starts and recovery times show the first failed and first succeeding observations.</p></div><Activity size={17} /></div>
          <div className="system-owner-stat-grid" aria-label="Sampled service availability">
            {systemHealth.uptimeHistory.components.map((component) => (
              <article className="system-owner-stat" key={component.name}>
                <span><Activity size={17} /></span>
                <small>{formatLabel(component.name)} · sampled uptime</small>
                <strong>{component.uptimePercent === null ? 'No data' : `${component.uptimePercent.toFixed(2)}%`}</strong>
                <p>{component.sampleCount.toLocaleString()} checks · {component.lastStatus ? `last ${formatLabel(component.lastStatus)}` : 'not yet checked'}</p>
              </article>
            ))}
          </div>
          {(() => {
            const incidents = systemHealth.uptimeHistory.components.flatMap((component) =>
              component.incidents.map((incident) => ({ ...incident, component: component.name })))
              .sort((left, right) => right.startedAt.localeCompare(left.startedAt));
            return incidents.length ? <div className="system-owner-activity-list" aria-label="Recorded outages and recoveries">
              {incidents.map((incident) => <article key={`${incident.component}-${incident.startedAt}`}>
                <span className="system-owner-activity-icon"><AlertTriangle size={14} /></span>
                <div><strong>{formatLabel(incident.component)} · {incident.recoveredAt ? 'Recovered' : 'Ongoing at last check'}</strong>
                  <small>First unavailable check: {formatDate(incident.startedAt)} · {incident.recoveredAt ? `First successful check: ${formatDate(incident.recoveredAt)}` : 'Awaiting a successful check'}</small>
                </div>
                <time>{formatDuration(incident.durationSeconds)}</time>
              </article>)}
            </div> : <p className="system-owner-muted"><Check size={15} /> No unavailable health checks were recorded in this period.</p>;
          })()}
          <p className="system-owner-muted">Dashboard refreshes record checks. For automatic checks every 5 minutes, configure the matching monitor secret in Supabase and GitHub Actions. Times reflect observations, not the exact moment an outage began; missed runs create gaps and are not counted as downtime.</p>
        </>}
        {!systemHealth && !systemHealthError && <LoadingState label="Checking platform services…" />}
      </section>
      <section className="content-card system-owner-panel">
        <div className="system-owner-panel-heading"><div><span className="eyebrow">Operations · last {dashboard?.performance.windowDays ?? 7} days</span><h2>Platform performance monitor</h2><p>Aggregated browser experience metrics across participating school workspaces.</p></div><Activity size={17} /></div>
        <div className="system-owner-stat-grid" aria-label="Platform performance metrics">
          <article className="system-owner-stat"><span><Activity size={17} /></span><small>Samples received</small><strong>{(dashboard?.performance.sampleCount ?? 0).toLocaleString()}</strong><p>Up to 5,000 recent records</p></article>
          <article className="system-owner-stat"><span><RefreshCw size={17} /></span><small>LCP · p75</small><strong>{formatPerformanceMetric('lcp')}</strong><p>{getPerformanceMetric('lcp')?.count ?? 0} samples</p></article>
          <article className="system-owner-stat"><span><Building2 size={17} /></span><small>INP · p75</small><strong>{formatPerformanceMetric('inp')}</strong><p>{getPerformanceMetric('inp')?.count ?? 0} samples</p></article>
          <article className="system-owner-stat"><span><Check size={17} /></span><small>CLS · p75</small><strong>{formatPerformanceMetric('cls')}</strong><p>{getPerformanceMetric('cls')?.count ?? 0} samples</p></article>
        </div>
        {dashboard && dashboard.performance.sampleCount === 0 && <p className="system-owner-muted">No performance samples have been recorded yet. Metrics appear after school users close or leave a workspace session.</p>}
      </section>
      {!dashboard && !error && <ErrorState message="Platform dashboard data is not available." />}
      {dashboard && <>
        <div className="system-owner-grid">
          <section className="content-card system-owner-panel">
            <div className="system-owner-panel-heading"><div><span className="eyebrow">Platform overview</span><h2>Users by role</h2><p>Distinct user accounts with each school role.</p></div><UserRound size={17} /></div>
            {dashboard.roles.length ? <div className="system-owner-role-list">{dashboard.roles.map((role) => <div key={role.role}>
              <span>{formatLabel(role.role)}</span><strong>{role.users.toLocaleString()}</strong>
              <span className="system-owner-role-track"><span style={{ width: `${role.users / maxRoleUsers * 100}%` }} /></span>
            </div>)}</div> : <p className="system-owner-muted">No school role memberships yet.</p>}
          </section>
          <section className="content-card system-owner-panel">
            <div className="system-owner-panel-heading"><div><span className="eyebrow">Needs attention</span><h2>System alerts</h2></div><AlertTriangle size={17} /></div>
            <div className="system-owner-alerts">
              {dashboard.stats.pendingStorageRequests > 0 && <div className="system-owner-alert"><AlertTriangle size={15} /><span><strong>{dashboard.stats.pendingStorageRequests} managed-storage request{dashboard.stats.pendingStorageRequests === 1 ? '' : 's'}</strong><small>Review access requests from school administrators below.</small></span></div>}
              {dashboard.stats.pendingStorageRequests > 0 && !dashboard.managedStorageConfigured && <div className="system-owner-alert"><ShieldAlert size={15} /><span><strong>Managed R2 is not configured</strong><small>Set the platform R2 secrets before approving school requests.</small></span></div>}
              {dashboard.pendingSupportCases > 0 && <div className="system-owner-alert"><LifeBuoy size={15} /><span><strong>{dashboard.pendingSupportCases} pending support case{dashboard.pendingSupportCases === 1 ? '' : 's'}</strong><small><Link to="/system-owner/support">Review open support requests.</Link></small></span></div>}
              {dashboard.securityAlerts.count > 0 && <div className="system-owner-alert"><ShieldAlert size={15} /><span><strong>{dashboard.securityAlerts.count} sign-in alert group{dashboard.securityAlerts.count === 1 ? '' : 's'} in 30 days</strong><small>Each group represents a hashed account/network pair; identifiers are never shown.</small></span></div>}
              {dashboard.openIncidents.count > 0 && <div className="system-owner-alert"><AlertTriangle size={15} /><span><strong>{dashboard.openIncidents.count} unresolved platform incident{dashboard.openIncidents.count === 1 ? '' : 's'}</strong><small><Link to="/system-owner/errors/incidents">Open the incident log.</Link></small></span></div>}
              {dashboard.alerts.schoolsWithoutAdmin > 0 && <div className="system-owner-alert"><ShieldAlert size={15} /><span><strong>{dashboard.alerts.schoolsWithoutAdmin} school{dashboard.alerts.schoolsWithoutAdmin === 1 ? '' : 's'} without an administrator</strong><small>Check account setup and ensure each school has an owner.</small></span></div>}
              {dashboard.stats.suspendedSchools > 0 && <div className="system-owner-alert"><ShieldAlert size={15} /><span><strong>{dashboard.stats.suspendedSchools} suspended school{dashboard.stats.suspendedSchools === 1 ? '' : 's'}</strong><small>Review the suspended school list and reactivate when appropriate.</small></span></div>}
              {dashboard.stats.pendingStorageRequests === 0 && dashboard.pendingSupportCases === 0 && dashboard.securityAlerts.count === 0 && dashboard.openIncidents.count === 0 && dashboard.alerts.schoolsWithoutAdmin === 0 && dashboard.stats.suspendedSchools === 0 && <p className="system-owner-muted"><Check size={15} /> No outstanding platform alerts.</p>}
            </div>
          </section>
        </div>

        <section className="content-card system-owner-panel">
          <div className="system-owner-panel-heading">
            <div><span className="eyebrow">Cross-school readiness</span><h2>Setup &amp; data health</h2><p>Read-only readiness snapshots from each school. Detailed records remain in their school workspace.</p></div>
            <Activity size={18} />
          </div>
          <div className="system-owner-health-summary">
            <div><strong>{dashboard.setupHealth.checkedSchools} / {dashboard.setupHealth.totalSchools}</strong><span>Schools checked</span></div>
            <div><strong>{dashboard.setupHealth.staleSchools}</strong><span>Stale snapshots</span></div>
            <div><strong>{dashboard.setupHealth.totalSchools - dashboard.setupHealth.checkedSchools}</strong><span>Not checked</span></div>
          </div>
          <label className="table-search system-owner-search">
            <input value={healthQuery} onChange={(event) => setHealthQuery(event.target.value)} placeholder="Filter schools or status" aria-label="Filter setup health by school or readiness status" />
          </label>
          {filteredSetupHealthSchools.length === 0 ? (
            <p className="system-owner-muted">{dashboard.setupHealth.schools.length ? 'No schools match this filter.' : 'No schools are registered yet.'}</p>
          ) : (
            <div className="system-owner-school-list" aria-label="School setup readiness">
              {filteredSetupHealthSchools.map((school) => (
                <article className="system-owner-school system-owner-health-school" key={school.schoolId}>
                  <div>
                    <strong>{school.schoolName}</strong>
                    <small>{school.lastCheckedAt ? `Last checked ${formatDate(school.lastCheckedAt)}` : 'No health check has been run'}</small>
                  </div>
                  <div className="system-owner-health-result">
                    <strong>{school.score === null ? '—' : `${Math.round(school.score)}%`}</strong>
                    <span className={`health-status health-status-${statusClass(school.status)}`}>{school.status}</span>
                    {school.stale && <small className="system-owner-health-stale">Stale snapshot</small>}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        <section className="content-card system-owner-panel">
          <div className="system-owner-panel-heading"><div><span className="eyebrow">Support & billing workflow</span><h2>Managed storage requests</h2><p>Approve to enable the platform-managed R2 bucket for that school.</p></div><CircleDollarSign size={18} /></div>
          {!dashboard.storageRequests.length ? <p className="system-owner-muted">No pending requests.</p> : <div className="system-owner-request-list">{dashboard.storageRequests.map((request) => <article className="system-owner-request" key={request.id}>
            <div><strong>{request.school_name}</strong><small>{request.requester_name || request.requester_email || 'School administrator'} · {formatDate(request.created_at)}</small>{request.message && <p>{request.message}</p>}</div>
            <div className="system-owner-actions"><button className="button button-primary" disabled={Boolean(pendingAction) || !dashboard.managedStorageConfigured} onClick={() => void reviewStorageRequest(request.id, 'approved')}><Check size={14} /> Approve</button><button className="button button-quiet" disabled={Boolean(pendingAction)} onClick={() => void reviewStorageRequest(request.id, 'denied')}><X size={14} /> Deny</button></div>
          </article>)}</div>}
        </section>

        <section className="content-card system-owner-panel">
          <div className="system-owner-panel-heading"><div><span className="eyebrow">Platform administration</span><h2>Recently registered schools</h2><p>Quickly review status and switch a school between active and suspended.</p></div><Building2 size={18} /></div>
          <label className="table-search system-owner-search"><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Filter recent schools" aria-label="Filter recent schools" /></label>
          <div className="system-owner-school-list">{filteredSchools.map((school) => <article className="system-owner-school" key={school.id}>
            <div><strong><Link to="/system-owner/schools">{school.name}</Link></strong><small>Registered {formatDate(school.created_at)}{school.managed_storage_enabled ? ' · Managed storage' : ''}</small></div>
            <span className={`status-pill ${school.platform_status === 'active' ? 'status-active' : 'status-muted'}`}>{school.platform_status}</span>
            <button className={`button ${school.platform_status === 'active' ? 'button-quiet' : 'button-primary'}`} disabled={Boolean(pendingAction)} onClick={() => void setSchoolStatus(school.id, school.platform_status === 'active' ? 'suspended' : 'active')}>{pendingAction === school.id ? 'Saving…' : school.platform_status === 'active' ? 'Suspend' : 'Reactivate'}</button>
          </article>)}</div>
          {!filteredSchools.length && <p className="system-owner-muted">No schools match this filter.</p>}
        </section>

        <section className="content-card system-owner-panel">
          <div className="system-owner-panel-heading"><div><span className="eyebrow">Audit trail</span><h2>Recent platform activity</h2><p>Latest system-owner changes and school-scoped audit events.</p></div><Activity size={18} /></div>
          {!dashboard.recentActivity.length ? <p className="system-owner-muted">No recent activity.</p> : <div className="system-owner-activity-list">{dashboard.recentActivity.map((activity) => <article key={activity.id}><span className="system-owner-activity-icon"><Activity size={14} /></span><div><strong>{formatLabel(activity.action)}</strong><small>{activity.actor_name || 'School member'} · {activity.target_type}{typeof activity.details.school_name === 'string' ? ` · ${activity.details.school_name}` : ''}</small></div><time>{formatDate(activity.created_at)}</time></article>)}</div>}
        </section>
      </>}
    </main>
  );
}
