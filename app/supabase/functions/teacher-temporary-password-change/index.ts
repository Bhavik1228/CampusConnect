import { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function respond(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store, private' },
  });
}

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders });
  if (request.method !== 'POST') return respond(405, { error: 'Method not allowed.' });

  try {
    const accessToken = request.headers.get('Authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!accessToken) return respond(401, { error: 'Sign in again before changing the temporary password.' });

    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      throw new Error('Temporary teacher password change service configuration is incomplete.');
    }

    const userClient = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user }, error: authError } = await userClient.auth.getUser(accessToken);
    if (authError || !user) return respond(401, { error: 'Your sign-in session is invalid. Sign in again.' });

    const payload = await request.json() as { schoolId?: unknown; newPassword?: unknown };
    const schoolId = typeof payload.schoolId === 'string' ? payload.schoolId.trim() : '';
    const newPassword = typeof payload.newPassword === 'string' ? payload.newPassword : '';
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(schoolId)) {
      return respond(400, { error: 'Choose a valid school.' });
    }
    if (newPassword.length < 12 || newPassword.length > 72) {
      return respond(400, { error: 'Use a new password with 12 to 72 characters.' });
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: credential, error: credentialError } = await adminClient.from('teacher_credentials')
      .select('id,teacher_id,must_change_password,handover_expires_at')
      .eq('school_id', schoolId).eq('profile_id', user.id).maybeSingle();
    if (credentialError) throw credentialError;
    if (!credential) return respond(403, { error: 'This account is not configured as a teacher portal account.' });
    if (!credential.must_change_password) return respond(200, { changed: true, alreadyChanged: true });
    if (credential.handover_expires_at && new Date(credential.handover_expires_at).getTime() < Date.now()) {
      return respond(409, { error: 'The temporary-password handover window has expired. Ask the school administrator to issue a reset.' });
    }

    const { data: membership, error: membershipError } = await adminClient.from('school_memberships')
      .select('id')
      .eq('school_id', schoolId).eq('profile_id', user.id).eq('role', 'teacher').maybeSingle();
    if (membershipError) throw membershipError;
    if (!membership) return respond(403, { error: 'This account does not have teacher access to the selected school.' });

    const { data: teacher, error: teacherError } = await adminClient.from('teacher_profiles')
      .select('id')
      .eq('school_id', schoolId).eq('id', credential.teacher_id).eq('profile_id', user.id).maybeSingle();
    if (teacherError) throw teacherError;
    if (!teacher) return respond(403, { error: 'This teacher account is no longer linked to an active teacher profile.' });

    const { error: passwordError } = await adminClient.auth.admin.updateUserById(user.id, { password: newPassword });
    if (passwordError) {
      return respond(400, { error: 'The new password could not be accepted. Choose a different password and retry.' });
    }

    const now = new Date().toISOString();
    const { error: markError } = await adminClient.from('teacher_credentials')
      .update({
        must_change_password: false,
        handover_expires_at: null,
        last_password_change_at: now,
        updated_at: now,
      })
      .eq('id', credential.id).eq('school_id', schoolId).eq('profile_id', user.id);
    if (markError) throw markError;

    const { error: auditError } = await adminClient.from('teacher_account_audit').insert({
      school_id: schoolId,
      teacher_id: credential.teacher_id,
      actor_id: user.id,
      action: 'password_changed',
      outcome: 'success',
      detail: 'The teacher completed a server-verified temporary password change.',
    });
    if (auditError) throw auditError;
    return respond(200, { changed: true });
  } catch (error) {
    return respond(500, {
      error: error instanceof Error ? error.message : 'The temporary teacher password could not be changed.',
    });
  }
});
