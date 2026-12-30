import { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-supabase-api-version',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Max-Age': '86400',
  'Vary': 'Origin, Access-Control-Request-Headers',
};

type OwnerRequest = {
  action?: unknown;
  searchTerm?: unknown;
  email?: unknown;
  password?: unknown;
  administratorId?: unknown;
  schoolId?: unknown;
  status?: unknown;
  requestId?: unknown;
  decision?: unknown;
  requestPayload?: unknown;
  search?: unknown;
  statusFilter?: unknown;
  typeFilter?: unknown;
  sortField?: unknown;
  sortAscending?: unknown;
  page?: unknown;
  pageSize?: unknown;
  school?: unknown;
  adminEmail?: unknown;
  settings?: unknown;
  enabled?: unknown;
  readOnly?: unknown;
  emergency?: unknown;
  notice?: unknown;
  scope?: unknown;
  moduleKey?: unknown;
  startsAt?: unknown;
  endsAt?: unknown;
  windowId?: unknown;
  ticketId?: unknown;
  ticketStatus?: unknown;
  ownerResponse?: unknown;
  windowDays?: unknown;
  fromDate?: unknown;
  throughDate?: unknown;
  vercelDeploymentId?: unknown;
  knownIssues?: unknown;
  cursor?: unknown;
  incidentId?: unknown;
  title?: unknown;
  severity?: unknown;
  incidentStatus?: unknown;
  startedAt?: unknown;
  resolvedAt?: unknown;
  affectedServices?: unknown;
  impact?: unknown;
  cause?: unknown;
  fix?: unknown;
  lessons?: unknown;
  testIssueId?: unknown;
  testType?: unknown;
  updateLogId?: unknown;
  targetRole?: unknown;
  deviceType?: unknown;
  operatingSystem?: unknown;
  browser?: unknown;
  browserVersion?: unknown;
  assistiveTechnology?: unknown;
  assistiveTechnologyVersion?: unknown;
  wcagCriterion?: unknown;
  stepsToReproduce?: unknown;
  expectedResult?: unknown;
  actualResult?: unknown;
  resolutionNotes?: unknown;
};

type ConnectionCheck = {
  category: 'API' | 'Table' | 'RPC' | 'Edge Function';
  name: string;
  status: 'pass' | 'fail' | 'warning';
  detail: string;
  statusCode: number | null;
  durationMs: number;
};

function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

const edgeFunctionNames = [
  'system-owner-admin', 'learning-material-storage', 'support-bot', 'curriculum-ai',
  'past-paper-pipeline', 'login-alert', 'parent-invite', 'staff-invite',
];

async function checkConnections(supabaseUrl: string, serviceRoleKey: string): Promise<ConnectionCheck[]> {
  const checks: ConnectionCheck[] = [];
  const baseUrl = supabaseUrl.replace(/\/+$/, '');
  const headers = { apikey: serviceRoleKey, Authorization: `Bearer ${serviceRoleKey}` };
  const probe = async (category: ConnectionCheck['category'], name: string, url: string, method: 'GET' | 'OPTIONS') => {
    const started = Date.now();
    try {
      const response = await fetch(url.replace(supabaseUrl, baseUrl), { method, headers, signal: AbortSignal.timeout(5000) });
      const durationMs = Date.now() - started;
      const deployedOrReachable = response.ok;
      checks.push({
        category, name,
        status: deployedOrReachable ? 'pass' : 'fail',
        detail: deployedOrReachable
          ? (category === 'Edge Function'
            ? 'Gateway/preflight responded; no function action executed.'
            : category === 'Table' ? 'Table endpoint responded to a zero-row query.' : 'Health endpoint responded.')
          : 'Endpoint did not respond successfully.',
        statusCode: response.status,
        durationMs,
      });
      await response.body?.cancel().catch(() => undefined);
    } catch (error) {
      checks.push({
        category, name, status: 'fail',
        detail: error instanceof Error && error.name === 'TimeoutError' ? 'Timed out after 5 seconds.' : 'Connection failed.',
        statusCode: null, durationMs: Date.now() - started,
      });
    }
  };

  await probe('API', 'Supabase Auth API', `${baseUrl}/auth/v1/health`, 'GET');
  const apiStarted = Date.now();
  let openApi: Record<string, unknown> | null = null;
  try {
    const response = await fetch(`${baseUrl}/rest/v1/`, {
      headers: { ...headers, Accept: 'application/openapi+json' },
      signal: AbortSignal.timeout(10000),
    });
    const durationMs = Date.now() - apiStarted;
    if (response.ok) {
      const value: unknown = await response.json();
      if (isRecord(value) && isRecord(value.paths)) openApi = value;
      checks.push({
        category: 'API', name: 'Supabase REST / OpenAPI catalog',
        status: openApi ? 'pass' : 'warning',
        detail: openApi ? 'REST API responded and exposed its current schema catalog.' : 'REST API responded, but returned no readable schema catalog.',
        statusCode: response.status, durationMs,
      });
    } else {
      checks.push({
        category: 'API', name: 'Supabase REST / OpenAPI catalog', status: 'fail',
        detail: 'REST API did not return a successful response.', statusCode: response.status, durationMs,
      });
    }
  } catch (error) {
    checks.push({
      category: 'API', name: 'Supabase REST / OpenAPI catalog', status: 'fail',
      detail: error instanceof Error && error.name === 'TimeoutError' ? 'Timed out after 10 seconds.' : 'Connection failed.',
      statusCode: null, durationMs: Date.now() - apiStarted,
    });
  }

  if (openApi && isRecord(openApi.paths)) {
    const resources = Object.keys(openApi.paths).filter((path) => /^\/[a-zA-Z0-9_]+$/.test(path) && !path.startsWith('/rpc/'));
    const rpcs = Object.keys(openApi.paths).filter((path) => path.startsWith('/rpc/'));
    const runLimited = async (tasks: Array<() => Promise<void>>, concurrency: number) => {
      let next = 0;
      await Promise.all(Array.from({ length: Math.min(concurrency, tasks.length) }, async () => {
        while (next < tasks.length) {
          const index = next++;
          await tasks[index]();
        }
      }));
    };
    const tableTasks = resources.map((path) => {
      const name = path.slice(1);
      return () => probe('Table', name, `${baseUrl}/rest/v1/${encodeURIComponent(name)}?select=*&limit=0`, 'GET');
    });
    const rpcTasks = rpcs.map((path) => {
      const name = path.slice('/rpc/'.length);
      return async () => checks.push({
        category: 'RPC', name, status: 'pass',
        detail: 'Function is present in the live PostgREST schema catalog; it was not invoked.',
        statusCode: null, durationMs: 0,
      });
    });
    await runLimited([...tableTasks, ...rpcTasks], 20);
  } else {
    checks.push({
      category: 'Table', name: 'Public table catalog', status: 'warning',
      detail: 'Skipped because the REST schema catalog was unavailable.', statusCode: null, durationMs: 0,
    });
  }

  await Promise.all(edgeFunctionNames.map((name) =>
    probe('Edge Function', name, `${baseUrl}/functions/v1/${name}`, 'OPTIONS')));
  const categoryOrder: ConnectionCheck['category'][] = ['API', 'Table', 'RPC', 'Edge Function'];
  return checks.sort((left, right) =>
    categoryOrder.indexOf(left.category) - categoryOrder.indexOf(right.category)
    || left.name.localeCompare(right.name));
}

const schoolTypes = ['primary', 'secondary', 'k12', 'university', 'other'];
const subscriptionStatuses = ['free', 'trial', 'active', 'past_due', 'cancelled'];
const maintenanceModules = [
  'academics', 'admissions', 'assignments', 'attendance', 'calendar',
  'communication', 'finance', 'grades', 'learning', 'messaging',
  'library', 'staff', 'students', 'timetable',
];

const administratorReadActions = new Set([
  'check', 'connection-test', 'system-health', 'error-dashboard', 'performance-dashboard',
  'api-health-dashboard', 'usage-analytics', 'incident-list', 'accessibility-test-issues',
  'deployment-status', 'release-history', 'support-inbox', 'dashboard', 'maintenance-dashboard',
  'list-schools', 'get-platform-settings', 'list-change-requests', 'list-update-logs', 'global-search', 'complete-password-setup',
]);

const approvalActions = new Set([
  'save-incident', 'save-accessibility-test-issue', 'save-release-known-issues', 'update-support-ticket',
  'create-update-log', 'deactivate-update-log',
  'set-global-maintenance', 'schedule-maintenance', 'set-scoped-maintenance', 'cancel-maintenance',
  'save-platform-settings', 'register-school', 'update-school', 'assign-school-admin',
  'set-school-status', 'review-storage-request',
]);

const actionLabels: Record<string, string> = {
  'save-incident': 'Save system incident',
  'save-accessibility-test-issue': 'Update accessibility test issue',
  'save-release-known-issues': 'Update release notes',
  'create-update-log': 'Create a platform update',
  'deactivate-update-log': 'Deactivate a platform update',
  'update-support-ticket': 'Update support request',
  'set-global-maintenance': 'Change global maintenance settings',
  'schedule-maintenance': 'Schedule maintenance',
  'set-scoped-maintenance': 'Change scoped maintenance settings',
  'cancel-maintenance': 'Cancel scheduled maintenance',
  'save-platform-settings': 'Change platform settings',
  'register-school': 'Register a school',
  'update-school': 'Update school information',
  'assign-school-admin': 'Assign a school administrator',
  'set-school-status': 'Change school status',
  'review-storage-request': 'Review a managed storage request',
};

function respond(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function errorDetail(error: unknown) {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  if (isRecord(error)) {
    const message = typeof error.message === 'string' ? error.message : '';
    const details = typeof error.details === 'string' ? error.details : '';
    const hint = typeof error.hint === 'string' ? error.hint : '';
    const code = typeof error.code === 'string' ? error.code : '';
    if (message) return message;
    if (details) return details;
    if (hint) return hint;
    if (code) return `System owner database error (${code}).`;
    try {
      return JSON.stringify(error);
    } catch {
      return 'The system owner request could not be completed.';
    }
  }
  return 'The system owner request could not be completed.';
}

function isUuid(value: unknown): value is string {
  return typeof value === 'string'
    && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isShortText(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.length <= max;
}

function secretMatches(provided: string | null, expected: string) {
  if (!provided || !expected || provided.length !== expected.length) return false;
  let mismatch = 0;
  for (let index = 0; index < expected.length; index += 1) {
    mismatch |= provided.charCodeAt(index) ^ expected.charCodeAt(index);
  }
  return mismatch === 0;
}

type VercelDeployment = {
  id: string;
  name: string;
  url: string;
  inspectorUrl: string;
  state: string;
  createdAt: number;
  readyAt: number | null;
  commit: {
    message: string;
    sha: string;
    branch: string;
  };
};

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

async function sendAdministratorWelcomeEmail(email: string, actionLink: string) {
  const subject = 'You have been added as a Campus Connect administrator';
  const textBody = [
    'You have been added as an administrator for Campus Connect.',
    '',
    'Use this secure link to choose your password and sign in:',
    actionLink,
    '',
    'Administrators have read-only access. Changes must be submitted for system owner approval.',
  ].join('\n');
  const htmlBody = `<p>You have been added as an administrator for Campus Connect.</p><p><a href="${actionLink}">Choose your password and sign in</a></p><p>Administrators have read-only access. Changes must be submitted for system owner approval.</p>`;

  // Try Mailjet first (if configured)
  const mailjetApiKey = Deno.env.get('MAILJET_API_KEY');
  const mailjetSecretKey = Deno.env.get('MAILJET_SECRET_KEY');
  const mailjetFrom = Deno.env.get('MAILJET_FROM_EMAIL') || Deno.env.get('MAILJET_BEHAVIOUR_FROM_EMAIL');
  const mailjetFromName = Deno.env.get('MAILJET_FROM_NAME') ?? 'Campus Connect';
  const mailjetConfigured = Boolean(mailjetApiKey && mailjetSecretKey && mailjetFrom);

  if (mailjetConfigured) {
    const response = await fetch('https://api.mailjet.com/v3.1/send', {
      method: 'POST',
      headers: {
        'Authorization': `Basic ${btoa(`${mailjetApiKey}:${mailjetSecretKey}`)}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        Messages: [{
          From: { Email: mailjetFrom, Name: mailjetFromName },
          To: [{ Email: email }],
          Subject: subject,
          TextPart: textBody,
          HTMLPart: htmlBody,
        }],
      }),
    });
    const result: unknown = await response.json();
    const messages = isRecord(result) ? result.Messages : null;
    const firstMessage = Array.isArray(messages) ? messages[0] : null;
    const messageStatus = isRecord(firstMessage) && typeof firstMessage.Status === 'string'
      ? firstMessage.Status
      : null;
    if (!response.ok || messageStatus !== 'success') {
      console.error('Mailjet rejected an administrator welcome email.', {
        status: response.status,
        messageStatus,
      });
      throw new Error('Mailjet failed to send the administrator welcome email.');
    }
    return;
  }

  // Fallback to Resend
  const resendApiKey = Deno.env.get('RESEND_API_KEY');
  const resendFrom = Deno.env.get('RESEND_FROM_EMAIL');
  if (resendApiKey && resendFrom) {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: resendFrom,
        to: [email],
        subject,
        text: textBody,
        html: htmlBody,
      }),
    });
    if (!response.ok) {
      console.error('Resend rejected an administrator welcome email.', { status: response.status });
      throw new Error('Resend failed to send the administrator welcome email.');
    }
    return;
  }

  throw new Error('Administrator email is not configured. Set MAILJET_API_KEY, MAILJET_SECRET_KEY, and MAILJET_FROM_EMAIL (or MAILJET_BEHAVIOUR_FROM_EMAIL) for system-owner-admin. Alternatively set RESEND_API_KEY and RESEND_FROM_EMAIL.');
}

function safeVercelUrl(value: unknown, allowedHost: (hostname: string) => boolean) {
  if (!isNonEmptyString(value)) return null;
  try {
    const url = new URL(value.startsWith('http') ? value : `https://${value}`);
    return url.protocol === 'https:' && allowedHost(url.hostname) ? url.toString() : null;
  } catch {
    return null;
  }
}

async function getVercelProductionDeployments(cursor: string | null, includeNonReady = false, limit = 100) {
  const token = Deno.env.get('VERCEL_TOKEN');
  const projectId = Deno.env.get('VERCEL_PROJECT_ID');
  const teamId = Deno.env.get('VERCEL_TEAM_ID');
  if (!token || !projectId) {
    throw new Error('Vercel release history is not configured. Set VERCEL_TOKEN and VERCEL_PROJECT_ID as system-owner-admin Edge Function secrets. Set VERCEL_TEAM_ID for a team-owned project.');
  }

  const url = new URL('https://api.vercel.com/v7/deployments');
  url.searchParams.set('projectId', projectId);
  url.searchParams.set('target', 'production');
  if (!includeNonReady) url.searchParams.set('state', 'READY');
  url.searchParams.set('limit', String(limit));
  if (cursor) url.searchParams.set('until', cursor);
  if (teamId) url.searchParams.set('teamId', teamId);

  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    console.error('Vercel deployment history request failed.', {
      status: response.status,
      statusText: response.statusText,
    });
    if (response.status === 401 || response.status === 403) {
      throw new Error('Vercel rejected the configured token. Check its validity and deployment-read permissions.');
    }
    if (response.status === 404) {
      throw new Error('Vercel could not find the configured project. Check VERCEL_PROJECT_ID and VERCEL_TEAM_ID.');
    }
    throw new Error(`Vercel deployment history is unavailable (HTTP ${response.status}).`);
  }

  const payload: unknown = await response.json();
  if (!isRecord(payload) || !Array.isArray(payload.deployments)) {
    throw new Error('Vercel returned an invalid deployment history response.');
  }

  const deployments = payload.deployments.map((item): VercelDeployment => {
    if (!isRecord(item)
      || !isNonEmptyString(item.uid)
      || !isNonEmptyString(item.name)
      || !isNonEmptyString(item.url)
      || typeof item.createdAt !== 'number'
      || !Number.isFinite(item.createdAt)) {
      throw new Error('Vercel returned a deployment with an invalid release record.');
    }

    const deploymentUrl = safeVercelUrl(item.url, (hostname) => hostname.endsWith('.vercel.app'));
    const inspectorUrl = safeVercelUrl(item.inspectorUrl, (hostname) =>
      hostname === 'vercel.com' || hostname.endsWith('.vercel.com'));
    if (!deploymentUrl || !inspectorUrl) {
      throw new Error('Vercel returned a deployment with an invalid link.');
    }

    const meta = isRecord(item.meta) ? item.meta : {};
    return {
      id: item.uid,
      name: item.name,
      url: deploymentUrl,
      inspectorUrl,
      state: isNonEmptyString(item.readyState) ? item.readyState : 'UNKNOWN',
      createdAt: item.createdAt,
      readyAt: typeof item.ready === 'number' && Number.isFinite(item.ready) ? item.ready : null,
      commit: {
        message: isNonEmptyString(meta.githubCommitMessage) ? meta.githubCommitMessage.slice(0, 1000) : '',
        sha: isNonEmptyString(meta.githubCommitSha) ? meta.githubCommitSha.slice(0, 40) : '',
        branch: isNonEmptyString(meta.githubCommitRef) ? meta.githubCommitRef.slice(0, 120) : '',
      },
    };
  });
  const rawCursor = isRecord(payload.pagination) ? payload.pagination.next : null;
  const nextCursor = (typeof rawCursor === 'number' && Number.isSafeInteger(rawCursor) && rawCursor > 0)
    ? String(rawCursor)
    : (isNonEmptyString(rawCursor) && /^\d{1,20}$/.test(rawCursor) ? rawCursor : null);
  return { deployments, nextCursor };
}

async function collectSystemHealth(serviceClient: ReturnType<typeof createClient>) {
  const check = async (name: string, operation: () => Promise<unknown>) => {
    const startedAt = performance.now();
    try {
      await operation();
      return { name, status: 'operational', latencyMs: Math.round(performance.now() - startedAt), message: 'Connected' };
    } catch (error) {
      return {
        name,
        status: 'unavailable',
        latencyMs: Math.round(performance.now() - startedAt),
        message: error instanceof Error ? error.message : 'Health check failed.',
      };
    }
  };
  const [database, authentication, storage] = await Promise.all([
    check('database', async () => {
      const { error } = await serviceClient.from('platform_maintenance').select('id').eq('id', 1).single();
      if (error) throw error;
    }),
    check('authentication', async () => {
      const { error } = await serviceClient.auth.admin.listUsers({ page: 1, perPage: 1 });
      if (error) throw error;
    }),
    check('storage', async () => {
      const { error } = await serviceClient.storage.listBuckets();
      if (error) throw error;
    }),
  ]);
  return {
    observedAt: new Date().toISOString(),
    checks: [
      {
        name: 'application',
        status: 'operational',
        latencyMs: null,
        message: `System owner service responding · Deno ${Deno.version.deno}`,
      },
      database,
      authentication,
      storage,
    ],
  };
}

async function recordSystemHealth(serviceClient: ReturnType<typeof createClient>) {
  const health = await collectSystemHealth(serviceClient);
  const probeId = crypto.randomUUID();
  const { error: insertError } = await serviceClient.from('system_health_observations').insert(
    health.checks.map((check) => ({
      probe_id: probeId,
      component: check.name,
      status: check.status,
      latency_ms: check.latencyMs,
      message: check.message.slice(0, 1000),
      checked_at: health.observedAt,
    })),
  );
  if (insertError) throw insertError;

  const cutoff = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
  const { error: retentionError } = await serviceClient.from('system_health_observations')
    .delete().lt('checked_at', cutoff);
  if (retentionError) throw retentionError;

  const { data: uptimeHistory, error: historyError } = await serviceClient.rpc('platform_owner_uptime_history');
  if (historyError) throw historyError;
  return { ...health, uptimeHistory };
}

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 200, headers: corsHeaders });
  if (request.method !== 'POST') return respond(405, { error: 'Method not allowed.' });

  let requestAction = 'unknown';
  try {
    const payload = await request.json() as OwnerRequest;
    if (!isRecord(payload) || typeof payload.action !== 'string') {
      return respond(400, { error: 'Provide a system owner action.' });
    }
    requestAction = payload.action;
    const monitorRequest = payload.action === 'system-health-monitor';
    const accessToken = request.headers.get('Authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!accessToken && !monitorRequest) return respond(401, { error: 'Sign in to access the system owner panel.' });

    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    const ownerId = Deno.env.get('SYSTEM_OWNER_USER_ID');
    if (!supabaseUrl || !serviceRoleKey || (!monitorRequest && !anonKey)) {
      throw new Error('System owner function configuration is incomplete.');
    }
    if (monitorRequest) {
      const monitorSecret = Deno.env.get('SYSTEM_HEALTH_MONITOR_SECRET') ?? '';
      if (!secretMatches(request.headers.get('x-system-health-monitor-secret'), monitorSecret)) {
        return respond(401, { error: 'Invalid system health monitor credentials.' });
      }
      const monitorClient = createClient(supabaseUrl, serviceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const recordedHealth = await recordSystemHealth(monitorClient);
      return respond(200, {
        observedAt: recordedHealth.observedAt,
        checks: recordedHealth.checks,
        uptimeHistory: recordedHealth.uptimeHistory,
        historySaved: true,
      });
    }
    if (!ownerId || !isUuid(ownerId)) throw new Error('Set SYSTEM_OWNER_USER_ID to the platform owner Supabase Auth user ID.');

    const userClient = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user }, error: authError } = await userClient.auth.getUser(accessToken);
    if (authError || !user) return respond(401, { error: 'Your session is invalid. Sign in again.' });

    const serviceClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const isOwner = user.id === ownerId;
    let administrator: { revoked_at: string | null; password_setup_pending: boolean } | null = null;
    if (!isOwner) {
      const { data: administratorRecord, error: administratorError } = await serviceClient
        .from('system_owner_administrators')
        .select('revoked_at,password_setup_pending')
        .eq('profile_id', user.id)
        .maybeSingle();
      if (administratorError) throw administratorError;
      if (!administratorRecord || administratorRecord.revoked_at) return respond(200, { authorized: false });
      administrator = administratorRecord;
    }

    if (payload.action === 'check') {
      return respond(200, {
        authorized: true,
        administrator: !isOwner,
        passwordSetupPending: administrator?.password_setup_pending ?? false,
      });
    }

    if (payload.action === 'wrapped-2026') {
      if (!isOwner) return respond(403, { error: 'Only the system owner can view the platform Wrapped 2026.' });
      const { data: wrapped, error: wrappedError } = await serviceClient.rpc('get_campus_wrapped_2026', {
        target_school: null,
        owner_authorized_override: true,
      });
      if (wrappedError) throw wrappedError;
      return respond(200, { wrapped });
    }

    if (payload.action === 'complete-password-setup') {
      if (!administrator) return respond(200, { completed: true });
      const { error: setupError } = await serviceClient.from('system_owner_administrators')
        .update({ password_setup_pending: false })
        .eq('profile_id', user.id)
        .is('revoked_at', null);
      if (setupError) throw setupError;
      return respond(200, { completed: true });
    }

    if (!isOwner && administrator?.password_setup_pending) {
      return respond(403, { error: 'Choose a new password from the welcome email before using the administrator panel.' });
    }

    if (!isOwner) {
      if (payload.action === 'list-change-requests') {
        const query = serviceClient.from('system_owner_change_requests')
          .select('id,requested_by,requested_by_email,action,request_payload,status,reviewed_at,result_message,created_at')
          .order('created_at', { ascending: false })
          .limit(200);
        const { data: requests, error: requestsError } = await query.eq('requested_by', user.id);
        if (requestsError) throw requestsError;
        return respond(200, { requests: requests ?? [] });
      }

      if (!administratorReadActions.has(String(payload.action))) {
        if (!approvalActions.has(String(payload.action))) {
          return respond(403, { error: 'Administrators can only view platform data or request approval for listed changes.' });
        }
        const serializedPayload = JSON.stringify(payload);
        if (serializedPayload.length > 24000) return respond(413, { error: 'This change request is too large to submit.' });
        const { data: request, error: requestError } = await serviceClient.from('system_owner_change_requests')
          .insert({
            requested_by: user.id,
            requested_by_email: user.email ?? '',
            action: String(payload.action),
            request_payload: payload,
          })
          .select('id,action,status,created_at')
          .single();
        if (requestError) throw requestError;
        return respond(200, {
          approvalRequired: true,
          message: `${actionLabels[request.action] ?? 'Change'} submitted for system owner approval.`,
          request,
        });
      }
    }

    if (payload.action === 'list-administrators') {
      if (!isOwner) return respond(403, { error: 'Only the system owner can manage administrators.' });
      const { data: administrators, error: administratorsError } = await serviceClient
        .from('system_owner_administrators')
        .select('profile_id,email,created_at,revoked_at,password_setup_pending')
        .order('created_at', { ascending: false });
      if (administratorsError) throw administratorsError;
      return respond(200, { administrators: administrators ?? [] });
    }

    if (payload.action === 'create-administrator') {
      if (!isOwner) return respond(403, { error: 'Only the system owner can add administrators.' });
      const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
      const password = typeof payload.password === 'string' ? payload.password : '';
      if (email.length > 320 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return respond(400, { error: 'Enter a valid administrator email address.' });
      }
      if (password.length < 12 || password.length > 72) {
        return respond(400, { error: 'Set a temporary password between 12 and 72 characters.' });
      }
      const appUrl = Deno.env.get('SYSTEM_OWNER_APP_URL');
      if (!appUrl) throw new Error('Set SYSTEM_OWNER_APP_URL to the deployed app origin before adding administrators.');
      const parsedAppUrl = new URL(appUrl);
      if (parsedAppUrl.protocol !== 'https:' && parsedAppUrl.hostname !== 'localhost') {
        throw new Error('SYSTEM_OWNER_APP_URL must use HTTPS.');
      }

      const { data: createdUser, error: createUserError } = await serviceClient.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { full_name: email.split('@')[0] },
      });
      if (createUserError) return respond(400, { error: createUserError.message });
      if (!createdUser.user) throw new Error('Supabase did not return the new administrator account.');

      const { error: createAdministratorError } = await serviceClient.from('system_owner_administrators').insert({
        profile_id: createdUser.user.id,
        email,
        created_by: user.id,
      });
      if (createAdministratorError) {
        const { error: cleanupError } = await serviceClient.auth.admin.deleteUser(createdUser.user.id);
        if (cleanupError) console.error('Could not remove an incomplete system administrator account.', cleanupError.message);
        throw createAdministratorError;
      }

      try {
        const { data: recoveryLink, error: linkError } = await serviceClient.auth.admin.generateLink({
          type: 'recovery',
          email,
          options: { redirectTo: `${parsedAppUrl.origin}/login` },
        });
        if (linkError) throw linkError;
        if (!recoveryLink.properties?.action_link) throw new Error('Supabase did not return a password setup link.');
        await sendAdministratorWelcomeEmail(email, recoveryLink.properties.action_link);
      } catch (emailError) {
        const { error: administratorCleanupError } = await serviceClient.from('system_owner_administrators')
          .delete().eq('profile_id', createdUser.user.id);
        const { error: userCleanupError } = await serviceClient.auth.admin.deleteUser(createdUser.user.id);
        if (administratorCleanupError || userCleanupError) {
          console.error('Could not fully remove an administrator account after email delivery failed.', {
            administratorCleanupError: administratorCleanupError?.message,
            userCleanupError: userCleanupError?.message,
          });
        }
        throw emailError;
      }
      return respond(200, { administrator: { profile_id: createdUser.user.id, email } });
    }

    if (payload.action === 'set-administrator-status') {
      if (!isOwner) return respond(403, { error: 'Only the system owner can manage administrators.' });
      if (!isUuid(payload.administratorId) || typeof payload.enabled !== 'boolean') {
        return respond(400, { error: 'Choose a valid administrator and status.' });
      }
      if (payload.administratorId === ownerId) return respond(400, { error: 'The system owner account cannot be managed as an administrator.' });
      const { data: administratorRecord, error: updateError } = await serviceClient.from('system_owner_administrators')
        .update({ revoked_at: payload.enabled ? null : new Date().toISOString() })
        .eq('profile_id', payload.administratorId)
        .select('profile_id,email,created_at,revoked_at,password_setup_pending')
        .maybeSingle();
      if (updateError) throw updateError;
      if (!administratorRecord) return respond(404, { error: 'Administrator account not found.' });
      return respond(200, { administrator: administratorRecord });
    }

    if (payload.action === 'list-change-requests') {
      if (!isOwner) return respond(403, { error: 'Only the system owner can review administrator change requests.' });
      const { data: requests, error: requestsError } = await serviceClient.from('system_owner_change_requests')
        .select('id,requested_by,requested_by_email,action,request_payload,status,reviewed_at,result_message,created_at')
        .order('created_at', { ascending: false })
        .limit(200);
      if (requestsError) throw requestsError;
      return respond(200, { requests: requests ?? [] });
    }

    if (payload.action === 'review-change-request') {
      if (!isOwner) return respond(403, { error: 'Only the system owner can review administrator change requests.' });
      if (!isUuid(payload.requestId) || (payload.decision !== 'approved' && payload.decision !== 'denied')) {
        return respond(400, { error: 'Choose a valid change request and decision.' });
      }
      if (payload.decision === 'denied') {
        const { data: request, error: denyError } = await serviceClient.from('system_owner_change_requests')
          .update({ status: 'denied', reviewed_by: user.id, reviewed_at: new Date().toISOString() })
          .eq('id', payload.requestId)
          .eq('status', 'pending')
          .select('id,status')
          .maybeSingle();
        if (denyError) throw denyError;
        if (!request) return respond(409, { error: 'This request is no longer pending.' });
        return respond(200, { request });
      }

      const { data: request, error: approveError } = await serviceClient.from('system_owner_change_requests')
        .update({ status: 'processing', reviewed_by: user.id, reviewed_at: new Date().toISOString() })
        .eq('id', payload.requestId)
        .eq('status', 'pending')
        .select('id,action,request_payload')
        .maybeSingle();
      if (approveError) throw approveError;
      if (!request || !isRecord(request.request_payload) || request.request_payload.action !== request.action
        || !approvalActions.has(request.action)) {
        return respond(409, { error: 'This request is no longer pending or contains an unsupported change.' });
      }

      let replayResponse: Response;
      try {
        replayResponse = await fetch(`${supabaseUrl.replace(/\/+$/, '')}/functions/v1/system-owner-admin`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            apikey: anonKey,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(request.request_payload),
        });
      } catch (executionError) {
        const message = 'The change execution result could not be verified. Do not retry automatically; review the platform state.';
        const { error: resultError } = await serviceClient.from('system_owner_change_requests')
          .update({ status: 'execution_unknown', result_message: message })
          .eq('id', request.id);
        if (resultError) console.error('Could not record an uncertain administrator change execution.', resultError.message);
        console.error('System owner change execution could not be verified.', executionError);
        return respond(502, { error: message });
      }

      const responseBody: unknown = await replayResponse.json().catch(() => null);
      const applied = replayResponse.ok;
      const resultMessage = applied
        ? 'Approved change applied.'
        : (isRecord(responseBody) && typeof responseBody.error === 'string'
          ? responseBody.error.slice(0, 1000)
          : 'The approved change could not be applied.');
      const { error: resultError } = await serviceClient.from('system_owner_change_requests')
        .update({ status: applied ? 'applied' : 'failed', result_message: resultMessage })
        .eq('id', request.id);
      if (resultError) throw resultError;
      return respond(200, {
        request: { id: request.id, status: applied ? 'applied' : 'failed', result_message: resultMessage },
      });
    }

    if (payload.action === 'connection-test') {
      return respond(200, {
        observedAt: new Date().toISOString(),
        checks: await checkConnections(supabaseUrl, serviceRoleKey),
      });
    }

    if (payload.action === 'global-search') {
      if (typeof payload.searchTerm !== 'string') {
        return respond(400, { error: 'Enter at least two characters to search.' });
      }
      const searchTerm = payload.searchTerm.trim().replace(/[%_\\]/g, ' ').replace(/\s+/g, ' ').slice(0, 80);
      if (searchTerm.length < 2) {
        return respond(400, { error: 'Enter at least two characters to search.' });
      }
      const pattern = `%${searchTerm}%`;
      const [schoolsResult, supportResult, incidentsResult] = await Promise.all([
        serviceClient.from('schools')
          .select('id,name,platform_status,created_at')
          .ilike('name', pattern)
          .order('name')
          .limit(8),
        serviceClient.from('support_tickets')
          .select('id,title,school_name,category,status,created_at')
          .ilike('title', pattern)
          .order('created_at', { ascending: false })
          .limit(8),
        serviceClient.from('platform_incidents')
          .select('id,title,severity,status,started_at,affected_services')
          .ilike('title', pattern)
          .order('started_at', { ascending: false })
          .limit(8),
      ]);
      if (schoolsResult.error) throw schoolsResult.error;
      if (supportResult.error) throw supportResult.error;
      if (incidentsResult.error) throw incidentsResult.error;

      return respond(200, {
        results: [
          ...(schoolsResult.data ?? []).map((school) => ({
            id: school.id,
            type: 'school',
            title: school.name,
            detail: 'School',
            status: school.platform_status,
            date: school.created_at,
            href: '/system-owner/schools',
          })),
          ...(supportResult.data ?? []).map((ticket) => ({
            id: ticket.id,
            type: 'support',
            title: ticket.title,
            detail: `${ticket.school_name} · ${ticket.category.replaceAll('_', ' ')}`,
            status: ticket.status,
            date: ticket.created_at,
            href: '/system-owner/support',
          })),
          ...(incidentsResult.data ?? []).map((incident) => ({
            id: incident.id,
            type: 'incident',
            title: incident.title,
            detail: incident.affected_services || 'Platform incident',
            status: incident.status,
            date: incident.started_at,
            href: '/system-owner/errors/incidents',
          })),
        ].sort((left, right) => Date.parse(right.date) - Date.parse(left.date)),
        limitPerType: 8,
      });
    }

    if (payload.action === 'system-health') {
      const recordedHealth = await recordSystemHealth(serviceClient);
      return respond(200, {
        ...recordedHealth,
        historySaved: true,
      });
    }

    if (payload.action === 'error-dashboard') {
      const windowDays = payload.windowDays;
      if (windowDays !== 7 && windowDays !== 30 && windowDays !== 90) {
        return respond(400, { error: 'Choose a 7, 30, or 90 day error dashboard window.' });
      }
      const { data: errorDashboard, error: dashboardError } = await serviceClient.rpc(
        'platform_owner_error_dashboard',
        { window_days: windowDays },
      );
      if (dashboardError) throw dashboardError;
      return respond(200, { errorDashboard });
    }

    if (payload.action === 'performance-dashboard') {
      const windowDays = payload.windowDays;
      if (windowDays !== 7 && windowDays !== 30 && windowDays !== 90) {
        return respond(400, { error: 'Choose a 7, 30, or 90 day performance dashboard window.' });
      }
      const retentionCutoff = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
      const { error: retentionError } = await serviceClient
        .from('platform_runtime_performance_events')
        .delete()
        .lt('created_at', retentionCutoff);
      if (retentionError) throw retentionError;
      const { data: performanceDashboard, error: dashboardError } = await serviceClient.rpc(
        'platform_owner_performance_dashboard',
        { window_days: windowDays },
      );
      if (dashboardError) throw dashboardError;
      const { data: vitalRows, error: vitalError } = await serviceClient
        .from('platform_performance_metrics')
        .select('metric_name,metric_value')
        .gte('created_at', new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000).toISOString())
        .order('created_at', { ascending: false })
        .limit(5000);
      if (vitalError) throw vitalError;
      const coreWebVitals = ['lcp', 'inp', 'cls'].map((name) => {
        const values = (vitalRows ?? [])
          .filter((row) => row.metric_name === name)
          .map((row) => Number(row.metric_value))
          .filter((value) => Number.isFinite(value) && value >= 0)
          .sort((left, right) => left - right);
        return {
          name,
          sampleCount: values.length,
          p75: values.length ? values[Math.ceil(values.length * 0.75) - 1] : null,
        };
      });
      return respond(200, { performanceDashboard: { ...performanceDashboard, coreWebVitals } });
    }

    if (payload.action === 'api-health-dashboard') {
      const windowDays = payload.windowDays;
      if (windowDays !== 7 && windowDays !== 30 && windowDays !== 90) {
        return respond(400, { error: 'Choose a 7, 30, or 90 day API health dashboard window.' });
      }
      const { data: apiHealthDashboard, error: dashboardError } = await serviceClient.rpc(
        'platform_owner_api_health_dashboard',
        { window_days: windowDays },
      );
      if (dashboardError) throw dashboardError;
      return respond(200, { apiHealthDashboard });
    }

    if (payload.action === 'usage-analytics') {
      const fromDate = payload.fromDate;
      const throughDate = payload.throughDate;
      const schoolId = payload.schoolId ?? null;
      if (!isIsoDate(fromDate) || !isIsoDate(throughDate)
        || fromDate > throughDate
        || throughDate > new Date().toISOString().slice(0, 10)
        || (Date.parse(`${throughDate}T00:00:00.000Z`) - Date.parse(`${fromDate}T00:00:00.000Z`)) / 86400000 > 89
        || (schoolId !== null && (typeof schoolId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(schoolId)))) {
        return respond(400, { error: 'Choose valid dates within the last 90 days and, optionally, a valid school.' });
      }
      const { data: usageAnalytics, error: analyticsError } = await serviceClient.rpc(
        'platform_owner_usage_analytics',
        { from_date: fromDate, through_date: throughDate, selected_school: schoolId },
      );
      if (analyticsError) throw analyticsError;
      return respond(200, { usageAnalytics });
    }

    if (payload.action === 'incident-list') {
      const { data: incidents, error: incidentsError } = await serviceClient
        .from('platform_incidents')
        .select('id,title,severity,status,started_at,resolved_at,affected_services,impact,cause,fix,lessons,created_at,updated_at')
        .order('started_at', { ascending: false })
        .limit(500);
      if (incidentsError) throw incidentsError;
      return respond(200, { incidents: incidents ?? [] });
    }

    if (payload.action === 'save-incident') {
      const incidentId = payload.incidentId;
      const title = payload.title;
      const severity = payload.severity;
      const incidentStatus = payload.incidentStatus;
      const startedAt = payload.startedAt;
      const resolvedAt = payload.resolvedAt;
      const affectedServices = payload.affectedServices;
      const impact = payload.impact;
      const cause = payload.cause;
      const fix = payload.fix;
      const lessons = payload.lessons;
      const validSeverities = ['critical', 'high', 'medium', 'low'];
      const validStatuses = ['investigating', 'identified', 'monitoring', 'resolved'];
      const validDate = (value: unknown): value is string =>
        typeof value === 'string' && Number.isFinite(Date.parse(value));
      if ((incidentId !== undefined && !isUuid(incidentId))
        || typeof title !== 'string' || title.trim().length < 3 || title.trim().length > 160
        || typeof severity !== 'string' || !validSeverities.includes(severity)
        || typeof incidentStatus !== 'string' || !validStatuses.includes(incidentStatus)
        || !validDate(startedAt)
        || (resolvedAt !== null && resolvedAt !== undefined && !validDate(resolvedAt))
        || !isShortText(affectedServices, 500)
        || !isShortText(impact, 2000)
        || !isShortText(cause, 3000)
        || !isShortText(fix, 3000)
        || !isShortText(lessons, 3000)) {
        return respond(400, { error: 'Provide a valid incident with supported severity, status, dates, and field lengths.' });
      }
      const resolvedAtValue = typeof resolvedAt === 'string' ? resolvedAt : null;
      if (resolvedAtValue && Date.parse(resolvedAtValue) < Date.parse(startedAt)) {
        return respond(400, { error: 'The recovery time cannot be earlier than the incident start time.' });
      }
      if (incidentStatus === 'resolved' && !resolvedAtValue) {
        return respond(400, { error: 'Provide a recovery time for a resolved incident.' });
      }

      const incidentValues = {
        title: title.trim(),
        severity,
        status: incidentStatus,
        started_at: new Date(startedAt).toISOString(),
        resolved_at: resolvedAtValue ? new Date(resolvedAtValue).toISOString() : null,
        affected_services: affectedServices.trim(),
        impact: impact.trim(),
        cause: cause.trim(),
        fix: fix.trim(),
        lessons: lessons.trim(),
        updated_at: new Date().toISOString(),
        updated_by: user.id,
      };
      const query = incidentId
        ? serviceClient.from('platform_incidents').update(incidentValues).eq('id', incidentId)
        : serviceClient.from('platform_incidents').insert({ ...incidentValues, created_by: user.id });
      const { data: incident, error: saveError } = await query
        .select('id,title,severity,status,started_at,resolved_at,affected_services,impact,cause,fix,lessons,created_at,updated_at')
        .maybeSingle();
      if (saveError) throw saveError;
      if (!incident) return respond(404, { error: 'The incident was not found.' });
      return respond(200, { incident });
    }

    if (payload.action === 'accessibility-test-issues') {
      const { data: issues, error: issuesError } = await serviceClient
        .from('platform_accessibility_test_issues')
        .select('id,test_type,title,severity,status,device_type,operating_system,browser,browser_version,assistive_technology,assistive_technology_version,wcag_criterion,steps_to_reproduce,expected_result,actual_result,resolution_notes,created_by,updated_by,created_at,updated_at')
        .order('updated_at', { ascending: false })
        .limit(500);
      if (issuesError) throw issuesError;
      return respond(200, { issues: issues ?? [] });
    }

    if (payload.action === 'save-accessibility-test-issue') {
      const issueId = payload.testIssueId;
      const values = {
        test_type: payload.testType,
        title: payload.title,
        severity: payload.severity,
        status: payload.status,
        device_type: payload.deviceType,
        operating_system: payload.operatingSystem,
        browser: payload.browser,
        browser_version: payload.browserVersion,
        assistive_technology: payload.assistiveTechnology,
        assistive_technology_version: payload.assistiveTechnologyVersion,
        wcag_criterion: payload.wcagCriterion,
        steps_to_reproduce: payload.stepsToReproduce,
        expected_result: payload.expectedResult,
        actual_result: payload.actualResult,
        resolution_notes: payload.resolutionNotes,
      };
      const validText = (value: unknown, min: number, max: number) =>
        typeof value === 'string' && value.trim().length >= min && value.length <= max;
      if ((issueId !== undefined && !isUuid(issueId))
        || !['accessibility', 'browser'].includes(String(values.test_type))
        || !validText(values.title, 3, 180)
        || !['critical', 'high', 'medium', 'low'].includes(String(values.severity))
        || !['open', 'in_progress', 'resolved', 'wont_fix'].includes(String(values.status))
        || !['desktop', 'mobile', 'tablet', 'other'].includes(String(values.device_type))
        || !validText(values.operating_system, 1, 120)
        || !isShortText(values.browser, 120)
        || !isShortText(values.browser_version, 80)
        || !isShortText(values.assistive_technology, 160)
        || !isShortText(values.assistive_technology_version, 80)
        || !isShortText(values.wcag_criterion, 80)
        || !validText(values.steps_to_reproduce, 3, 4000)
        || !isShortText(values.expected_result, 2000)
        || !validText(values.actual_result, 3, 2000)
        || !isShortText(values.resolution_notes, 2000)
        || (!String(values.browser).trim() && !String(values.assistive_technology).trim())
        || (values.status === 'resolved' && !validText(values.resolution_notes, 3, 2000))) {
        return respond(400, { error: 'Provide a valid test issue, environment, reproduction details, and resolution notes when resolving.' });
      }

      const query = issueId
        ? serviceClient.from('platform_accessibility_test_issues').update({ ...values, updated_by: user.id }).eq('id', issueId)
        : serviceClient.from('platform_accessibility_test_issues').insert({ ...values, created_by: user.id, updated_by: user.id });
      const { data: issue, error: saveError } = await query
        .select('id,test_type,title,severity,status,device_type,operating_system,browser,browser_version,assistive_technology,assistive_technology_version,wcag_criterion,steps_to_reproduce,expected_result,actual_result,resolution_notes,created_by,updated_by,created_at,updated_at')
        .single();
      if (saveError) throw saveError;
      return respond(200, { issue });
    }

    if (payload.action === 'deployment-status') {
      const { deployments } = await getVercelProductionDeployments(null, true, 1);
      return respond(200, { deploymentStatus: deployments[0] ?? null });
    }

    if (payload.action === 'list-releases') {
      const { data: releases, error: releasesError } = await serviceClient
        .from('platform_releases')
        .select('id,version,title,summary,category_slug,status,scheduled_at,published_at,critical,notes,target_roles,target_school_ids,created_by,published_by,created_at,updated_at')
        .order('created_at', { ascending: false });
      if (releasesError) throw releasesError;
      return respond(200, { releases: releases ?? [] });
    }

    if (payload.action === 'create-release') {
      const version = typeof payload.version === 'string' ? payload.version.trim() : '';
      const title = typeof payload.title === 'string' ? payload.title.trim() : '';
      const summary = typeof payload.summary === 'string' ? payload.summary.trim() : '';
      const categorySlug = payload.categorySlug;
      const scheduledAt = payload.scheduledAt;
      const targetRoles = payload.targetRoles;
      const targetSchoolIds = payload.targetSchoolIds;
      const roles = ['system_admin', 'school_admin', 'academic_coordinator', 'teacher', 'student', 'parent',
        'finance_manager', 'accountant', 'bursar', 'cashier', 'accounts_payable_officer', 'auditor', 'librarian',
        'website_editor', 'website_publisher', 'admissions_officer', 'hr_staff_administrator', 'transport_manager',
        'facilities_manager', 'it_support_technician', 'safeguarding_officer', 'procurement_officer',
        'compliance_audit_officer', 'nurse', 'doctor', 'secretary'];
      if (!/^CC-[0-9]+\.[0-9]+\.[0-9]+$/.test(version) || title.length < 1 || title.length > 160
        || summary.length < 1 || summary.length > 2000
        || !['major', 'minor', 'patch', 'hotfix', 'security'].includes(categorySlug)
        || !Array.isArray(targetRoles) || !targetRoles.every((role) => typeof role === 'string' && roles.includes(role))
        || !Array.isArray(targetSchoolIds) || !targetSchoolIds.every(isUuid)
        || (scheduledAt !== null && (typeof scheduledAt !== 'string' || Number.isNaN(Date.parse(scheduledAt))))
        || (payload.notes !== undefined && (typeof payload.notes !== 'object' || payload.notes === null || Array.isArray(payload.notes)))) {
        return respond(400, { error: 'Provide a valid CC-MAJOR.MINOR.PATCH version, title, summary, category, audience and optional schedule.' });
      }
      const status = scheduledAt ? 'scheduled' : 'draft';
      const { data: release, error: insertError } = await serviceClient
        .from('platform_releases')
        .insert({
          version, title, summary, category_slug: categorySlug, status,
          scheduled_at: scheduledAt || null, critical: payload.critical === true,
          notes: payload.notes ?? {}, target_roles: targetRoles, target_school_ids: targetSchoolIds,
          created_by: user.id,
        })
        .select('id,version,title,summary,category_slug,status,scheduled_at,published_at,critical,notes,target_roles,target_school_ids,created_by,published_by,created_at,updated_at')
        .single();
      if (insertError) throw insertError;
      return respond(200, { release });
    }

    if (payload.action === 'publish-release') {
      if (!isUuid(payload.releaseId)) return respond(400, { error: 'Choose a valid release.' });
      const { data: release, error: updateError } = await serviceClient
        .from('platform_releases')
        .update({ status: 'published', published_at: new Date().toISOString(), published_by: user.id, updated_at: new Date().toISOString() })
        .eq('id', payload.releaseId)
        .in('status', ['draft', 'scheduled'])
        .select('id,version,title,summary,category_slug,status,scheduled_at,published_at,critical,notes,target_roles,target_school_ids,created_by,published_by,created_at,updated_at')
        .maybeSingle();
      if (updateError) throw updateError;
      if (!release) return respond(404, { error: 'The draft or scheduled release was not found.' });
      return respond(200, { release });
    }

    if (payload.action === 'create-release-notification') {
      const title = typeof payload.title === 'string' ? payload.title.trim() : '';
      const body = typeof payload.body === 'string' ? payload.body.trim() : '';
      if (title.length < 1 || title.length > 160 || body.length < 1 || body.length > 2000
        || (payload.releaseId !== null && !isUuid(payload.releaseId))
        || (payload.targetRole !== null && typeof payload.targetRole !== 'string')
        || (payload.targetSchoolId !== null && !isUuid(payload.targetSchoolId))) {
        return respond(400, { error: 'Provide valid notification text and audience.' });
      }
      const { data: notification, error: insertError } = await serviceClient
        .from('release_notifications')
        .insert({
          release_id: payload.releaseId || null, notification_type: payload.notificationType ?? 'release_available',
          title, body, target_role: payload.targetRole || null,
          target_school_id: payload.targetSchoolId || null,
          target_all_schools: payload.targetSchoolId ? false : true,
          status: 'published', published_at: new Date().toISOString(), created_by: user.id,
        })
        .select('id,release_id,notification_type,title,body,target_role,target_school_id,target_all_schools,status,published_at,created_at')
        .single();
      if (insertError) throw insertError;
      return respond(200, { notification });
    }

    if (payload.action === 'list-update-logs') {
      const { data: logs, error: logsError } = await serviceClient
        .from('system_update_logs')
        .select('id,title,message,target_role,created_by,created_at,is_active')
        .order('created_at', { ascending: false });
      if (logsError) throw logsError;
      return respond(200, { logs: logs ?? [] });
    }

    if (payload.action === 'create-update-log') {
      const title = typeof payload.title === 'string' ? payload.title.trim() : '';
      const message = typeof payload.message === 'string' ? payload.message.trim() : '';
      const targetRole = payload.targetRole;
      const roles = [
        'system_admin', 'school_admin', 'academic_coordinator', 'teacher', 'student', 'parent',
        'finance_manager', 'accountant', 'bursar', 'cashier', 'accounts_payable_officer', 'auditor',
        'librarian', 'website_editor', 'website_publisher', 'admissions_officer', 'hr_staff_administrator',
        'transport_manager', 'facilities_manager', 'it_support_technician', 'safeguarding_officer',
        'procurement_officer', 'compliance_audit_officer', 'nurse', 'doctor', 'secretary',
      ];
      if (title.length < 1 || title.length > 120 || message.length < 1 || message.length > 2000
        || typeof targetRole !== 'string' || !roles.includes(targetRole)) {
        return respond(400, { error: 'Provide a title up to 120 characters, a message up to 2,000 characters, and a valid target role.' });
      }
      const { data: log, error: insertError } = await serviceClient
        .from('system_update_logs')
        .insert({ title, message, target_role: targetRole, created_by: user.id, is_active: true })
        .select('id,title,message,target_role,created_by,created_at,is_active')
        .single();
      if (insertError) throw insertError;
      return respond(200, { log });
    }

    if (payload.action === 'deactivate-update-log') {
      if (!isUuid(payload.updateLogId)) {
        return respond(400, { error: 'Choose a valid platform update to deactivate.' });
      }
      const { data: log, error: updateError } = await serviceClient
        .from('system_update_logs')
        .update({ is_active: false })
        .eq('id', payload.updateLogId)
        .select('id,is_active')
        .maybeSingle();
      if (updateError) throw updateError;
      if (!log) return respond(404, { error: 'The platform update was not found.' });
      return respond(200, { log });
    }

    if (payload.action === 'release-history') {
      const cursor = payload.cursor === undefined || payload.cursor === null ? null : payload.cursor;
      if (cursor !== null && (typeof cursor !== 'string' || !/^\d{1,20}$/.test(cursor))) {
        return respond(400, { error: 'Provide a valid Vercel release history cursor.' });
      }
      const { deployments, nextCursor } = await getVercelProductionDeployments(cursor);
      const deploymentIds = deployments.map((deployment) => deployment.id);
      let notesByDeployment = new Map<string, { knownIssues: string; updatedAt: string }>();
      if (deploymentIds.length) {
        const { data: notes, error: notesError } = await serviceClient
          .from('platform_release_known_issues')
          .select('vercel_deployment_id,known_issues,updated_at')
          .in('vercel_deployment_id', deploymentIds);
        if (notesError) throw notesError;
        notesByDeployment = new Map((notes ?? []).map((note) => [
          note.vercel_deployment_id,
          { knownIssues: note.known_issues, updatedAt: note.updated_at },
        ]));
      }
      return respond(200, {
        deployments: deployments.map((deployment) => ({
          ...deployment,
          knownIssues: notesByDeployment.get(deployment.id)?.knownIssues ?? '',
          knownIssuesUpdatedAt: notesByDeployment.get(deployment.id)?.updatedAt ?? null,
        })),
        nextCursor,
      });
    }

    if (payload.action === 'save-release-known-issues') {
      const deploymentId = payload.vercelDeploymentId;
      const knownIssues = payload.knownIssues;
      if (typeof deploymentId !== 'string'
        || !/^[A-Za-z0-9_-]{5,128}$/.test(deploymentId)
        || typeof knownIssues !== 'string'
        || knownIssues.length > 3000) {
        return respond(400, { error: 'Provide a valid deployment and known-issues note under 3,000 characters.' });
      }

      const trimmedIssues = knownIssues.trim();
      if (!trimmedIssues) {
        const { error: deleteError } = await serviceClient
          .from('platform_release_known_issues')
          .delete()
          .eq('vercel_deployment_id', deploymentId);
        if (deleteError) throw deleteError;
        return respond(200, { vercelDeploymentId: deploymentId, knownIssues: '', updatedAt: null });
      }

      const { data: savedNote, error: saveError } = await serviceClient
        .from('platform_release_known_issues')
        .upsert({
          vercel_deployment_id: deploymentId,
          known_issues: trimmedIssues,
          updated_by: user.id,
          updated_at: new Date().toISOString(),
        })
        .select('vercel_deployment_id,known_issues,updated_at')
        .single();
      if (saveError) throw saveError;
      return respond(200, {
        vercelDeploymentId: savedNote.vercel_deployment_id,
        knownIssues: savedNote.known_issues,
        updatedAt: savedNote.updated_at,
      });
    }

    if (payload.action === 'support-inbox') {
      const tickets: Array<Record<string, unknown>> = [];
      const pageSize = 500;
      for (let offset = 0; ; offset += pageSize) {
        const { data, error } = await serviceClient
          .from('support_tickets')
          .select('id,school_id,school_name,requester_name,requester_email,requester_role,category,title,description,status,owner_response,created_at,updated_at')
          .in('status', ['new', 'in_progress', 'waiting_on_requester'])
          .order('created_at', { ascending: true })
          .range(offset, offset + pageSize - 1);
        if (error) throw error;
        tickets.push(...(data ?? []));
        if ((data ?? []).length < pageSize) break;
      }
      return respond(200, { tickets });
    }

    if (payload.action === 'update-support-ticket') {
      const ticketStatuses = ['new', 'in_progress', 'waiting_on_requester', 'resolved', 'closed'];
      if (!isUuid(payload.ticketId)
        || typeof payload.ticketStatus !== 'string'
        || !ticketStatuses.includes(payload.ticketStatus)
        || !isShortText(payload.ownerResponse, 4000)) {
        return respond(400, { error: 'Provide a valid support request, status, and response.' });
      }
      const { data: ticket, error } = await serviceClient
        .from('support_tickets')
        .update({
          status: payload.ticketStatus,
          owner_response: payload.ownerResponse.trim(),
        })
        .eq('id', payload.ticketId)
        .select('id,status,owner_response,updated_at')
        .maybeSingle();
      if (error) throw error;
      if (!ticket) return respond(404, { error: 'The support request was not found.' });
      return respond(200, { ticket });
    }

    if (payload.action === 'dashboard') {
      const securityAlertCutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
      const [
        dashboardResult,
        setupHealthResult,
        performanceResult,
        supportCasesResult,
        securityAlertsResult,
        openIncidentsResult,
      ] = await Promise.all([
        serviceClient.rpc('platform_owner_dashboard'),
        serviceClient.rpc('platform_owner_setup_health_overview'),
        serviceClient.from('platform_performance_metrics')
          .select('metric_name, metric_value')
          .gte('created_at', new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString())
          .order('created_at', { ascending: false })
          .limit(5000),
        serviceClient.from('support_tickets')
          .select('id', { count: 'exact', head: true })
          .in('status', ['new', 'in_progress', 'waiting_on_requester']),
        serviceClient.from('auth_login_failure_windows')
          .select('alert_sent_at', { count: 'exact' })
          .not('alert_sent_at', 'is', null)
          .gte('alert_sent_at', securityAlertCutoff)
          .order('alert_sent_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
        serviceClient.from('platform_incidents')
          .select('id,title,severity,status,started_at,affected_services', { count: 'exact' })
          .in('status', ['investigating', 'identified', 'monitoring'])
          .order('started_at', { ascending: false })
          .limit(5),
      ]);
      if (dashboardResult.error) throw dashboardResult.error;
      if (setupHealthResult.error) throw setupHealthResult.error;
      if (performanceResult.error) throw performanceResult.error;
      if (supportCasesResult.error) throw supportCasesResult.error;
      if (securityAlertsResult.error) throw securityAlertsResult.error;
      if (openIncidentsResult.error) throw openIncidentsResult.error;
      const performanceRows = performanceResult.data ?? [];
      const performanceValues = new Map<string, number[]>();
      for (const row of performanceRows) {
        const value = Number(row.metric_value);
        if (!Number.isFinite(value) || value < 0) continue;
        const values = performanceValues.get(row.metric_name) ?? [];
        values.push(value);
        performanceValues.set(row.metric_name, values);
      }
      const performanceMetrics = ['lcp', 'inp', 'cls'].map((metricName) => {
        const values = performanceValues.get(metricName) ?? [];
        values.sort((left, right) => left - right);
        return {
          name: metricName,
          count: values.length,
          p75: values.length ? values[Math.ceil(values.length * 0.75) - 1] : null,
        };
      });
      const managedStorageConfigured = Boolean(
        Deno.env.get('R2_ACCOUNT_ID')
        && Deno.env.get('R2_BUCKET_NAME')
        && Deno.env.get('R2_ACCESS_KEY_ID')
        && Deno.env.get('R2_SECRET_ACCESS_KEY'),
      );
      return respond(200, {
        dashboard: {
          ...dashboardResult.data,
          generatedAt: new Date().toISOString(),
          managedStorageConfigured,
          pendingSupportCases: supportCasesResult.count ?? 0,
          securityAlerts: {
            windowDays: 30,
            count: securityAlertsResult.count ?? 0,
            latestAt: securityAlertsResult.data?.alert_sent_at ?? null,
          },
          openIncidents: {
            count: openIncidentsResult.count ?? 0,
            items: openIncidentsResult.data ?? [],
          },
          setupHealth: setupHealthResult.data,
          performance: {
            windowDays: 7,
            sampleCount: performanceRows?.length ?? 0,
            metrics: performanceMetrics,
          },
        },
      });
    }

    if (payload.action === 'maintenance-dashboard') {
      const [
        { data: maintenance, error: maintenanceError },
        { data: status, error: statusError },
        { data: windows, error: windowsError },
        { data: schools, error: schoolsError },
      ] = await Promise.all([
        serviceClient.from('platform_maintenance').select('*').eq('id', 1).single(),
        serviceClient.rpc('platform_maintenance_status'),
        serviceClient.from('platform_maintenance_windows')
          .select('id,scope,school_id,module_key,starts_at,ends_at,read_only,notice,cancelled_at,created_at,school:schools(name)')
          .is('cancelled_at', null)
          .order('starts_at', { ascending: true })
          .limit(100),
        serviceClient.from('schools').select('id,name').order('name').limit(1000),
      ]);
      if (maintenanceError) throw maintenanceError;
      if (statusError) throw statusError;
      if (windowsError) throw windowsError;
      if (schoolsError) throw schoolsError;
      return respond(200, { maintenance, status, windows, schools, modules: maintenanceModules });
    }

    if (payload.action === 'set-global-maintenance') {
      if (typeof payload.enabled !== 'boolean'
        || typeof payload.readOnly !== 'boolean'
        || typeof payload.emergency !== 'boolean'
        || !isShortText(payload.notice, 2000)) {
        return respond(400, { error: 'Provide a valid global maintenance state, access mode, and notice.' });
      }
      const enabled = payload.enabled;
      const { error } = await serviceClient.from('platform_maintenance').upsert({
        id: 1,
        global_enabled: enabled,
        global_read_only: enabled && payload.readOnly,
        emergency_enabled: enabled && payload.emergency,
        notice: payload.notice,
        updated_by: user.id,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'id' });
      if (error) throw error;
      if (!enabled) {
        const { error: cancelError } = await serviceClient.from('platform_maintenance_windows')
          .update({ cancelled_at: new Date().toISOString() })
          .eq('scope', 'global')
          .is('cancelled_at', null);
        if (cancelError) throw cancelError;
      }
      const { error: activityError } = await serviceClient.from('platform_activity').insert({
        actor_id: user.id,
        action: enabled ? payload.emergency ? 'emergency_maintenance_activated' : 'global_maintenance_activated' : 'global_maintenance_disabled',
        target_type: 'platform_maintenance',
        details: { read_only: enabled && payload.readOnly, emergency: enabled && payload.emergency },
      });
      if (activityError) throw activityError;
      return respond(200, { enabled });
    }

    if (payload.action === 'schedule-maintenance') {
      if (!['global', 'school', 'module'].includes(String(payload.scope))
        || typeof payload.startsAt !== 'string'
        || !Number.isFinite(Date.parse(payload.startsAt))
        || (payload.endsAt !== null && payload.endsAt !== undefined
          && (typeof payload.endsAt !== 'string' || !Number.isFinite(Date.parse(payload.endsAt))))
        || (typeof payload.endsAt === 'string' && Date.parse(payload.endsAt) <= Date.parse(payload.startsAt))
        || (Date.parse(payload.startsAt) > Date.now() && !payload.endsAt)
        || typeof payload.readOnly !== 'boolean'
        || !isShortText(payload.notice, 2000)) {
        return respond(400, { error: 'Enter valid maintenance scope, start/end times, mode, and notice.' });
      }
      const scope = payload.scope as string;
      if ((scope === 'school' || scope === 'module') && !isUuid(payload.schoolId)) {
        return respond(400, { error: 'Choose a valid school for scoped maintenance.' });
      }
      if (scope === 'module' && (typeof payload.moduleKey !== 'string' || !maintenanceModules.includes(payload.moduleKey))) {
        return respond(400, { error: 'Choose a valid module for module-specific maintenance.' });
      }
      const { data, error } = await serviceClient.from('platform_maintenance_windows').insert({
        scope,
        school_id: scope === 'global' ? null : payload.schoolId,
        module_key: scope === 'module' ? payload.moduleKey : null,
        starts_at: new Date(payload.startsAt).toISOString(),
        ends_at: typeof payload.endsAt === 'string' ? new Date(payload.endsAt).toISOString() : null,
        read_only: payload.readOnly,
        notice: payload.notice,
        created_by: user.id,
      }).select('id').single();
      if (error) throw error;
      const { error: activityError } = await serviceClient.from('platform_activity').insert({
        actor_id: user.id,
        action: 'maintenance_scheduled',
        target_type: 'maintenance_window',
        target_id: data.id,
        details: { scope, school_id: scope === 'global' ? null : payload.schoolId, module: scope === 'module' ? payload.moduleKey : null },
      });
      if (activityError) throw activityError;
      return respond(200, { windowId: data.id });
    }

    if (payload.action === 'set-scoped-maintenance') {
      if ((payload.scope !== 'school' && payload.scope !== 'module')
        || !isUuid(payload.schoolId)
        || typeof payload.enabled !== 'boolean'
        || typeof payload.readOnly !== 'boolean'
        || !isShortText(payload.notice, 2000)
        || (payload.scope === 'module' && (typeof payload.moduleKey !== 'string' || !maintenanceModules.includes(payload.moduleKey)))) {
        return respond(400, { error: 'Provide a valid school/module maintenance scope and access mode.' });
      }
      if (!payload.enabled) {
        const updateQuery = serviceClient.from('platform_maintenance_windows')
          .update({ cancelled_at: new Date().toISOString() })
          .eq('scope', payload.scope)
          .eq('school_id', payload.schoolId)
          .is('cancelled_at', null)
          .lte('starts_at', new Date().toISOString())
          .is('ends_at', null);
        const { error } = payload.scope === 'module'
          ? await updateQuery.eq('module_key', payload.moduleKey)
          : await updateQuery;
        if (error) throw error;
      } else {
        const existingQuery = serviceClient.from('platform_maintenance_windows')
          .select('id', { count: 'exact', head: true })
          .eq('scope', payload.scope)
          .eq('school_id', payload.schoolId)
          .is('cancelled_at', null)
          .lte('starts_at', new Date().toISOString())
          .is('ends_at', null);
        const { error: existingError, count } = payload.scope === 'module'
          ? await existingQuery.eq('module_key', payload.moduleKey)
          : await existingQuery;
        if (existingError) throw existingError;
        if (count) return respond(409, { error: 'This maintenance mode is already enabled.' });
        const { error } = await serviceClient.from('platform_maintenance_windows').insert({
          scope: payload.scope,
          school_id: payload.schoolId,
          module_key: payload.scope === 'module' ? payload.moduleKey : null,
          starts_at: new Date().toISOString(),
          ends_at: null,
          read_only: payload.readOnly,
          notice: payload.notice,
          created_by: user.id,
        });
        if (error) throw error;
      }
      const { error: activityError } = await serviceClient.from('platform_activity').insert({
        actor_id: user.id,
        action: `${payload.scope}_maintenance_${payload.enabled ? 'activated' : 'disabled'}`,
        target_type: payload.scope,
        target_id: payload.schoolId,
        details: { module: payload.scope === 'module' ? payload.moduleKey : null, read_only: payload.enabled && payload.readOnly },
      });
      if (activityError) throw activityError;
      return respond(200, { enabled: payload.enabled });
    }

    if (payload.action === 'cancel-maintenance') {
      if (!isUuid(payload.windowId)) return respond(400, { error: 'Choose a valid scheduled maintenance window.' });
      const { data, error } = await serviceClient.from('platform_maintenance_windows')
        .update({ cancelled_at: new Date().toISOString() })
        .eq('id', payload.windowId)
        .is('cancelled_at', null)
        .select('id,scope,school_id,module_key')
        .maybeSingle();
      if (error) throw error;
      if (!data) return respond(404, { error: 'The maintenance window has already ended or been cancelled.' });
      const { error: activityError } = await serviceClient.from('platform_activity').insert({
        actor_id: user.id,
        action: 'maintenance_cancelled',
        target_type: 'maintenance_window',
        target_id: data.id,
        details: { scope: data.scope, school_id: data.school_id, module: data.module_key },
      });
      if (activityError) throw activityError;
      return respond(200, { cancelled: true });
    }

    if (payload.action === 'list-schools') {
      const sortFields = ['created_at', 'name', 'status', 'subscription'];
      const statusFilter = payload.statusFilter === 'active' || payload.statusFilter === 'suspended' ? payload.statusFilter : '';
      const typeFilter = typeof payload.typeFilter === 'string' && schoolTypes.includes(payload.typeFilter) ? payload.typeFilter : '';
      const { data, error } = await serviceClient.rpc('platform_owner_school_list', {
        search_text: typeof payload.search === 'string' ? payload.search.trim().slice(0, 120) : '',
        status_filter: statusFilter,
        type_filter: typeFilter,
        sort_field: typeof payload.sortField === 'string' && sortFields.includes(payload.sortField) ? payload.sortField : 'created_at',
        sort_ascending: payload.sortAscending === true,
        page_number: typeof payload.page === 'number' ? Math.max(1, Math.floor(payload.page)) : 1,
        page_size: typeof payload.pageSize === 'number' ? Math.min(50, Math.max(1, Math.floor(payload.pageSize))) : 20,
      });
      if (error) throw error;
      const { data: platformSettings, error: settingsError } = await serviceClient
        .from('platform_settings')
        .select('supported_school_types')
        .eq('id', 1)
        .single();
      if (settingsError) throw settingsError;
      return respond(200, {
        result: data,
        supportedSchoolTypes: platformSettings.supported_school_types,
      });
    }

    if (payload.action === 'get-platform-settings') {
      const { data, error } = await serviceClient.from('platform_settings')
        .select('platform_name,logo_url,favicon_url,contact_email,contact_phone,default_language,default_timezone,default_date_format,supported_school_types,default_academic_configuration,global_feature_availability,maintenance_notice,default_notification_settings')
        .eq('id', 1)
        .single();
      if (error) throw error;
      return respond(200, { settings: data });
    }

    if (payload.action === 'save-platform-settings') {
      if (!isRecord(payload.settings)) return respond(400, { error: 'Platform settings are required.' });
      const settings = payload.settings;
      const textLimits: Record<string, number> = {
        platform_name: 120, logo_url: 2000, favicon_url: 2000, contact_email: 320,
        contact_phone: 40, default_language: 20, default_timezone: 100,
        default_date_format: 40, maintenance_notice: 2000,
      };
      for (const [key, limit] of Object.entries(textLimits)) {
        if (!isShortText(settings[key], limit)) return respond(400, { error: `Invalid platform setting: ${key}.` });
      }
      if (!Array.isArray(settings.supported_school_types)
        || settings.supported_school_types.length === 0
        || new Set(settings.supported_school_types).size !== settings.supported_school_types.length
        || !settings.supported_school_types.every((value) => typeof value === 'string' && schoolTypes.includes(value))) {
        return respond(400, { error: 'Choose valid supported school types.' });
      }
      if (!['YYYY-MM-DD', 'DD/MM/YYYY', 'MM/DD/YYYY', 'DD.MM.YYYY'].includes(String(settings.default_date_format))) {
        return respond(400, { error: 'Choose a supported date format.' });
      }
      for (const key of ['default_academic_configuration', 'global_feature_availability', 'default_notification_settings']) {
        if (!isRecord(settings[key])) return respond(400, { error: `Invalid platform setting: ${key}.` });
      }
      const academic = settings.default_academic_configuration as Record<string, unknown>;
      if (!Number.isInteger(academic.academicYearStartMonth) || Number(academic.academicYearStartMonth) < 1 || Number(academic.academicYearStartMonth) > 12
        || !Number.isInteger(academic.academicYearStartDay) || Number(academic.academicYearStartDay) < 1 || Number(academic.academicYearStartDay) > 28
        || !Number.isInteger(academic.termCount) || Number(academic.termCount) < 1 || Number(academic.termCount) > 6) {
        return respond(400, { error: 'Academic year and term defaults are invalid.' });
      }
      const features = settings.global_feature_availability as Record<string, unknown>;
      if (Object.values(features).some((value) => typeof value !== 'boolean')) {
        return respond(400, { error: 'Global feature availability values must be enabled or disabled.' });
      }
      const notifications = settings.default_notification_settings as Record<string, unknown>;
      if (['email', 'inApp', 'maintenanceNotices'].some((key) => typeof notifications[key] !== 'boolean')) {
        return respond(400, { error: 'Default notification settings are invalid.' });
      }
      const { error } = await serviceClient.rpc('platform_owner_save_settings', {
        settings_value: settings,
        actor: user.id,
      });
      if (error) throw error;
      const { error: activityError } = await serviceClient.from('platform_activity').insert({
        actor_id: user.id,
        action: 'platform_settings_updated',
        target_type: 'platform_settings',
        details: {},
      });
      if (activityError) throw activityError;
      return respond(200, { saved: true });
    }

    if (payload.action === 'register-school' || payload.action === 'update-school') {
      if (!isRecord(payload.school)) return respond(400, { error: 'School information is required.' });
      const school = payload.school;
      if (typeof school.name !== 'string' || school.name.trim().length < 2 || school.name.trim().length > 120) {
        return respond(400, { error: 'School name must be between 2 and 120 characters.' });
      }
      const optionalTextLimits: Record<string, number> = {
        contact_email: 320, contact_phone: 40, address: 500, website: 2000,
        timezone: 100, default_language: 20, logo_path: 2000, favicon_path: 2000,
        subscription_plan: 100,
      };
      for (const [key, limit] of Object.entries(optionalTextLimits)) {
        if (school[key] !== undefined && school[key] !== null && !isShortText(school[key], limit)) {
          return respond(400, { error: `Invalid school field: ${key}.` });
        }
      }
      if (school.school_type !== null && school.school_type !== '' && !schoolTypes.includes(String(school.school_type))) {
        return respond(400, { error: 'Choose a supported school type.' });
      }
      if (school.subscription_status !== undefined && !subscriptionStatuses.includes(String(school.subscription_status))) {
        return respond(400, { error: 'Choose a valid school subscription status.' });
      }
      if (school.subscription_ends_at !== null && school.subscription_ends_at !== undefined
        && (typeof school.subscription_ends_at !== 'string' || !Number.isFinite(Date.parse(school.subscription_ends_at)))) {
        return respond(400, { error: 'Enter a valid subscription end date.' });
      }
      if (school.date_format !== undefined && !['YYYY-MM-DD', 'DD/MM/YYYY', 'MM/DD/YYYY', 'DD.MM.YYYY'].includes(String(school.date_format))) {
        return respond(400, { error: 'Choose a supported school date format.' });
      }
      let schoolDefaults: { default_timezone: string; default_language: string; default_date_format: string; supported_school_types: string[] } | null = null;
      if (payload.action === 'register-school') {
        const { data, error } = await serviceClient.from('platform_settings')
          .select('default_timezone,default_language,default_date_format,supported_school_types')
          .eq('id', 1)
          .single();
        if (error) throw error;
        schoolDefaults = data;
        if (school.school_type && !data.supported_school_types.includes(school.school_type)) {
          return respond(400, { error: 'This school type is not currently supported by the platform.' });
        }
      }
      const schoolFields = {
        name: school.name.trim(),
        school_type: school.school_type || null,
        contact_email: isShortText(school.contact_email, 320) ? school.contact_email.trim() || null : null,
        contact_phone: isShortText(school.contact_phone, 40) ? school.contact_phone.trim() || null : null,
        address: isShortText(school.address, 500) ? school.address.trim() || null : null,
        website: isShortText(school.website, 2000) ? school.website.trim() || null : null,
        timezone: isShortText(school.timezone, 100) ? school.timezone.trim() || schoolDefaults?.default_timezone || 'UTC' : schoolDefaults?.default_timezone || 'UTC',
        default_language: isShortText(school.default_language, 20) ? school.default_language.trim() || schoolDefaults?.default_language || 'en' : schoolDefaults?.default_language || 'en',
        date_format: typeof school.date_format === 'string' ? school.date_format : schoolDefaults?.default_date_format || 'YYYY-MM-DD',
        logo_path: isShortText(school.logo_path, 2000) ? school.logo_path.trim() || null : null,
        favicon_path: isShortText(school.favicon_path, 2000) ? school.favicon_path.trim() || null : null,
        subscription_status: subscriptionStatuses.includes(String(school.subscription_status)) ? school.subscription_status : 'free',
        subscription_plan: isShortText(school.subscription_plan, 100) ? school.subscription_plan.trim() || 'phase_1_free' : 'phase_1_free',
        subscription_ends_at: typeof school.subscription_ends_at === 'string' && school.subscription_ends_at ? school.subscription_ends_at : null,
      };
      let schoolId: string;
      if (payload.action === 'register-school') {
        const { data, error } = await serviceClient.from('schools')
          .insert({ ...schoolFields, created_by: user.id })
          .select('id,name')
          .single();
        if (error) throw error;
        schoolId = data.id;
      } else {
        if (!isUuid(payload.schoolId)) return respond(400, { error: 'Choose a valid school.' });
        const { data, error } = await serviceClient.from('schools')
          .update(schoolFields)
          .eq('id', payload.schoolId)
          .select('id,name')
          .maybeSingle();
        if (error) throw error;
        if (!data) return respond(404, { error: 'The school was not found.' });
        schoolId = data.id;
      }
      const { error: activityError } = await serviceClient.from('platform_activity').insert({
        actor_id: user.id,
        action: payload.action === 'register-school' ? 'school_registered_by_platform' : 'school_information_updated',
        target_type: 'school',
        target_id: schoolId,
        details: { school_name: schoolFields.name },
      });
      if (activityError) throw activityError;
      return respond(200, { schoolId });
    }

    if (payload.action === 'assign-school-admin') {
      if (!isUuid(payload.schoolId) || typeof payload.adminEmail !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.adminEmail)) {
        return respond(400, { error: 'Enter the email address of an existing Campus Connect user.' });
      }
      const { data: school, error: schoolError } = await serviceClient.from('schools').select('id,name').eq('id', payload.schoolId).maybeSingle();
      if (schoolError) throw schoolError;
      if (!school) return respond(404, { error: 'The school was not found.' });
      const { data: profile, error: profileError } = await serviceClient.from('profiles')
        .select('id,email,full_name')
        .eq('email', payload.adminEmail.trim().toLowerCase())
        .maybeSingle();
      if (profileError) throw profileError;
      if (!profile) return respond(404, { error: 'No Campus Connect account was found for that email. The administrator must sign up first.' });
      const { error: membershipError } = await serviceClient.from('school_memberships')
        .upsert({ school_id: school.id, profile_id: profile.id, role: 'school_admin' }, { onConflict: 'school_id,profile_id' });
      if (membershipError) throw membershipError;
      const { error: activityError } = await serviceClient.from('platform_activity').insert({
        actor_id: user.id,
        action: 'school_administrator_assigned',
        target_type: 'school',
        target_id: school.id,
        details: { school_name: school.name, administrator_email: profile.email },
      });
      if (activityError) throw activityError;
      return respond(200, { administrator: { id: profile.id, name: profile.full_name, email: profile.email } });
    }

    if (payload.action === 'set-school-status') {
      if (!isUuid(payload.schoolId) || (payload.status !== 'active' && payload.status !== 'suspended')) {
        return respond(400, { error: 'Choose a valid school and platform status.' });
      }
      const { data: school, error: updateError } = await serviceClient
        .from('schools')
        .update({ platform_status: payload.status })
        .eq('id', payload.schoolId)
        .select('id,name,platform_status')
        .maybeSingle();
      if (updateError) throw updateError;
      if (!school) return respond(404, { error: 'The school was not found.' });
      const { error: activityError } = await serviceClient.from('platform_activity').insert({
        actor_id: user.id,
        action: payload.status === 'suspended' ? 'school_suspended' : 'school_reactivated',
        target_type: 'school',
        target_id: school.id,
        details: { school_name: school.name },
      });
      if (activityError) throw activityError;
      return respond(200, { school });
    }

    if (payload.action === 'review-storage-request') {
      if (!isUuid(payload.requestId) || (payload.decision !== 'approved' && payload.decision !== 'denied')) {
        return respond(400, { error: 'Choose a valid storage request and decision.' });
      }
      if (payload.decision === 'approved' && !(
        Deno.env.get('R2_ACCOUNT_ID')
        && Deno.env.get('R2_BUCKET_NAME')
        && Deno.env.get('R2_ACCESS_KEY_ID')
        && Deno.env.get('R2_SECRET_ACCESS_KEY')
      )) {
        return respond(503, { error: 'Managed R2 storage is not configured on the platform yet. Configure its Edge Function secrets before approving requests.' });
      }
      const { data: storageRequest, error: requestError } = await serviceClient
        .from('managed_storage_requests')
        .update({
          status: payload.decision,
          reviewed_by: user.id,
          reviewed_at: new Date().toISOString(),
        })
        .eq('id', payload.requestId)
        .eq('status', 'pending')
        .select('id,school_id,status')
        .maybeSingle();
      if (requestError) throw requestError;
      if (!storageRequest) return respond(409, { error: 'This request is no longer pending.' });

      if (payload.decision === 'approved') {
        const { error: enableError } = await serviceClient.from('schools')
          .update({ managed_storage_enabled: true }).eq('id', storageRequest.school_id);
        if (enableError) throw enableError;
      }
      const { error: activityError } = await serviceClient.from('platform_activity').insert({
        actor_id: user.id,
        action: `managed_storage_${payload.decision}`,
        target_type: 'managed_storage_request',
        target_id: storageRequest.id,
        details: { school_id: storageRequest.school_id },
      });
      if (activityError) throw activityError;
      return respond(200, { request: storageRequest });
    }

    return respond(400, { error: 'Unsupported system owner action.' });
  } catch (error) {
    console.error('Campus Connect system owner request failed.', error);
    return respond(500, {
      error: errorDetail(error),
      action: requestAction,
      errorCode: isRecord(error) && typeof error.code === 'string' ? error.code : null,
    });
  }
});
