import { requireSupabase } from './supabase';

export type PrerequisiteEntity = 'teacher' | 'class' | 'subject';

export type PrerequisiteRecord = {
  id: string;
  name: string;
  status?: string;
  staff_profile_id?: string | null;
  employee_number?: string;
  department_id?: string | null;
  phone?: string | null;
  job_title?: string;
  employment_status?: string;
  hire_date?: string | null;
  first_name?: string;
  last_name?: string;
  email?: string | null;
  academic_year_id?: string | null;
};

export type CreatePrerequisiteInput =
  | {
    entity: 'teacher';
    schoolId: string;
    firstName: string;
    lastName: string;
    employeeNumber: string;
    email?: string;
    classId?: string;
    subjectId?: string;
    departmentId?: string;
    phone?: string;
    jobTitle?: string;
    employmentStatus?: 'active' | 'on_leave' | 'inactive' | 'terminated';
    hireDate?: string;
    qualifications?: string;
  }
  | {
    entity: 'class';
    schoolId: string;
    name: string;
    gradeLevel?: string;
    calendarId: string;
    academicYearId?: string;
  }
  | {
    entity: 'subject';
    schoolId: string;
    name: string;
    code?: string;
    departmentId?: string;
    classId?: string;
  };

export async function recordPrerequisiteQuickCreateEvent(input: {
  schoolId: string;
  module: 'assignments' | 'timetable';
  entity: PrerequisiteEntity;
  eventType: 'started' | 'completed' | 'failed';
  correlationId: string;
  recordId?: string;
  relatedRecordId?: string;
  outcome?: 'created' | 'selected_existing';
  errorCode?: string;
}) {
  const { error } = await requireSupabase().rpc('record_prerequisite_quick_create_event', {
    target_school: input.schoolId,
    target_module: input.module,
    target_entity: input.entity,
    target_event_type: input.eventType,
    target_correlation_id: input.correlationId,
    target_record_id: input.recordId ?? null,
    target_related_record_id: input.relatedRecordId ?? null,
    target_outcome: input.outcome ?? null,
    target_error_code: input.errorCode ?? null,
  });
  if (error) throw error;
}

export async function createPrerequisiteRecord(input: CreatePrerequisiteInput): Promise<PrerequisiteRecord> {
  const client = requireSupabase();

  if (input.entity === 'teacher') {
    const { data, error } = await client.rpc('create_prerequisite_teacher', {
      target_school: input.schoolId,
      target_first_name: input.firstName.trim(),
      target_last_name: input.lastName.trim(),
      target_email: input.email?.trim() || null,
      target_employee_number: input.employeeNumber.trim(),
      target_class: input.classId || null,
      target_subject: input.subjectId || null,
      target_department: input.departmentId || null,
      target_phone: input.phone?.trim() || null,
      target_job_title: input.jobTitle?.trim() || null,
      target_employment_status: input.employmentStatus ?? 'active',
      target_hire_date: input.hireDate || null,
      target_qualifications: input.qualifications?.trim() || '',
    }).single();
    if (error) throw error;
    const teacher = data as Omit<PrerequisiteRecord, 'name'>;
    return { ...teacher, name: `${teacher.first_name} ${teacher.last_name}` };
  }

  if (input.entity === 'class') {
    const { data, error } = await client.from('school_classes').insert({
      school_id: input.schoolId,
      name: input.name.trim(),
      grade_level: input.gradeLevel?.trim() || null,
      calendar_id: input.calendarId,
      academic_year_id: input.academicYearId || null,
    }).select('id,name,academic_year_id').single();
    if (error) throw error;
    return data;
  }

  const { data, error } = await client.from('subjects').insert({
    school_id: input.schoolId,
    name: input.name.trim(),
    code: input.code?.trim() || null,
    department_id: input.departmentId || null,
  }).select('id,name').single();
  if (error) throw error;

  if (input.classId) {
    const { error: classSubjectError } = await client.from('class_subjects').insert({
      school_id: input.schoolId,
      class_id: input.classId,
      subject_id: data.id,
    });
    if (classSubjectError) {
      const { error: cleanupError } = await client.from('subjects')
        .delete().eq('school_id', input.schoolId).eq('id', data.id);
      if (cleanupError) {
        throw new Error(`The subject was created, but class eligibility could not be configured and cleanup could not be completed: ${cleanupError.message}`);
      }
      throw classSubjectError;
    }
  }

  return data;
}

export async function findPrerequisiteDuplicates(input: CreatePrerequisiteInput): Promise<PrerequisiteRecord[]> {
  const client = requireSupabase();

  if (input.entity === 'teacher') {
    const { data: employeeMatches, error: employeeError } = await client.from('teacher_profiles')
      .select('id,profile_id,staff_profile_id,first_name,last_name,email,status,employee_number')
      .eq('school_id', input.schoolId)
      .eq('employee_number', input.employeeNumber.trim())
      .limit(5);
    if (employeeError) throw employeeError;
    if (employeeMatches?.length) {
      return employeeMatches.map((teacher) => ({ ...teacher, name: `${teacher.first_name} ${teacher.last_name}` }));
    }
    const { data, error } = await client.from('teacher_profiles')
      .select('id,profile_id,staff_profile_id,first_name,last_name,email,status')
      .eq('school_id', input.schoolId)
      .ilike('first_name', input.firstName.trim())
      .ilike('last_name', input.lastName.trim())
      .limit(5);
    if (error) throw error;
    return (data ?? []).map((teacher) => ({ ...teacher, name: `${teacher.first_name} ${teacher.last_name}` }));
  }

  if (input.entity === 'class') {
    let query = client.from('school_classes').select('id,name,academic_year_id')
      .eq('school_id', input.schoolId)
      .ilike('name', input.name.trim());
    query = input.academicYearId
      ? query.eq('academic_year_id', input.academicYearId)
      : query.is('academic_year_id', null);
    const { data, error } = await query.limit(5);
    if (error) throw error;
    return data ?? [];
  }

  if (input.code?.trim()) {
    const { data, error } = await client.from('subjects').select('id,name')
      .eq('school_id', input.schoolId).ilike('code', input.code.trim()).limit(5);
    if (error) throw error;
    if (data?.length) return data;
  }

  const { data, error } = await client.from('subjects').select('id,name')
    .eq('school_id', input.schoolId).ilike('name', input.name.trim()).limit(5);
  if (error) throw error;
  return data ?? [];
}

export async function ensurePrerequisiteEligibility(
  entity: PrerequisiteEntity,
  schoolId: string,
  recordId: string,
  classId?: string,
  subjectId?: string,
) {
  const client = requireSupabase();
  if (entity === 'subject' && classId) {
    const { error } = await client.from('class_subjects').upsert({
      school_id: schoolId,
      class_id: classId,
      subject_id: recordId,
    }, { onConflict: 'class_id,subject_id', ignoreDuplicates: true });
    if (error) throw error;
  }
  if (entity === 'teacher' && classId) {
    const { error } = await client.from('teacher_class_assignments').upsert({
      school_id: schoolId,
      teacher_id: recordId,
      class_id: classId,
    }, { onConflict: 'teacher_id,class_id', ignoreDuplicates: true });
    if (error) throw error;
  }
  if (entity === 'teacher' && subjectId) {
    const { error } = await client.from('teacher_subjects').upsert({
      school_id: schoolId,
      teacher_id: recordId,
      subject_id: subjectId,
    }, { onConflict: 'teacher_id,subject_id', ignoreDuplicates: true });
    if (error) throw error;
  }
}
