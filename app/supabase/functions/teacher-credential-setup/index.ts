import { createClient } from 'npm:@supabase/supabase-js@2';
import { generateTemporaryPassword } from '../_shared/student-login.ts';
import { generateTeacherLoginIdentifier } from '../_shared/teacher-login.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

type RequestBody = {
  schoolId?: unknown;
  teacherId?: unknown;
  mode?: unknown;
  pdfBase64?: unknown;
};

type TeacherFeature = {
  key: string;
  title: string;
  introduction: string;
  steps: string[];
  tip: string;
};

const LOGIN_PDF_BUCKET = 'teacher-login-pdfs';
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const FEATURE_GUIDES: Array<TeacherFeature & { module?: string; permission?: string; hodOnly?: boolean }> = [
  {
    key: 'dashboard',
    title: 'My dashboard',
    introduction: 'Use the teaching dashboard as a daily overview of your classes, lessons, assignments, and recent student activity.',
    steps: [
      'Open My dashboard after signing in and check the teaching overview cards.',
      'Review Today and Upcoming lessons, then open the full timetable for schedule details.',
      'Use Classes & subjects to open a class, and follow the dashboard links to attendance or assignments.',
      'Check assessment dates, timetable updates, and recent submissions for items that need attention.',
    ],
    tip: 'Refresh the dashboard when you return to it after making changes in another section.',
  },
  {
    key: 'account-security',
    title: 'Account security',
    introduction: 'Protect the teacher portal account and manage the additional sign-in check required by your school.',
    steps: [
      'Open Account security from the workspace navigation.',
      'Follow the on-screen steps to connect an authenticator app and verify its one-time code.',
      'Keep recovery information private and do not share sign-in codes with anyone.',
      'If a temporary password is issued, change it before using the rest of the portal.',
    ],
    tip: 'If you cannot sign in, contact your school administrator to reset your teacher portal password.',
  },
  {
    key: 'support',
    title: 'Support Bot',
    introduction: 'Use Support Bot to diagnose a workspace problem, refresh safe access state, or send a support request.',
    steps: [
      'Open Support Bot and choose the diagnostic form for a feature that is not working.',
      'Describe what you were doing and include the displayed error code if one is shown.',
      'Review the explanation and try the safe recovery steps offered for that feature.',
      'If the issue remains, submit a support request with a short title and the steps that led to it.',
      'Return to your support requests to read replies and check their status.',
    ],
    tip: 'Do not include student passwords or other sensitive sign-in details in a support request.',
  },
  {
    key: 'timetable',
    title: 'My timetable',
    module: 'module_timetable',
    permission: 'timetable',
    introduction: 'Use My timetable to review your published teaching schedule and check lesson times, classes, and rooms.',
    steps: [
      'Open My timetable and select the active schedule shown by your school.',
      'Review Today’s schedule first, then use the available day or week view to check another date.',
      'If your school uses a rotating cycle, confirm the displayed rotation week before checking a lesson.',
      'Use Print / save as PDF when you need a personal copy of the displayed timetable.',
    ],
    tip: 'A schedule change may appear after your school publishes an updated timetable.',
  },
  {
    key: 'classes',
    title: 'My classes',
    permission: 'academics',
    introduction: 'Use Classes & groups to see the classes connected to your teaching assignments.',
    steps: [
      'Open My classes to review the classes available to your teacher account.',
      'Select a class to inspect its current details and related teaching information.',
      'Use the class name when choosing a class in attendance, assignments, or grade entry.',
      'If a class you teach is missing, ask the school administrator to check your allocation.',
    ],
    tip: 'Your class access follows the allocations and permissions configured by the school.',
  },
  {
    key: 'subjects',
    title: 'My subjects',
    permission: 'academics',
    introduction: 'Use My subjects to check the subjects assigned to your teaching profile.',
    steps: [
      'Open My subjects and find the subject you are teaching.',
      'Check the subject name and code before selecting it in an assignment or assessment.',
      'Use the subject filter in learning materials to find resources for that subject.',
      'Ask the school administrator to correct a subject allocation that is missing or outdated.',
    ],
    tip: 'Subject and class assignments are maintained by your school; this page does not change those allocations.',
  },
  {
    key: 'attendance',
    title: 'Attendance',
    module: 'module_attendance',
    permission: 'attendance',
    introduction: 'Use Attendance to open an assigned class register and record the lesson attendance information available to your role.',
    steps: [
      'Open Attendance and choose the class and date or session you need.',
      'Check that the register is for the correct class before changing any student status.',
      'Select the appropriate attendance status for each student and add a note only when it is needed.',
      'Review the register for missed students or mistakes, then save or submit the session using its available action.',
      'Use the attendance report or print action when you need to review or keep a copy of the displayed records.',
    ],
    tip: 'Follow your school’s attendance policy and use the correction or exception workflow when a submitted entry needs changing.',
  },
  {
    key: 'calendar',
    title: 'School calendar',
    permission: 'academics',
    introduction: 'Use Calendar to review school dates, teaching days, events, holidays, and timetable schedules.',
    steps: [
      'Open Calendar and choose the calendar or division relevant to your work.',
      'Move through the dates and select a day to read its events and schedule information.',
      'Use the upcoming-events and calendar-date sections to check term dates and school activities.',
      'Use the calendar export or download action when you need to view the schedule elsewhere.',
    ],
    tip: 'Calendar editing controls are shown only to roles that your school has authorized to manage dates.',
  },
  {
    key: 'learning',
    title: 'Assessments',
    module: 'module_learning',
    permission: 'learning',
    introduction: 'Use the learning assessment workspace to review assessment activity and the learning work available to your account.',
    steps: [
      'Open Assessments and choose the assessment or class shown in the workspace.',
      'Review the available assessment details and student work before entering or changing information.',
      'Use the provided save, review, or publish action for the step you are completing.',
      'Return to the list to check the current status and any follow-up still required.',
    ],
    tip: 'Only assessments and classes within your school permissions are available in this workspace.',
  },
  {
    key: 'courses',
    title: 'Courses & lessons',
    module: 'module_learning',
    permission: 'learning',
    introduction: 'Use Courses & lessons to organize course content into units and individual lessons.',
    steps: [
      'Choose a course from the course list to open its details.',
      'Review the course subject and class, then expand a unit to see its lessons.',
      'Open a lesson to review its content and student completion information.',
      'When editing is available, use New course, Add unit, or Add lesson and save the changes.',
      'Publish a lesson when it is ready for learners; check its status in the course list afterward.',
    ],
    tip: 'Use a clear course, unit, and lesson title so learners can find the right material.',
  },
  {
    key: 'materials',
    title: 'Learning materials',
    module: 'module_learning',
    permission: 'learning',
    introduction: 'Use Learning materials to find, preview, and download resources connected to your classes and subjects.',
    steps: [
      'Search by title, topic, subject, or class to narrow the resource list.',
      'Use the class and subject filters to show resources for a particular teaching group.',
      'Preview supported files in the portal, or use Download to open a resource in a compatible application.',
      'If upload controls are available to your role, add a title and topic, choose its class and subject, and upload the file.',
      'Check the resource’s publication status before expecting learners to see it.',
    ],
    tip: 'Use only school-approved storage and learning materials when uploading files.',
  },
  {
    key: 'curriculum',
    title: 'Curriculum intelligence',
    module: 'module_learning',
    permission: 'learning',
    introduction: 'Use Curriculum intelligence to process curriculum documents, review extracted topics and objectives, and maintain the school’s curriculum record.',
    steps: [
      'Open the upload workspace and add a curriculum source document with its title, curriculum type, syllabus code, and year groups.',
      'Save the upload and follow its status in Upload history; continue a draft or retry processing when those actions are available.',
      'Open a document in Review to inspect its extracted topics, objectives, and source-page references.',
      'Correct missing information with the manual topic or objective controls and record review decisions for the extracted units.',
      'Approve a document only after its pending review items have been resolved.',
    ],
    tip: 'Check the source-page references against the original document before approving extracted curriculum content.',
  },
  {
    key: 'assignments',
    title: 'Assignments & homework',
    module: 'module_assignments',
    permission: 'assignments',
    introduction: 'Use Assignments & homework to prepare class work, publish instructions, and review student submissions.',
    steps: [
      'Choose Create assignment and select the class, subject, title, instructions, and any due date shown in the form.',
      'Save a draft while work is still being prepared; publish it when students should be able to see it.',
      'Open a published assignment to review submissions and attached work.',
      'Enter marks or feedback in the submission review controls, save the feedback, and return the work when it is ready.',
      'Use the assignment status to confirm whether it is still a draft, published, or archived.',
    ],
    tip: 'State the expected work and submission method clearly in the assignment instructions.',
  },
  {
    key: 'grades',
    title: 'Grades & results',
    module: 'module_assessment_results',
    permission: 'assessment_results',
    introduction: 'Use Grades & results to enter or review marks for the classes and subjects assigned to you.',
    steps: [
      'Choose the relevant class, subject, and assessment before entering marks.',
      'Check the assessment maximum and student list so each mark is entered against the correct record.',
      'Review missing-mark and outlier checks before saving the class mark entry.',
      'Use the available review or publication controls only when the marks are complete and accurate.',
      'Return to the results view to confirm the saved status.',
    ],
    tip: 'Published results may be visible to students and families; verify the assessment and marks before publishing.',
  },
  {
    key: 'library',
    title: 'Library',
    module: 'module_library',
    permission: 'library',
    introduction: 'Use Library to search the school catalogue and access book information available to your teacher account.',
    steps: [
      'Open Library and search or browse for the title you need.',
      'Open a book record to review its catalogue details and availability.',
      'Use the request or checkout action shown for that title and follow any confirmation message.',
      'Return to the library view to check the status of a request or loan when those details are available.',
    ],
    tip: 'Availability and borrowing actions follow your school’s library settings.',
  },
  {
    key: 'behaviour',
    title: 'Behaviour management',
    permission: 'students',
    introduction: 'Use Behaviour management to record and review student behaviour information within the access granted by your school.',
    steps: [
      'Open Behaviour management and choose the records or reporting section.',
      'Select the student and record type, then provide a factual description and any relevant student perspective.',
      'Record actions taken and follow-up information using the fields provided.',
      'Submit the report and check its status in the record list.',
      'Open a record to review its approved details and follow-up; use sharing or export controls only when authorized.',
    ],
    tip: 'Keep entries factual, respectful, and limited to information needed for the school record.',
  },
  {
    key: 'messaging',
    title: 'Messages',
    module: 'module_messaging',
    permission: 'messaging',
    introduction: 'Use Messages to read school conversations and contact recipients permitted by your school.',
    steps: [
      'Open Messages and use the conversation list or search field to find a thread.',
      'Use the unread filter to focus on conversations that need a response.',
      'Select a conversation to read the messages and any earlier messages available.',
      'Write your reply in the message field and send it to the selected conversation.',
      'Use the new-message controls to choose an available recipient when starting a conversation.',
    ],
    tip: 'Check the selected conversation before sending and do not include passwords in messages.',
  },
  {
    key: 'department-staff',
    title: 'Department staff',
    permission: 'staff',
    hodOnly: true,
    introduction: 'Heads of department can use Department staff to review staff profiles within their assigned department.',
    steps: [
      'Open Department staff from the People navigation group.',
      'Search for a staff member by name, employee ID, or department.',
      'Open a profile to review the staff information visible to your department role.',
      'Use only the edit controls shown for fields your role is allowed to maintain.',
    ],
    tip: 'This section appears only when your teacher profile has a current head-of-department responsibility.',
  },
];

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
    throw new Error('Configure STUDENT_LOGIN_PDF_ENCRYPTION_KEY in Supabase secrets to enable secure teacher login PDF archives.');
  }
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  return crypto.subtle.importKey('raw', digest, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

async function encryptLoginPdf(pdf: Uint8Array, schoolId: string, teacherId: string) {
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({
    name: 'AES-GCM',
    iv: nonce,
    additionalData: new TextEncoder().encode(`${schoolId}:${teacherId}`),
  }, await loginPdfEncryptionKey(), pdf);
  return { nonce: encodeBase64(nonce), ciphertext: new Uint8Array(ciphertext) };
}

async function decryptLoginPdf(ciphertext: Uint8Array, nonce: string, schoolId: string, teacherId: string) {
  return new Uint8Array(await crypto.subtle.decrypt({
    name: 'AES-GCM',
    iv: decodeBase64(nonce),
    additionalData: new TextEncoder().encode(`${schoolId}:${teacherId}`),
  }, await loginPdfEncryptionKey(), ciphertext));
}

function safeFilename(value: string) {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'teacher';
}

async function getAvailableFeatures(adminClient: ReturnType<typeof createClient>, schoolId: string, teacherId: string) {
  const [moduleResult, permissionResult, responsibilityResult] = await Promise.all([
    adminClient.from('school_module_settings')
      .select('module_timetable,module_attendance,module_learning,module_assignments,module_assessment_results,module_library,module_messaging')
      .eq('school_id', schoolId).maybeSingle(),
    adminClient.from('school_role_permission_overrides')
      .select('module_key,allowed')
      .eq('school_id', schoolId).eq('role', 'teacher').eq('action_key', 'access'),
    adminClient.from('teacher_responsibilities')
      .select('responsibility_type')
      .eq('school_id', schoolId).eq('teacher_id', teacherId).eq('responsibility_type', 'head_of_department'),
  ]);
  if (moduleResult.error) throw moduleResult.error;
  if (permissionResult.error) throw permissionResult.error;
  if (responsibilityResult.error) throw responsibilityResult.error;
  if (!moduleResult.data) throw new Error('School feature settings are missing. Ask a school administrator to check the school setup.');

  const modules = moduleResult.data as Record<string, boolean>;
  const deniedPermissions = new Set((permissionResult.data ?? [])
    .filter((permission) => !permission.allowed)
    .map((permission) => permission.module_key));
  const isHod = (responsibilityResult.data ?? []).length > 0;
  return FEATURE_GUIDES
    .filter((feature) => !feature.module || modules[feature.module] !== false)
    .filter((feature) => !feature.permission || !deniedPermissions.has(feature.permission))
    .filter((feature) => !feature.hodOnly || isHod)
    .map(({ key, title, introduction, steps, tip }) => ({ key, title, introduction, steps, tip }));
}

async function writeAudit(
  adminClient: ReturnType<typeof createClient>,
  schoolId: string,
  teacherId: string,
  actorId: string,
  action: string,
  detail: string,
) {
  const { error } = await adminClient.from('teacher_account_audit').insert({
    school_id: schoolId,
    teacher_id: teacherId,
    actor_id: actorId,
    action,
    outcome: 'success',
    detail,
  });
  if (error) throw error;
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
      throw new Error('Teacher account setup service configuration is incomplete.');
    }

    const userClient = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user }, error: authError } = await userClient.auth.getUser(accessToken);
    if (authError || !user) return respond(401, { error: 'Your session is invalid. Sign in again.' });

    const payload = await request.json() as RequestBody;
    const schoolId = typeof payload.schoolId === 'string' ? payload.schoolId.trim() : '';
    const teacherId = typeof payload.teacherId === 'string' ? payload.teacherId.trim() : '';
    const mode = typeof payload.mode === 'string' ? payload.mode : 'provision';
    if (!['provision', 'reset', 'status', 'archive_pdf', 'download_pdf', 'list'].includes(mode)) {
      return respond(400, { error: 'Choose a supported teacher credential operation.' });
    }
    if (!UUID_PATTERN.test(schoolId) || (mode !== 'list' && !UUID_PATTERN.test(teacherId))) {
      return respond(400, { error: 'Choose a valid school and teacher.' });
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
    if (!adminMembership) return respond(403, { error: 'Only a school administrator can manage teacher portal accounts.' });

    if (mode === 'list') {
      const [teacherResult, staffResult, credentialResult] = await Promise.all([
        adminClient.from('teacher_profiles')
          .select('id,first_name,last_name,employee_number,status,employment_status,staff_profile_id')
          .eq('school_id', schoolId).order('last_name').order('first_name').range(0, 999),
        adminClient.from('staff_profiles')
          .select('id,employee_number,employment_status')
          .eq('school_id', schoolId).range(0, 999),
        adminClient.from('teacher_credentials')
          .select('teacher_id,login_identifier,must_change_password,handover_expires_at,login_pdf_storage_path')
          .eq('school_id', schoolId).range(0, 999),
      ]);
      if (teacherResult.error) throw teacherResult.error;
      if (staffResult.error) throw staffResult.error;
      if (credentialResult.error) throw credentialResult.error;
      const staffById = new Map((staffResult.data ?? []).map((staff) => [staff.id, staff]));
      const credentialsByTeacher = new Map((credentialResult.data ?? []).map((credential) => [credential.teacher_id, credential]));
      return respond(200, {
        teachers: (teacherResult.data ?? []).map((teacher) => {
          const staff = teacher.staff_profile_id ? staffById.get(teacher.staff_profile_id) : null;
          const credential = credentialsByTeacher.get(teacher.id);
          return {
            teacherId: teacher.id,
            name: `${teacher.first_name} ${teacher.last_name}`.trim(),
            employeeNumber: staff?.employee_number || teacher.employee_number || '',
            active: teacher.status === 'active'
              && teacher.employment_status === 'active'
              && (!staff || staff.employment_status === 'active'),
            hasCredentials: Boolean(credential),
            loginIdentifier: credential?.login_identifier ?? null,
            mustChangePassword: credential?.must_change_password ?? null,
            handoverExpiresAt: credential?.handover_expires_at ?? null,
            hasArchivedPdf: Boolean(credential?.login_pdf_storage_path),
          };
        }),
      });
    }

    if (mode === 'status') {
      const { data: credential, error: credentialError } = await adminClient.from('teacher_credentials')
        .select('login_identifier,must_change_password,handover_expires_at,login_pdf_storage_path')
        .eq('school_id', schoolId).eq('teacher_id', teacherId).maybeSingle();
      if (credentialError) throw credentialError;
      return respond(200, {
        hasCredentials: Boolean(credential),
        loginIdentifier: credential?.login_identifier ?? null,
        mustChangePassword: credential?.must_change_password ?? null,
        handoverExpiresAt: credential?.handover_expires_at ?? null,
        hasArchivedPdf: Boolean(credential?.login_pdf_storage_path),
      });
    }

    if (mode === 'archive_pdf' || mode === 'download_pdf') {
      const { data: credential, error: credentialError } = await adminClient.from('teacher_credentials')
        .select('profile_id,login_identifier,login_pdf_storage_path,login_pdf_nonce')
        .eq('school_id', schoolId).eq('teacher_id', teacherId).maybeSingle();
      if (credentialError) throw credentialError;
      if (!credential) return respond(404, { error: 'No teacher portal credential was found for this school.' });

      if (mode === 'archive_pdf') {
        if (typeof payload.pdfBase64 !== 'string' || payload.pdfBase64.length > 7_000_000) {
          return respond(400, { error: 'The teacher login PDF is missing or exceeds the archive size limit.' });
        }
        let pdf: Uint8Array;
        try {
          pdf = decodeBase64(payload.pdfBase64);
        } catch {
          return respond(400, { error: 'The teacher login PDF archive data is invalid.' });
        }
        if (pdf.length < 5 || pdf.length > 5 * 1024 * 1024 - 16 || new TextDecoder().decode(pdf.slice(0, 5)) !== '%PDF-') {
          return respond(400, { error: 'The teacher login PDF is invalid or exceeds the archive size limit.' });
        }

        const encrypted = await encryptLoginPdf(pdf, schoolId, teacherId);
        const storagePath = `${schoolId}/${teacherId}/${crypto.randomUUID()}.enc`;
        const { error: uploadError } = await adminClient.storage.from(LOGIN_PDF_BUCKET)
          .upload(storagePath, encrypted.ciphertext, { contentType: 'application/octet-stream', upsert: false });
        if (uploadError) throw uploadError;

        const { error: updateError } = await adminClient.from('teacher_credentials')
          .update({
            login_pdf_storage_path: storagePath,
            login_pdf_nonce: encrypted.nonce,
            updated_at: new Date().toISOString(),
          })
          .eq('school_id', schoolId).eq('teacher_id', teacherId);
        if (updateError) {
          const { error: cleanupError } = await adminClient.storage.from(LOGIN_PDF_BUCKET).remove([storagePath]);
          if (cleanupError) console.error('Could not remove an unreferenced encrypted teacher login PDF archive.', cleanupError);
          throw updateError;
        }
        if (credential.login_pdf_storage_path) {
          const { error: previousArchiveError } = await adminClient.storage.from(LOGIN_PDF_BUCKET)
            .remove([credential.login_pdf_storage_path]);
          if (previousArchiveError) console.error('Could not remove a replaced encrypted teacher login PDF archive.', previousArchiveError);
        }
        await writeAudit(adminClient, schoolId, teacherId, user.id, 'pdf_generated',
          'An authorized administrator created an encrypted teacher login PDF archive.');
        return respond(200, { archived: true });
      }

      if (!credential.login_pdf_storage_path || !credential.login_pdf_nonce
        || !credential.login_pdf_storage_path.startsWith(`${schoolId}/${teacherId}/`)) {
        return respond(404, { error: 'No archived PDF is available for this teacher. Generate new credentials to create a login document.' });
      }
      const { data: archivedFile, error: downloadError } = await adminClient.storage.from(LOGIN_PDF_BUCKET)
        .download(credential.login_pdf_storage_path);
      if (downloadError) throw downloadError;
      const pdf = await decryptLoginPdf(new Uint8Array(await archivedFile.arrayBuffer()), credential.login_pdf_nonce, schoolId, teacherId);
      if (new TextDecoder().decode(pdf.slice(0, 5)) !== '%PDF-') {
        throw new Error('The archived teacher login PDF is invalid.');
      }
      const { data: teacher, error: teacherError } = await adminClient.from('teacher_profiles')
        .select('first_name,last_name,employee_number')
        .eq('school_id', schoolId).eq('id', teacherId).single();
      if (teacherError) throw teacherError;
      await writeAudit(adminClient, schoolId, teacherId, user.id, 'pdf_generated',
        'An authorized administrator downloaded an archived teacher login PDF.');
      return respond(200, {
        pdfBase64: encodeBase64(pdf),
        filename: `teacher-login-information-${safeFilename(`${teacher.first_name} ${teacher.last_name}`)}-${safeFilename(teacher.employee_number ?? '')}.pdf`,
      });
    }

    const { data: maintenance, error: maintenanceError } = await adminClient.rpc('platform_maintenance_status', {
      target_school: schoolId,
      target_module: 'staff',
    });
    if (maintenanceError) throw maintenanceError;
    if (maintenance?.active) return respond(423, { error: 'Teacher account setup is paused during staff-record maintenance.' });

    const { data: teacher, error: teacherError } = await adminClient.from('teacher_profiles')
      .select('id,profile_id,staff_profile_id,first_name,last_name,employee_number,status,employment_status')
      .eq('school_id', schoolId).eq('id', teacherId).single();
    if (teacherError) throw teacherError;
    if (teacher.status !== 'active' || teacher.employment_status !== 'active') {
      return respond(409, { error: 'Teacher credentials can only be issued to an active teacher.' });
    }

    const { data: staffProfile, error: staffError } = teacher.staff_profile_id
      ? await adminClient.from('staff_profiles')
        .select('employee_number,employment_status')
        .eq('school_id', schoolId).eq('id', teacher.staff_profile_id).maybeSingle()
      : { data: null, error: null };
    if (staffError) throw staffError;
    if (staffProfile && staffProfile.employment_status !== 'active') {
      return respond(409, { error: 'Teacher credentials can only be issued to an active staff profile.' });
    }
    const employeeNumber = staffProfile?.employee_number || teacher.employee_number || '';
    if (!employeeNumber.trim() || !teacher.first_name.trim()) {
      return respond(409, { error: 'Add a teacher ID number and first name before generating credentials.' });
    }

    const { data: setup, error: setupError } = await adminClient.from('student_credential_setup')
      .select('login_domain,temporary_password_expiry_hours')
      .eq('school_id', schoolId).maybeSingle();
    if (setupError) throw setupError;
    const loginDomain = typeof setup?.login_domain === 'string' ? setup.login_domain : '';
    if (!loginDomain) return respond(409, { error: 'Configure the school login domain in School Settings before generating teacher credentials.' });
    const loginIdentifier = generateTeacherLoginIdentifier(employeeNumber, teacher.first_name, loginDomain);
    const expiryHours = setup?.temporary_password_expiry_hours ?? 72;
    const expiresAt = new Date(Date.now() + expiryHours * 60 * 60 * 1000).toISOString();
    const temporaryPassword = generateTemporaryPassword();
    const fullName = `${teacher.first_name} ${teacher.last_name}`.trim();
    const { data: school, error: schoolError } = await adminClient.from('schools')
      .select('name,contact_email,contact_phone,address,website,primary_color,logo_path,timezone')
      .eq('id', schoolId).single();
    if (schoolError) throw schoolError;
    const features = await getAvailableFeatures(adminClient, schoolId, teacherId);
    const { data: existing, error: existingError } = await adminClient.from('teacher_credentials')
      .select('profile_id,login_identifier,login_pdf_storage_path')
      .eq('school_id', schoolId).eq('teacher_id', teacherId).maybeSingle();
    if (existingError) throw existingError;
    if (mode === 'provision' && existing) {
      return respond(409, { error: 'This teacher already has generated portal credentials. Refresh the profile before issuing a password reset.' });
    }
    if (mode === 'reset' && !existing) {
      return respond(409, { error: 'No generated teacher portal account exists to reset. Refresh the profile and generate credentials first.' });
    }

    const { data: identifierOwner, error: identifierError } = await adminClient.from('profiles')
      .select('id').eq('email', loginIdentifier).maybeSingle();
    if (identifierError) throw identifierError;
    if (identifierOwner && identifierOwner.id !== existing?.profile_id) {
      return respond(409, { error: 'The generated teacher login ID is already in use. Update the teacher ID number or ask the school administrator to resolve the duplicate.' });
    }

    let profileId = existing?.profile_id ?? '';
    let createdUserId = '';
    let membershipCreated = false;
    try {
      if (existing) {
        const { error: resetError } = await adminClient.auth.admin.updateUserById(existing.profile_id, {
          email: loginIdentifier,
          password: temporaryPassword,
          email_confirm: true,
          user_metadata: { full_name: fullName, teacher_portal: true, teacher_id: teacherId, school_id: schoolId },
        });
        if (resetError) throw resetError;
        profileId = existing.profile_id;
        if (existing.login_identifier !== loginIdentifier) {
          const { error: profileEmailError } = await adminClient.from('profiles')
            .update({ email: loginIdentifier, full_name: fullName }).eq('id', profileId);
          if (profileEmailError) throw profileEmailError;
        }
      } else {
        const { data: createdAuth, error: createError } = await adminClient.auth.admin.createUser({
          email: loginIdentifier,
          password: temporaryPassword,
          email_confirm: true,
          user_metadata: { full_name: fullName, teacher_portal: true, teacher_id: teacherId, school_id: schoolId },
        });
        if (createError) throw createError;
        if (!createdAuth.user) throw new Error('The authentication provider did not return the created teacher account.');
        profileId = createdAuth.user.id;
        createdUserId = profileId;
      }

      const { error: membershipInsertError } = await adminClient.from('school_memberships')
        .upsert({ school_id: schoolId, profile_id: profileId, role: 'teacher' }, { onConflict: 'school_id,profile_id' });
      if (membershipInsertError) throw membershipInsertError;
      membershipCreated = true;

      const { error: teacherUpdateError } = await adminClient.from('teacher_profiles')
        .update({ profile_id: profileId })
        .eq('school_id', schoolId).eq('id', teacherId);
      if (teacherUpdateError) throw teacherUpdateError;

      const { error: credentialError } = await adminClient.from('teacher_credentials')
        .upsert({
          school_id: schoolId,
          teacher_id: teacherId,
          profile_id: profileId,
          login_identifier: loginIdentifier,
          must_change_password: true,
          handover_expires_at: expiresAt,
          last_password_change_at: null,
          login_pdf_storage_path: null,
          login_pdf_nonce: null,
          updated_at: new Date().toISOString(),
        }, { onConflict: 'school_id,teacher_id' });
      if (credentialError) throw credentialError;
    } catch (provisionError) {
      if (createdUserId) {
        if (membershipCreated) {
          const { error: membershipCleanupError } = await adminClient.from('school_memberships')
            .delete().eq('school_id', schoolId).eq('profile_id', createdUserId).eq('role', 'teacher');
          if (membershipCleanupError) console.error('Could not remove a teacher membership after failed provisioning.', membershipCleanupError);
        }
        const { error: userCleanupError } = await adminClient.auth.admin.deleteUser(createdUserId);
        if (userCleanupError) console.error('Could not remove an unlinked teacher login after failed provisioning.', userCleanupError);
      }
      if (teacher.profile_id !== profileId) {
        const { error: linkCleanupError } = await adminClient.from('teacher_profiles')
          .update({ profile_id: teacher.profile_id })
          .eq('school_id', schoolId).eq('id', teacherId).eq('profile_id', profileId);
        if (linkCleanupError) console.error('Could not restore a teacher profile link after failed provisioning.', linkCleanupError);
      }
      throw provisionError;
    }

    if (existing?.login_pdf_storage_path) {
      const { error: archiveError } = await adminClient.storage.from(LOGIN_PDF_BUCKET)
        .remove([existing.login_pdf_storage_path]);
      if (archiveError) console.error('Could not remove the previous encrypted teacher login PDF archive.', archiveError);
    }
    await writeAudit(adminClient, schoolId, teacherId, user.id,
      mode === 'reset' ? 'password_reset' : 'account_created',
      mode === 'reset'
        ? 'An administrator reset the generated teacher portal temporary password.'
        : 'An administrator created a separate teacher portal account and school membership.');

    return respond(200, {
      teacherId,
      name: fullName,
      employeeNumber,
      loginIdentifier,
      temporaryPassword,
      expiresAt,
      loginDomain,
      school,
      features,
    });
  } catch (error) {
    return respond(500, {
      error: error instanceof Error ? error.message : 'Teacher account setup could not be completed.',
    });
  }
});
