import { createClient } from 'npm:@supabase/supabase-js@2';
import { generateStudentLoginIdentifier, generateTemporaryPassword, normalizeStudentLoginDomain } from '../_shared/student-login.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

type RequestBody = {
  schoolId?: unknown;
  mode?: unknown;
  studentIds?: unknown;
  loginDomain?: unknown;
  expiryHours?: unknown;
  studentId?: unknown;
  pdfBase64?: unknown;
};

type PreviewRow = {
  studentId: string;
  studentNumber: string;
  name: string;
  loginIdentifier: string;
  hasLoginPdf: boolean;
  status: 'create' | 'skip' | 'missing' | 'collision';
};

const LOGIN_PDF_BUCKET = 'student-login-pdfs';

function respond(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store, private' },
  });
}

function encodeBase64(bytes: Uint8Array) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function decodeBase64(value: string) {
  return Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
}

async function loginPdfEncryptionKey() {
  const secret = Deno.env.get('STUDENT_LOGIN_PDF_ENCRYPTION_KEY');
  if (!secret || secret.length < 32) {
    throw new Error('Configure STUDENT_LOGIN_PDF_ENCRYPTION_KEY in Supabase secrets to enable secure login PDF archives.');
  }
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  return crypto.subtle.importKey('raw', digest, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

async function encryptLoginPdf(pdf: Uint8Array, schoolId: string, studentId: string) {
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({
    name: 'AES-GCM',
    iv: nonce,
    additionalData: new TextEncoder().encode(`${schoolId}:${studentId}`),
  }, await loginPdfEncryptionKey(), pdf);
  return { nonce: encodeBase64(nonce), ciphertext: new Uint8Array(ciphertext) };
}

async function decryptLoginPdf(ciphertext: Uint8Array, nonce: string, schoolId: string, studentId: string) {
  return new Uint8Array(await crypto.subtle.decrypt({
    name: 'AES-GCM',
    iv: decodeBase64(nonce),
    additionalData: new TextEncoder().encode(`${schoolId}:${studentId}`),
  }, await loginPdfEncryptionKey(), ciphertext));
}

function safeFilename(value: string) {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'student';
}

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders });
  if (request.method !== 'POST') return respond(405, { error: 'Method not allowed.' });

  try {
    const accessToken = request.headers.get('Authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!accessToken) return respond(401, { error: 'Sign in as a school administrator.' });

    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      throw new Error('Student account setup service configuration is incomplete.');
    }

    const userClient = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user }, error: authError } = await userClient.auth.getUser(accessToken);
    if (authError || !user) return respond(401, { error: 'Your session is invalid. Sign in again.' });

    const payload = await request.json() as RequestBody;
    const schoolId = typeof payload.schoolId === 'string' ? payload.schoolId.trim() : '';
    const mode = typeof payload.mode === 'string' ? payload.mode : 'preview';
    const studentIds = Array.isArray(payload.studentIds)
      ? payload.studentIds.filter((id): id is string => typeof id === 'string')
      : null;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(schoolId)) {
      return respond(400, { error: 'Choose a valid school.' });
    }
    if (!['preview', 'provision', 'reset', 'archive_pdf', 'download_pdf'].includes(mode)) {
      return respond(400, { error: 'Choose a supported student account setup operation.' });
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: adminMembership, error: membershipError } = await adminClient
      .from('school_memberships')
      .select('id')
      .eq('school_id', schoolId)
      .eq('profile_id', user.id)
      .eq('role', 'school_admin')
      .maybeSingle();
    if (membershipError) throw membershipError;
    if (!adminMembership) return respond(403, { error: 'Only a school administrator can set up student accounts.' });

    if (mode === 'provision' || mode === 'reset') await loginPdfEncryptionKey();

    if (mode === 'archive_pdf' || mode === 'download_pdf') {
      const studentId = typeof payload.studentId === 'string' ? payload.studentId.trim() : '';
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(studentId)) {
        return respond(400, { error: 'Choose a valid student.' });
      }

      const { data: credential, error: credentialError } = await adminClient
        .from('student_credentials')
        .select('login_pdf_storage_path,login_pdf_nonce')
        .eq('school_id', schoolId)
        .eq('student_id', studentId)
        .maybeSingle();
      if (credentialError) throw credentialError;
      if (!credential) return respond(404, { error: 'No student portal credential was found for this school.' });

      if (mode === 'archive_pdf') {
        if (typeof payload.pdfBase64 !== 'string' || payload.pdfBase64.length > 7_000_000) {
          return respond(400, { error: 'The login PDF is missing or exceeds the archive size limit.' });
        }
        let pdf: Uint8Array;
        try {
          pdf = decodeBase64(payload.pdfBase64);
        } catch {
          return respond(400, { error: 'The login PDF archive data is invalid.' });
        }
        if (pdf.length < 5 || pdf.length > 5 * 1024 * 1024 - 16 || new TextDecoder().decode(pdf.slice(0, 5)) !== '%PDF-') {
          return respond(400, { error: 'The login PDF is invalid or exceeds the archive size limit.' });
        }

        const encrypted = await encryptLoginPdf(pdf, schoolId, studentId);
        const storagePath = `${schoolId}/${studentId}/${crypto.randomUUID()}.enc`;
        const { error: uploadError } = await adminClient.storage.from(LOGIN_PDF_BUCKET)
          .upload(storagePath, encrypted.ciphertext, { contentType: 'application/octet-stream', upsert: false });
        if (uploadError) throw uploadError;

        const { error: updateError } = await adminClient.from('student_credentials')
          .update({
            login_pdf_storage_path: storagePath,
            login_pdf_nonce: encrypted.nonce,
            updated_at: new Date().toISOString(),
          })
          .eq('school_id', schoolId)
          .eq('student_id', studentId);
        if (updateError) {
          const { error: cleanupError } = await adminClient.storage.from(LOGIN_PDF_BUCKET).remove([storagePath]);
          if (cleanupError) console.error('Could not remove an unreferenced encrypted student login PDF archive.', cleanupError);
          throw updateError;
        }
        if (credential.login_pdf_storage_path) {
          const { error: previousArchiveError } = await adminClient.storage.from(LOGIN_PDF_BUCKET)
            .remove([credential.login_pdf_storage_path]);
          if (previousArchiveError) console.error('Could not remove a replaced encrypted student login PDF archive.', previousArchiveError);
        }

        const { error: auditError } = await adminClient.from('student_account_audit').insert({
          school_id: schoolId,
          student_id: studentId,
          actor_id: user.id,
          action: 'pdf_generated',
          outcome: 'success',
          detail: 'An authorized administrator created an encrypted student login PDF archive.',
        });
        if (auditError) throw auditError;
        return respond(200, { archived: true });
      }

      if (!credential.login_pdf_storage_path || !credential.login_pdf_nonce) {
        return respond(404, { error: 'No archived PDF is available for this account. Reset the temporary password to create a new login document.' });
      }
      if (!credential.login_pdf_storage_path.startsWith(`${schoolId}/${studentId}/`)) {
        throw new Error('The archived student login PDF path is invalid.');
      }
      const { data: archivedFile, error: downloadError } = await adminClient.storage.from(LOGIN_PDF_BUCKET)
        .download(credential.login_pdf_storage_path);
      if (downloadError) throw downloadError;
      const encryptedBytes = new Uint8Array(await archivedFile.arrayBuffer());
      const pdf = await decryptLoginPdf(encryptedBytes, credential.login_pdf_nonce, schoolId, studentId);
      if (new TextDecoder().decode(pdf.slice(0, 5)) !== '%PDF-') {
        throw new Error('The archived student login PDF is invalid.');
      }
      const { data: student, error: studentError } = await adminClient.from('students')
        .select('first_name,last_name,student_number')
        .eq('school_id', schoolId)
        .eq('id', studentId)
        .single();
      if (studentError) throw studentError;
      const { error: auditError } = await adminClient.from('student_account_audit').insert({
        school_id: schoolId,
        student_id: studentId,
        actor_id: user.id,
        action: 'pdf_generated',
        outcome: 'success',
        detail: 'An authorized administrator downloaded an archived student login PDF.',
      });
      if (auditError) throw auditError;
      return respond(200, {
        pdfBase64: encodeBase64(pdf),
        filename: `student-login-information-${safeFilename(`${student.first_name} ${student.last_name}`)}-${safeFilename(student.student_number)}.pdf`,
      });
    }

    const { data: maintenance, error: maintenanceError } = await adminClient.rpc('platform_maintenance_status', {
      target_school: schoolId,
      target_module: 'students',
    });
    if (maintenanceError) throw maintenanceError;
    if (maintenance?.active) return respond(423, { error: 'Student account setup is paused during student-record maintenance.' });

    let loginDomain = '';
    if (typeof payload.loginDomain === 'string' && payload.loginDomain.trim()) {
      loginDomain = normalizeStudentLoginDomain(payload.loginDomain);
    } else {
      const { data: setup, error: setupError } = await adminClient
        .from('student_credential_setup')
        .select('login_domain')
        .eq('school_id', schoolId)
        .maybeSingle();
      if (setupError) throw setupError;
      loginDomain = typeof setup?.login_domain === 'string' ? setup.login_domain : '';
    }
    if (!loginDomain) return respond(409, { error: 'Configure a student login domain before creating portal accounts.' });

    const expiryHours = typeof payload.expiryHours === 'number'
      ? payload.expiryHours
      : 72;
    if (!Number.isInteger(expiryHours) || expiryHours < 1 || expiryHours > 720) {
      return respond(400, { error: 'Temporary password expiry must be between 1 and 720 hours.' });
    }

    let studentQuery = adminClient
      .from('students')
      .select('id,student_number,first_name,last_name,profile_id,status')
      .eq('school_id', schoolId)
      .eq('status', 'active')
      .order('last_name')
      .order('first_name');
    if (studentIds) studentQuery = studentQuery.in('id', studentIds);
    const { data: students, error: studentsError } = await studentQuery;
    if (studentsError) throw studentsError;

    const { data: existingCredentials, error: credentialsError } = await adminClient
      .from('student_credentials')
      .select('student_id,profile_id,login_identifier,login_pdf_storage_path')
      .eq('school_id', schoolId);
    if (credentialsError) throw credentialsError;
    const credentialByStudent = new Map((existingCredentials ?? []).map((row) => [row.student_id, row]));
    const existingIdentifiers = new Set(
      (existingCredentials ?? []).map((row) => row.login_identifier).filter((identifier): identifier is string => Boolean(identifier)),
    );

    const identifiers = new Map<string, string>();
    const preview: PreviewRow[] = [];
    for (const student of students ?? []) {
      if (!student.student_number?.trim() || !student.first_name?.trim()) {
        preview.push({
          studentId: student.id,
          studentNumber: student.student_number ?? '',
          name: `${student.first_name ?? ''} ${student.last_name ?? ''}`.trim(),
          loginIdentifier: '',
          hasLoginPdf: Boolean(credentialByStudent.get(student.id)?.login_pdf_storage_path),
          status: 'missing',
        });
        continue;
      }
      const isResetTarget = mode === 'reset' && credentialByStudent.has(student.id);
      if (!isResetTarget && (student.profile_id || credentialByStudent.has(student.id))) {
        preview.push({
          studentId: student.id,
          studentNumber: student.student_number,
          name: `${student.first_name} ${student.last_name}`,
          loginIdentifier: credentialByStudent.get(student.id)?.login_identifier ?? '',
          hasLoginPdf: Boolean(credentialByStudent.get(student.id)?.login_pdf_storage_path),
          status: 'skip',
        });
        continue;
      }
      const identifier = generateStudentLoginIdentifier(student.student_number, student.first_name, loginDomain);
      const previousStudent = identifiers.get(identifier);
      const { data: existingProfile } = isResetTarget
        ? { data: null }
        : await adminClient.from('profiles').select('id').eq('email', identifier).maybeSingle();
      if (previousStudent || (!isResetTarget && (existingIdentifiers.has(identifier) || existingProfile))) {
        preview.push({
          studentId: student.id,
          studentNumber: student.student_number,
          name: `${student.first_name} ${student.last_name}`,
          loginIdentifier: identifier,
          hasLoginPdf: false,
          status: 'collision',
        });
        continue;
      }
      identifiers.set(identifier, student.id);
      preview.push({
        studentId: student.id,
        studentNumber: student.student_number,
        name: `${student.first_name} ${student.last_name}`,
        loginIdentifier: identifier,
        hasLoginPdf: Boolean(credentialByStudent.get(student.id)?.login_pdf_storage_path),
        status: 'create',
      });
    }

    if (mode === 'preview') {
      await adminClient.from('student_account_audit').insert({
        school_id: schoolId,
        actor_id: user.id,
        action: 'bulk_preview',
        outcome: 'info',
        detail: `${preview.length} eligible student record(s) included in the account setup preview.`,
      });
      return respond(200, {
        loginDomain,
        preview,
        counts: {
          create: preview.filter((row) => row.status === 'create').length,
          skip: preview.filter((row) => row.status === 'skip').length,
          missing: preview.filter((row) => row.status === 'missing').length,
          collision: preview.filter((row) => row.status === 'collision').length,
        },
      });
    }

    const created: Array<{ studentId: string; name: string; studentNumber: string; loginIdentifier: string; temporaryPassword: string; expiresAt: string }> = [];
    const skipped: string[] = [];
    const failed: Array<{ studentId: string; name: string; error: string }> = [];

    for (const row of preview) {
      if (row.status === 'skip') {
        skipped.push(row.studentId);
        await adminClient.from('student_account_audit').insert({
          school_id: schoolId, student_id: row.studentId, actor_id: user.id,
          action: 'account_skipped', outcome: 'skipped', detail: 'An existing student account was found and was not overwritten.',
        });
        continue;
      }
      if (row.status !== 'create') {
        failed.push({
          studentId: row.studentId,
          name: row.name,
          error: row.status === 'missing'
            ? 'Student number or first name is missing.'
            : 'The proposed login identifier collides with another student.',
        });
        await adminClient.from('student_account_audit').insert({
          school_id: schoolId, student_id: row.studentId, actor_id: user.id,
          action: 'account_failed', outcome: 'failed',
          detail: row.status === 'missing'
            ? 'Account setup stopped because the student number or first name is missing.'
            : 'Account setup stopped because the proposed login identifier collided.',
        });
        continue;
      }

      const tempPassword = generateTemporaryPassword();
      const expiresAt = new Date(Date.now() + expiryHours * 60 * 60 * 1000).toISOString();
      try {
        if (mode === 'reset') {
          const existing = credentialByStudent.get(row.studentId);
          if (!existing?.profile_id) throw new Error('This student does not have a portal account to reset.');
          const { error: resetError } = await adminClient.auth.admin.updateUserById(existing.profile_id, {
            password: tempPassword,
            email_confirm: true,
          });
          if (resetError) throw resetError;
          const { error: credentialError } = await adminClient.from('student_credentials')
            .update({
              must_change_password: true,
              handover_expires_at: expiresAt,
              login_pdf_storage_path: null,
              login_pdf_nonce: null,
              updated_at: new Date().toISOString(),
            })
            .eq('school_id', schoolId).eq('student_id', row.studentId).eq('profile_id', existing.profile_id);
          if (credentialError) throw credentialError;
          if (existing.login_pdf_storage_path) {
            const { error: archiveError } = await adminClient.storage.from(LOGIN_PDF_BUCKET)
              .remove([existing.login_pdf_storage_path]);
            if (archiveError) console.error('Could not remove a replaced encrypted student login PDF archive.', archiveError);
          }
          created.push({
            studentId: row.studentId, name: row.name, studentNumber: row.studentNumber,
            loginIdentifier: existing.login_identifier, temporaryPassword: tempPassword, expiresAt,
          });
          await adminClient.from('student_account_audit').insert({
            school_id: schoolId, student_id: row.studentId, actor_id: user.id,
            action: 'password_reset', outcome: 'success',
            detail: 'An administrator reset the student temporary password.',
          });
          continue;
        }

        const { data: createdAuth, error: createError } = await adminClient.auth.admin.createUser({
          email: row.loginIdentifier,
          password: tempPassword,
          email_confirm: true,
          user_metadata: {
            full_name: row.name,
            student_portal: true,
            student_id: row.studentId,
            school_id: schoolId,
          },
        });
        if (createError) throw createError;
        if (!createdAuth.user) throw new Error('The authentication provider did not return the created account.');

        let membershipCreated = false;
        try {
          const { error: membershipInsertError } = await adminClient
            .from('school_memberships')
            .insert({ school_id: schoolId, profile_id: createdAuth.user.id, role: 'student' });
          if (membershipInsertError) throw membershipInsertError;
          membershipCreated = true;

          const { error: studentUpdateError } = await adminClient
            .from('students')
            .update({ profile_id: createdAuth.user.id })
            .eq('school_id', schoolId).eq('id', row.studentId);
          if (studentUpdateError) throw studentUpdateError;

          const { error: credentialInsertError } = await adminClient
            .from('student_credentials')
            .insert({
              school_id: schoolId,
              student_id: row.studentId,
              profile_id: createdAuth.user.id,
              login_identifier: row.loginIdentifier,
              must_change_password: true,
              handover_expires_at: expiresAt,
            });
          if (credentialInsertError) throw credentialInsertError;
        } catch (partialError) {
          if (membershipCreated) {
            await adminClient.from('school_memberships')
              .delete().eq('school_id', schoolId).eq('profile_id', createdAuth.user.id).eq('role', 'student');
          }
          await adminClient.from('students')
            .update({ profile_id: null })
            .eq('school_id', schoolId).eq('id', row.studentId).eq('profile_id', createdAuth.user.id);
          await adminClient.auth.admin.deleteUser(createdAuth.user.id);
          throw partialError;
        }

        created.push({
          studentId: row.studentId, name: row.name, studentNumber: row.studentNumber,
          loginIdentifier: row.loginIdentifier, temporaryPassword: tempPassword, expiresAt,
        });
        await adminClient.from('student_account_audit').insert({
          school_id: schoolId, student_id: row.studentId, actor_id: user.id,
          action: 'account_created', outcome: 'success',
          detail: 'A student portal account and school membership were created.',
        });
      } catch (studentError) {
        failed.push({
          studentId: row.studentId,
          name: row.name,
          error: studentError instanceof Error ? studentError.message : 'Account provisioning failed.',
        });
        await adminClient.from('student_account_audit').insert({
          school_id: schoolId, student_id: row.studentId, actor_id: user.id,
          action: 'account_failed', outcome: 'failed',
          detail: 'Student account provisioning failed. A safe retry may be attempted.',
        });
      }
    }

    await adminClient.from('student_credential_setup').upsert({
      school_id: schoolId,
      login_domain: loginDomain,
      subdomain: loginDomain.includes('.campusconnect.example') ? loginDomain.split('.')[0] : null,
      temporary_password_expiry_hours: expiryHours,
      generated_at: new Date().toISOString(),
      updated_by: user.id,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'school_id' });

    await adminClient.from('schools')
      .update({ student_portal_login_domain: loginDomain })
      .eq('id', schoolId);

    return respond(200, {
      loginDomain,
      created,
      skipped,
      failed,
      counts: {
        created: created.length,
        skipped: skipped.length,
        failed: failed.length,
      },
    });
  } catch (error) {
    return respond(500, {
      error: error instanceof Error ? error.message : 'Student account setup could not be completed.',
    });
  }
});
