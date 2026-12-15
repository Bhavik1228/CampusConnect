create table public.prerequisite_quick_create_events (
  id bigint generated always as identity primary key,
  school_id uuid not null references public.schools(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  module text not null check (module in ('assignments', 'timetable')),
  entity text not null check (entity in ('teacher', 'class', 'subject')),
  event_type text not null check (event_type in ('started', 'completed', 'failed')),
  correlation_id uuid not null,
  record_id uuid,
  related_record_id uuid,
  outcome text check (outcome in ('created', 'selected_existing')),
  error_code text check (error_code is null or char_length(error_code) <= 64),
  occurred_at timestamptz not null default timezone('utc', now()),
  check (
    (event_type = 'started' and record_id is null and related_record_id is null and outcome is null and error_code is null)
    or (event_type = 'completed' and record_id is not null and outcome is not null and error_code is null)
    or (event_type = 'failed' and record_id is null and outcome is null)
  )
);

create index prerequisite_quick_create_events_school_time_idx
  on public.prerequisite_quick_create_events(school_id, occurred_at desc);
create index prerequisite_quick_create_events_correlation_idx
  on public.prerequisite_quick_create_events(correlation_id, occurred_at);

alter table public.prerequisite_quick_create_events enable row level security;
revoke all on public.prerequisite_quick_create_events from public, anon, authenticated;
grant select on public.prerequisite_quick_create_events to authenticated;

create policy "School learning managers read prerequisite quick-create events"
  on public.prerequisite_quick_create_events for select to authenticated
  using (
    public.has_school_role(school_id, array['school_admin', 'academic_coordinator']::public.app_role[])
  );

create or replace function public.record_prerequisite_quick_create_event(
  target_school uuid,
  target_module text,
  target_entity text,
  target_event_type text,
  target_correlation_id uuid,
  target_record_id uuid default null,
  target_related_record_id uuid default null,
  target_outcome text default null,
  target_error_code text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  safe_error_code text;
begin
  if auth.uid() is null
    or target_school is null
    or target_module not in ('assignments', 'timetable')
    or target_entity not in ('teacher', 'class', 'subject')
    or target_event_type not in ('started', 'completed', 'failed')
    or target_correlation_id is null then
    raise exception 'A valid signed-in school action is required.';
  end if;

  if target_entity = 'teacher' then
    if not public.has_school_role(target_school, array['school_admin']::public.app_role[]) then
      raise exception 'Only school administrators can create teacher prerequisites.';
    end if;
  elsif not public.can_manage_timetable(target_school) then
    raise exception 'You are not authorized to create this school prerequisite.';
  end if;

  if target_event_type = 'completed' then
    if target_record_id is null
      or target_outcome is null
      or target_outcome not in ('created', 'selected_existing')
      or target_error_code is not null then
      raise exception 'A completed prerequisite action needs a record and outcome.';
    end if;

    if target_entity = 'teacher' and not exists (
      select 1 from public.teacher_profiles teacher
      where teacher.school_id = target_school and teacher.id = target_record_id
    ) then
      raise exception 'The teacher record does not belong to this school.';
    elsif target_entity = 'class' and not exists (
      select 1 from public.school_classes school_class
      where school_class.school_id = target_school and school_class.id = target_record_id
    ) then
      raise exception 'The class record does not belong to this school.';
    elsif target_entity = 'subject' and not exists (
      select 1 from public.subjects subject
      where subject.school_id = target_school and subject.id = target_record_id
    ) then
      raise exception 'The subject record does not belong to this school.';
    end if;

    if target_entity = 'teacher'
      and target_outcome = 'created'
      and target_related_record_id is null then
      raise exception 'A created teacher record must include its staff profile.';
    end if;
    if target_related_record_id is not null and (
      target_entity <> 'teacher'
      or not exists (
        select 1 from public.teacher_profiles teacher
        where teacher.school_id = target_school
          and teacher.id = target_record_id
          and teacher.staff_profile_id = target_related_record_id
      )
    ) then
      raise exception 'The related staff record does not belong to this teacher.';
    end if;
  elsif target_event_type = 'started' then
    if target_record_id is not null or target_related_record_id is not null
      or target_outcome is not null or target_error_code is not null then
      raise exception 'A started prerequisite action cannot include a result.';
    end if;
  elsif target_record_id is not null or target_related_record_id is not null or target_outcome is not null then
    raise exception 'A failed prerequisite action cannot include a result.';
  end if;

  safe_error_code := left(
    regexp_replace(coalesce(target_error_code, ''), '[^a-zA-Z0-9_-]', '', 'g'),
    64
  );

  insert into public.prerequisite_quick_create_events (
    school_id, user_id, module, entity, event_type, correlation_id,
    record_id, related_record_id, outcome, error_code
  ) values (
    target_school, auth.uid(), target_module, target_entity, target_event_type, target_correlation_id,
    target_record_id, target_related_record_id, target_outcome,
    nullif(safe_error_code, '')
  );
end;
$$;

revoke all on function public.record_prerequisite_quick_create_event(
  uuid, text, text, text, uuid, uuid, uuid, text, text
) from public, anon;
grant execute on function public.record_prerequisite_quick_create_event(
  uuid, text, text, text, uuid, uuid, uuid, text, text
) to authenticated;

create or replace function public.create_prerequisite_teacher(
  target_school uuid,
  target_first_name text,
  target_last_name text,
  target_email text,
  target_employee_number text,
  target_class uuid default null,
  target_subject uuid default null,
  target_department uuid default null,
  target_phone text default null,
  target_job_title text default null,
  target_employment_status text default 'active',
  target_hire_date date default null,
  target_qualifications text default ''
)
returns table (
  id uuid,
  profile_id uuid,
  staff_profile_id uuid,
  first_name text,
  last_name text,
  email text,
  status text,
  employee_number text,
  department_id uuid,
  phone text,
  job_title text,
  employment_status text,
  hire_date date
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  created_staff_id uuid;
  created_teacher_id uuid;
  normalized_email text;
begin
  if auth.uid() is null
    or target_school is null
    or not public.has_school_role(target_school, array['school_admin']::public.app_role[]) then
    raise exception 'Only school administrators can create teacher prerequisites.';
  end if;
  if char_length(trim(coalesce(target_first_name, ''))) not between 1 and 80
    or char_length(trim(coalesce(target_last_name, ''))) not between 1 and 80
    or char_length(trim(coalesce(target_employee_number, ''))) not between 1 and 40 then
    raise exception 'Enter a first name, last name, and employee number within the allowed length.';
  end if;
  if char_length(coalesce(target_phone, '')) > 40
    or char_length(coalesce(target_job_title, '')) > 100
    or char_length(coalesce(target_qualifications, '')) > 2000
    or coalesce(target_employment_status, '') not in ('active', 'on_leave', 'inactive', 'terminated') then
    raise exception 'One or more teacher profile fields are invalid.';
  end if;

  normalized_email := nullif(trim(coalesce(target_email, '')), '');
  if normalized_email is not null
    and (char_length(normalized_email) > 254 or normalized_email !~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$') then
    raise exception 'Enter a valid work email address.';
  end if;
  if target_class is not null and not exists (
    select 1 from public.school_classes school_class
    where school_class.school_id = target_school and school_class.id = target_class
  ) then
    raise exception 'The selected class does not belong to this school.';
  end if;
  if target_subject is not null and not exists (
    select 1 from public.subjects subject
    where subject.school_id = target_school and subject.id = target_subject
  ) then
    raise exception 'The selected subject does not belong to this school.';
  end if;
  if target_department is not null and not exists (
    select 1 from public.school_departments department
    where department.school_id = target_school and department.id = target_department
  ) then
    raise exception 'The selected department does not belong to this school.';
  end if;

  insert into public.staff_profiles (
    school_id, department_id, employee_number, first_name, last_name, email, phone,
    job_title, employment_status, hire_date
  ) values (
    target_school, target_department, trim(target_employee_number), trim(target_first_name),
    trim(target_last_name), normalized_email, nullif(trim(coalesce(target_phone, '')), ''),
    coalesce(nullif(trim(coalesce(target_job_title, '')), ''), 'Teacher'),
    target_employment_status, target_hire_date
  ) returning staff_profiles.id into created_staff_id;

  insert into public.teacher_profiles (
    school_id, staff_profile_id, first_name, last_name, email, employee_number, status,
    employment_status, qualifications
  ) values (
    target_school, created_staff_id, trim(target_first_name), trim(target_last_name),
    normalized_email, trim(target_employee_number),
    case when target_employment_status = 'active' then 'active'::public.person_status else 'inactive'::public.person_status end,
    target_employment_status, coalesce(target_qualifications, '')
  ) returning teacher_profiles.id into created_teacher_id;

  if target_class is not null then
    insert into public.teacher_class_assignments (school_id, teacher_id, class_id)
    values (target_school, created_teacher_id, target_class);
  end if;
  if target_subject is not null then
    insert into public.teacher_subjects (school_id, teacher_id, subject_id)
    values (target_school, created_teacher_id, target_subject);
  end if;

  return query
    select teacher.id, teacher.profile_id, teacher.staff_profile_id, teacher.first_name,
      teacher.last_name, teacher.email, teacher.status::text, staff.employee_number,
      staff.department_id, staff.phone, staff.job_title, staff.employment_status, staff.hire_date
    from public.teacher_profiles teacher
    join public.staff_profiles staff
      on staff.school_id = teacher.school_id and staff.id = teacher.staff_profile_id
    where teacher.school_id = target_school and teacher.id = created_teacher_id;
end;
$$;

revoke all on function public.create_prerequisite_teacher(
  uuid, text, text, text, text, uuid, uuid, uuid, text, text, text, date, text
) from public, anon;
grant execute on function public.create_prerequisite_teacher(
  uuid, text, text, text, text, uuid, uuid, uuid, text, text, text, date, text
) to authenticated;
