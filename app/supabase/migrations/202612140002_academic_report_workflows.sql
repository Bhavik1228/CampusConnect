create or replace function public.prepare_academic_report_document(
  target_school uuid,
  target_student uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  caller_role text;
  document_year integer := extract(year from current_date)::integer;
  sequence_value bigint;
  new_version integer;
  new_reference text;
  new_token text;
  new_document_id uuid := gen_random_uuid();
begin
  if auth.uid() is null then
    raise exception 'Sign in to generate a student academic report.';
  end if;

  select membership.role::text into caller_role
  from public.school_memberships membership
  where membership.school_id = target_school
    and membership.profile_id = auth.uid();

  if caller_role is null or not public.is_school_member(target_school) then
    raise exception 'An active school membership is required.';
  end if;
  if caller_role not in ('school_admin', 'academic_coordinator', 'teacher') then
    raise exception 'Academic report access is required.';
  end if;
  if not exists (
    select 1 from public.students student
    where student.school_id = target_school and student.id = target_student
  ) then
    raise exception 'The requested student record was not found in this school.';
  end if;
  if caller_role = 'teacher' and not exists (
    select 1 from public.students student
    where student.school_id = target_school and student.id = target_student
      and student.class_id is not null
      and public.is_teacher_for_class(target_school, student.class_id)
  ) then
    raise exception 'Teachers can generate reports only for students in their assigned classes.';
  end if;
  if not exists (
    select 1 from public.learning_assessment_results result
    where result.school_id = target_school
      and result.student_id = target_student
      and result.status = 'published'
  ) then
    raise exception 'A student report requires published academic results.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(
    target_school::text || 'academic_report' || target_student::text, 0
  ));

  insert into public.school_document_counters(school_id, document_type, document_year, last_value)
  values (target_school, 'academic_report', document_year, 1)
  on conflict (school_id, document_type, document_year)
  do update set last_value = public.school_document_counters.last_value + 1
  returning last_value into sequence_value;

  select coalesce(max(document.version), 0)::integer + 1 into new_version
  from public.school_documents document
  where document.school_id = target_school
    and document.document_type = 'academic_report'
    and document.source_id = target_student;

  new_reference := 'RPT-' || document_year::text || '-' || lpad(sequence_value::text, 6, '0');
  new_token := encode(extensions.gen_random_bytes(32), 'hex');

  insert into public.school_documents(
    id, school_id, document_type, source_id, document_reference, version,
    object_path, token_hash, created_by
  ) values (
    new_document_id, target_school, 'academic_report', target_student, new_reference, new_version,
    target_school::text || '/' || new_document_id::text || '/' || new_version::text || '.pdf',
    extensions.digest(new_token, 'sha256'), auth.uid()
  );

  return jsonb_build_object(
    'id', new_document_id,
    'reference', new_reference,
    'version', new_version,
    'token', new_token,
    'object_path', target_school::text || '/' || new_document_id::text || '/' || new_version::text || '.pdf'
  );
end;
$$;

revoke all on function public.prepare_academic_report_document(uuid, uuid) from public, anon;
grant execute on function public.prepare_academic_report_document(uuid, uuid) to authenticated;

create or replace function public.guard_academic_report_document_insert()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  caller_role text;
begin
  if new.document_type <> 'academic_report' then
    return new;
  end if;

  if auth.uid() is null or new.created_by is distinct from auth.uid() then
    raise exception 'An authenticated academic report issuer is required.';
  end if;

  select membership.role::text into caller_role
  from public.school_memberships membership
  where membership.school_id = new.school_id
    and membership.profile_id = auth.uid();

  if caller_role not in ('school_admin', 'academic_coordinator', 'teacher')
    or not public.is_school_member(new.school_id) then
    raise exception 'Academic report access is required.';
  end if;
  if not exists (
    select 1 from public.students student
    where student.school_id = new.school_id and student.id = new.source_id
  ) then
    raise exception 'The requested student record was not found in this school.';
  end if;
  if caller_role = 'teacher' and not exists (
    select 1 from public.students student
    where student.school_id = new.school_id and student.id = new.source_id
      and student.class_id is not null
      and public.is_teacher_for_class(new.school_id, student.class_id)
  ) then
    raise exception 'Teachers can generate reports only for students in their assigned classes.';
  end if;
  if not exists (
    select 1 from public.learning_assessment_results result
    where result.school_id = new.school_id
      and result.student_id = new.source_id
      and result.status = 'published'
  ) then
    raise exception 'A student report requires published academic results.';
  end if;

  return new;
end;
$$;

revoke all on function public.guard_academic_report_document_insert() from public, anon, authenticated;

drop trigger if exists school_documents_academic_report_guard on public.school_documents;
create trigger school_documents_academic_report_guard
  before insert on public.school_documents
  for each row execute function public.guard_academic_report_document_insert();

create or replace function public.list_academic_report_documents(
  target_school uuid,
  target_search text default '',
  target_student uuid default null,
  target_offset integer default 0,
  target_limit integer default 20
)
returns table (
  id uuid,
  student_id uuid,
  student_name text,
  student_number text,
  document_reference text,
  version integer,
  status text,
  issued_at timestamptz,
  created_at timestamptz,
  object_path text,
  total_count bigint
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  caller_role text;
  safe_limit integer := least(greatest(coalesce(target_limit, 20), 1), 100);
  safe_offset integer := greatest(coalesce(target_offset, 0), 0);
  safe_search text := left(btrim(coalesce(target_search, '')), 80);
begin
  if auth.uid() is null then
    raise exception 'Sign in to view academic report history.';
  end if;

  select membership.role::text into caller_role
  from public.school_memberships membership
  where membership.school_id = target_school
    and membership.profile_id = auth.uid();

  if caller_role not in ('school_admin', 'academic_coordinator', 'teacher')
    or not public.is_school_member(target_school) then
    raise exception 'Academic report history access is unavailable.';
  end if;

  return query
  select document.id,
    student.id,
    concat_ws(' ', nullif(trim(student.first_name), ''), nullif(trim(student.last_name), '')),
    student.student_number,
    document.document_reference,
    document.version,
    document.status,
    document.issued_at,
    document.created_at,
    document.object_path,
    count(*) over ()
  from public.school_documents document
  join public.students student
    on student.school_id = document.school_id and student.id = document.source_id
  where document.school_id = target_school
    and document.document_type = 'academic_report'
    and document.status in ('issued', 'superseded')
    and (target_student is null or student.id = target_student)
    and (
      safe_search = ''
      or student.first_name ilike '%' || safe_search || '%'
      or student.last_name ilike '%' || safe_search || '%'
      or student.student_number ilike '%' || safe_search || '%'
      or document.document_reference ilike '%' || safe_search || '%'
    )
    and public.can_access_school_document(document.school_id, document.id)
  order by document.created_at desc, document.id desc
  offset safe_offset
  limit safe_limit;
end;
$$;

revoke all on function public.list_academic_report_documents(uuid, text, uuid, integer, integer) from public, anon;
grant execute on function public.list_academic_report_documents(uuid, text, uuid, integer, integer) to authenticated;
