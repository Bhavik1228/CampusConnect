alter table public.subjects
  add column if not exists status text not null default 'active'
    check (status in ('active', 'archived'));

create index if not exists subjects_school_status_name_idx
  on public.subjects(school_id, status, name);

create or replace function public.save_subject_workspace(
  target_subject uuid,
  target_school uuid,
  target_name text,
  target_code text,
  target_description text,
  target_department uuid,
  target_status text,
  target_classes uuid[],
  target_teachers uuid[]
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  saved_subject uuid;
  subject_department uuid;
  can_manage_school boolean;
  can_manage boolean;
begin
  if char_length(trim(coalesce(target_name, ''))) < 2 then
    raise exception 'Subject name must contain at least 2 characters.';
  end if;
  if target_status not in ('active', 'archived') then
    raise exception 'Subject status must be active or archived.';
  end if;

  if target_subject is not null then
    select department_id
    into subject_department
    from public.subjects
    where id = target_subject and school_id = target_school
    for update;
    if not found then
      raise exception 'Subject not found in this school.';
    end if;
  end if;

  select public.can_manage_timetable(target_school)
  into can_manage_school;

  select can_manage_school
    or exists (
      select 1
      from public.teacher_profiles teacher
      join public.teacher_responsibilities responsibility
        on responsibility.school_id = teacher.school_id
       and responsibility.teacher_id = teacher.id
      where teacher.school_id = target_school
        and teacher.profile_id = auth.uid()
        and responsibility.responsibility_type = 'head_of_department'
        and responsibility.department_id is not distinct from coalesce(target_department, subject_department)
    )
  into can_manage;

  if not coalesce(can_manage, false) then
    raise exception 'You are not authorized to manage this subject.';
  end if;
  if target_status = 'archived' and not coalesce(can_manage_school, false) then
    raise exception 'Only academic managers can archive subjects.';
  end if;

  if target_department is not null and not exists (
    select 1
    from public.school_departments department
    where department.id = target_department and department.school_id = target_school
  ) then
    raise exception 'Choose a department belonging to this school.';
  end if;

  if exists (
    select 1
    from unnest(coalesce(target_classes, '{}'::uuid[])) assignment(id)
    where not exists (
      select 1
      from public.school_classes class_record
      where class_record.id = assignment.id and class_record.school_id = target_school
    )
  ) then
    raise exception 'Every assigned class must belong to this school.';
  end if;

  if exists (
    select 1
    from unnest(coalesce(target_teachers, '{}'::uuid[])) assignment(id)
    where not exists (
      select 1
      from public.teacher_profiles teacher
      where teacher.id = assignment.id and teacher.school_id = target_school
    )
  ) then
    raise exception 'Every assigned teacher must belong to this school.';
  end if;

  if target_subject is null then
    insert into public.subjects (
      school_id,
      name,
      code,
      description,
      department_id,
      status
    )
    values (
      target_school,
      trim(target_name),
      nullif(trim(coalesce(target_code, '')), ''),
      nullif(trim(coalesce(target_description, '')), ''),
      target_department,
      target_status
    )
    returning id into saved_subject;
  else
    update public.subjects
    set name = trim(target_name),
        code = nullif(trim(coalesce(target_code, '')), ''),
        description = nullif(trim(coalesce(target_description, '')), ''),
        department_id = target_department,
        status = target_status,
        updated_at = timezone('utc', now())
    where id = target_subject and school_id = target_school
    returning id into saved_subject;
  end if;

  delete from public.class_subjects
  where school_id = target_school and subject_id = saved_subject;
  insert into public.class_subjects (school_id, class_id, subject_id)
  select target_school, assignment.id, saved_subject
  from (select distinct id from unnest(coalesce(target_classes, '{}'::uuid[])) assignment(id)) assignment;

  delete from public.teacher_subjects
  where school_id = target_school and subject_id = saved_subject;
  insert into public.teacher_subjects (school_id, teacher_id, subject_id)
  select target_school, assignment.id, saved_subject
  from (select distinct id from unnest(coalesce(target_teachers, '{}'::uuid[])) assignment(id)) assignment;

  return saved_subject;
end;
$$;

revoke all on function public.save_subject_workspace(uuid, uuid, text, text, text, uuid, text, uuid[], uuid[]) from public;
grant execute on function public.save_subject_workspace(uuid, uuid, text, text, text, uuid, text, uuid[], uuid[]) to authenticated;
