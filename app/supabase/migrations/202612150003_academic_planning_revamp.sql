alter table public.academic_subject_combinations
  add column if not exists description text,
  add column if not exists status text not null default 'active'
    check (status in ('active', 'archived')),
  add column if not exists updated_by uuid references public.profiles(id);

create index if not exists academic_subject_combinations_school_status_idx
  on public.academic_subject_combinations(school_id, status, name);

create or replace function public.save_academic_subject_combination_v2(
  target_school uuid,
  target_combination uuid,
  combination_name text,
  combination_description text,
  target_academic_year uuid,
  target_grade_level text,
  target_selection_rule text,
  target_minimum integer,
  target_maximum integer,
  target_status text,
  target_options jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  saved_id uuid;
  option_row record;
  option_count integer;
  option_ids uuid[];
begin
  if not public.can_manage_timetable(target_school) or not public.school_mfa_satisfied(target_school) then
    raise exception 'An authorized academic manager who satisfies the school MFA policy is required.';
  end if;
  if char_length(trim(coalesce(combination_name, ''))) not between 2 and 120
    or char_length(coalesce(combination_description, '')) > 500
    or target_selection_rule not in ('all_required', 'choose_one', 'choose_many')
    or target_status not in ('active', 'archived')
    or target_minimum < 0
    or (target_maximum is not null and target_maximum < target_minimum)
    or (target_selection_rule = 'choose_one' and (target_minimum <> 1 or target_maximum <> 1)) then
    raise exception 'Check the combination name, status, description, and selection limits.';
  end if;
  if target_options is null or jsonb_typeof(target_options) <> 'array'
    or jsonb_array_length(target_options) < 1 or jsonb_array_length(target_options) > 100 then
    raise exception 'Add between 1 and 100 subjects to this combination.';
  end if;
  option_count := jsonb_array_length(target_options);
  if target_maximum is not null and target_maximum > option_count then
    raise exception 'The maximum selections cannot exceed the number of listed subjects.';
  end if;
  if target_selection_rule = 'choose_many' and target_minimum > option_count then
    raise exception 'The minimum selections cannot exceed the number of listed subjects.';
  end if;
  if target_academic_year is not null and not exists (
    select 1 from public.academic_years
    where school_id = target_school and id = target_academic_year
  ) then
    raise exception 'Choose an academic year belonging to this school.';
  end if;

  select array_agg(distinct (entry ->> 'subject_id')::uuid)
  into option_ids
  from jsonb_array_elements(target_options) entry;
  if option_ids is null or cardinality(option_ids) <> option_count then
    raise exception 'A subject can only appear once in a combination.';
  end if;
  if exists (
    select 1
    from unnest(option_ids) option_id
    where not exists (
      select 1 from public.subjects
      where school_id = target_school and id = option_id and status = 'active'
    )
  ) then
    raise exception 'Every option must reference an active subject in this school.';
  end if;

  if target_combination is null then
    insert into public.academic_subject_combinations (
      school_id, academic_year_id, grade_level, name, description, selection_rule,
      minimum_selections, maximum_selections, status, created_by, updated_by
    ) values (
      target_school, target_academic_year, nullif(trim(target_grade_level), ''),
      trim(combination_name), nullif(trim(coalesce(combination_description, '')), ''),
      target_selection_rule, target_minimum, target_maximum, target_status, auth.uid(), auth.uid()
    ) returning id into saved_id;
  else
    update public.academic_subject_combinations
    set academic_year_id = target_academic_year,
        grade_level = nullif(trim(target_grade_level), ''),
        name = trim(combination_name),
        description = nullif(trim(coalesce(combination_description, '')), ''),
        selection_rule = target_selection_rule,
        minimum_selections = target_minimum,
        maximum_selections = target_maximum,
        status = target_status,
        updated_by = auth.uid(),
        updated_at = timezone('utc', now())
    where school_id = target_school and id = target_combination
    returning id into saved_id;
    if saved_id is null then raise exception 'Subject combination not found.'; end if;
  end if;

  delete from public.academic_subject_combination_options
  where school_id = target_school and combination_id = saved_id;
  for option_row in
    select (entry ->> 'subject_id')::uuid as subject_id,
      coalesce((entry ->> 'is_required')::boolean, false) as is_required
    from jsonb_array_elements(target_options) entry
  loop
    insert into public.academic_subject_combination_options (
      school_id, combination_id, subject_id, is_required
    ) values (target_school, saved_id, option_row.subject_id, option_row.is_required);
  end loop;
  return saved_id;
end;
$$;

revoke all on function public.save_academic_subject_combination_v2(uuid, uuid, text, text, uuid, text, text, integer, integer, text, jsonb) from public, anon;
grant execute on function public.save_academic_subject_combination_v2(uuid, uuid, text, text, uuid, text, text, integer, integer, text, jsonb) to authenticated;

create or replace function public.duplicate_academic_subject_combination(
  target_school uuid,
  target_combination uuid,
  new_name text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  source public.academic_subject_combinations%rowtype;
  copied_id uuid;
begin
  if not public.can_manage_timetable(target_school) or not public.school_mfa_satisfied(target_school) then
    raise exception 'An authorized academic manager who satisfies the school MFA policy is required.';
  end if;
  select * into source
  from public.academic_subject_combinations
  where school_id = target_school and id = target_combination;
  if not found then raise exception 'Subject combination not found.'; end if;
  if char_length(trim(coalesce(new_name, ''))) not between 2 and 120 then
    raise exception 'The copied combination needs a name between 2 and 120 characters.';
  end if;

  insert into public.academic_subject_combinations (
    school_id, academic_year_id, grade_level, name, description, selection_rule,
    minimum_selections, maximum_selections, status, created_by, updated_by
  ) values (
    target_school, source.academic_year_id, source.grade_level, trim(new_name),
    source.description, source.selection_rule, source.minimum_selections,
    source.maximum_selections, 'active', auth.uid(), auth.uid()
  ) returning id into copied_id;

  insert into public.academic_subject_combination_options (
    school_id, combination_id, subject_id, is_required
  )
  select target_school, copied_id, subject_id, is_required
  from public.academic_subject_combination_options
  where school_id = target_school and combination_id = target_combination;
  return copied_id;
end;
$$;

revoke all on function public.duplicate_academic_subject_combination(uuid, uuid, text) from public, anon;
grant execute on function public.duplicate_academic_subject_combination(uuid, uuid, text) to authenticated;

create or replace function public.get_academic_planning_summary(
  target_school uuid,
  target_year uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  result jsonb;
begin
  if not public.can_manage_timetable(target_school) then
    raise exception 'An academic manager is required to inspect academic planning.';
  end if;
  select jsonb_build_object(
    'academic_years', (
      select count(*) from public.academic_years
      where school_id = target_school
        and (target_year is null or id = target_year)
    ),
    'classes', (
      select count(*) from public.school_classes
      where school_id = target_school
        and (target_year is null or academic_year_id = target_year)
    ),
    'active_students', (
      select count(*) from public.students student
      join public.school_classes class_record
        on class_record.school_id = student.school_id and class_record.id = student.class_id
      where student.school_id = target_school
        and student.status = 'active'
        and student.merged_into_student_id is null
        and (target_year is null or class_record.academic_year_id = target_year)
    ),
    'active_combinations', (
      select count(*) from public.academic_subject_combinations combination
      where combination.school_id = target_school
        and combination.status = 'active'
        and (target_year is null or combination.academic_year_id is null or combination.academic_year_id = target_year)
    ),
    'unassigned_students', (
      select count(*) from public.students student
      where student.school_id = target_school
        and student.status = 'active'
        and student.merged_into_student_id is null
        and student.class_id is null
    ),
    'conflicts', jsonb_array_length(public.get_academic_structure_conflicts(target_school, target_year))
  ) into result;
  return result;
end;
$$;

revoke all on function public.get_academic_planning_summary(uuid, uuid) from public, anon;
grant execute on function public.get_academic_planning_summary(uuid, uuid) to authenticated;

create or replace function public.get_academic_structure_conflicts(target_school uuid, target_year uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  conflicts jsonb;
begin
  if not public.can_manage_timetable(target_school) then
    raise exception 'An academic manager is required to inspect academic structure.';
  end if;
  select coalesce(jsonb_agg(to_jsonb(issue)), '[]'::jsonb) into conflicts
  from (
    select 'class_capacity'::text as type, 'warning'::text as severity,
      class_record.id as class_id,
      format('%s has %s roster entries for a capacity of %s.', class_record.name, enrolled.count, class_record.capacity) as message
    from public.school_classes class_record
    cross join lateral (
      select count(*)::integer as count
      from public.class_students membership
      where membership.school_id = class_record.school_id and membership.class_id = class_record.id
    ) enrolled
    where class_record.school_id = target_school
      and (target_year is null or class_record.academic_year_id = target_year)
      and class_record.capacity is not null and enrolled.count > class_record.capacity
    union all
    select 'required_subject_unassigned', 'blocker',
      class_record.id,
      format('%s is missing required subject %s from combination %s.', class_record.name, subject.name, combination.name)
    from public.school_classes class_record
    join public.academic_subject_combinations combination
      on combination.school_id = class_record.school_id
      and combination.status = 'active'
      and (combination.academic_year_id is null or combination.academic_year_id = class_record.academic_year_id)
      and (combination.grade_level is null or lower(combination.grade_level) = lower(class_record.grade_level))
    join public.academic_subject_combination_options opt
      on opt.school_id = combination.school_id and opt.combination_id = combination.id
      and (opt.is_required or combination.selection_rule = 'all_required')
    join public.subjects subject
      on subject.school_id = opt.school_id and subject.id = opt.subject_id and subject.status = 'active'
    where class_record.school_id = target_school
      and (target_year is null or class_record.academic_year_id = target_year)
      and not exists (
        select 1 from public.class_subjects assignment
        where assignment.school_id = class_record.school_id and assignment.class_id = class_record.id
          and assignment.subject_id = opt.subject_id
      )
    union all
    select case combination.selection_rule
        when 'choose_one' then 'choice_subject_unavailable'
        else 'insufficient_choice_subjects'
      end,
      'warning',
      class_record.id,
      format('%s has fewer available subjects than combination %s requires.', class_record.name, combination.name)
    from public.school_classes class_record
    join public.academic_subject_combinations combination
      on combination.school_id = class_record.school_id
      and combination.status = 'active'
      and (combination.academic_year_id is null or combination.academic_year_id = class_record.academic_year_id)
      and (combination.grade_level is null or lower(combination.grade_level) = lower(class_record.grade_level))
    where class_record.school_id = target_school
      and (target_year is null or class_record.academic_year_id = target_year)
      and combination.selection_rule in ('choose_one', 'choose_many')
      and combination.minimum_selections > (
        select count(*)
        from public.academic_subject_combination_options opt
        join public.class_subjects assignment
          on assignment.school_id = class_record.school_id
          and assignment.class_id = class_record.id
          and assignment.subject_id = opt.subject_id
        join public.subjects subject
          on subject.school_id = opt.school_id and subject.id = opt.subject_id and subject.status = 'active'
        where opt.school_id = combination.school_id and opt.combination_id = combination.id
      )
  ) issue;
  return conflicts;
end;
$$;

revoke all on function public.get_academic_structure_conflicts(uuid, uuid) from public, anon;
grant execute on function public.get_academic_structure_conflicts(uuid, uuid) to authenticated;

create or replace function public.apply_academic_year_rollover(
  target_school uuid,
  source_year uuid,
  next_name text,
  next_start date,
  next_end date
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  source public.academic_years%rowtype;
  next_year uuid;
  date_offset integer;
  source_class record;
  source_combination record;
  next_class uuid;
  next_combination uuid;
  simulation jsonb;
begin
  if not public.can_manage_timetable(target_school) or not public.school_mfa_satisfied(target_school) then
    raise exception 'An authorized academic manager who satisfies school MFA is required to apply rollover.';
  end if;
  simulation := public.simulate_academic_year_rollover(target_school, source_year, next_name, next_start, next_end);
  if jsonb_array_length(simulation -> 'conflicts') > 0 then
    raise exception 'Resolve rollover conflicts before applying: %', simulation -> 'conflicts';
  end if;
  select * into source
  from public.academic_years
  where school_id = target_school and id = source_year
  for update;
  date_offset := next_start - source.start_date;

  insert into public.academic_years (
    school_id, calendar_id, name, start_date, end_date, is_current
  ) values (target_school, source.calendar_id, trim(next_name), next_start, next_end, false)
  returning id into next_year;

  insert into public.terms (
    school_id, calendar_id, academic_year_id, name, start_date, end_date
  )
  select school_id, calendar_id, next_year, name, start_date + date_offset, end_date + date_offset
  from public.terms
  where school_id = target_school and academic_year_id = source_year;

  for source_class in
    select * from public.school_classes
    where school_id = target_school and academic_year_id = source_year
    order by name
  loop
    insert into public.school_classes (
      school_id, name, grade_level, grade_level_id, capacity, room, calendar_id, academic_year_id
    ) values (
      target_school, source_class.name, source_class.grade_level, source_class.grade_level_id,
      source_class.capacity, source_class.room, source.calendar_id, next_year
    ) returning id into next_class;
    insert into public.class_subjects(school_id, class_id, subject_id)
    select target_school, next_class, subject_id
    from public.class_subjects
    where school_id = target_school and class_id = source_class.id;
    insert into public.teacher_class_assignments(school_id, class_id, teacher_id)
    select target_school, next_class, teacher_id
    from public.teacher_class_assignments
    where school_id = target_school and class_id = source_class.id;
  end loop;

  for source_combination in
    select * from public.academic_subject_combinations
    where school_id = target_school
      and academic_year_id = source_year
      and status = 'active'
    order by name
  loop
    insert into public.academic_subject_combinations (
      school_id, academic_year_id, grade_level, name, description, selection_rule,
      minimum_selections, maximum_selections, status, created_by, updated_by
    ) values (
      target_school, next_year, source_combination.grade_level,
      source_combination.name, source_combination.description,
      source_combination.selection_rule, source_combination.minimum_selections,
      source_combination.maximum_selections, 'active', auth.uid(), auth.uid()
    ) returning id into next_combination;
    insert into public.academic_subject_combination_options (
      school_id, combination_id, subject_id, is_required
    )
    select target_school, next_combination, subject_id, is_required
    from public.academic_subject_combination_options
    where school_id = target_school and combination_id = source_combination.id;
  end loop;
  return next_year;
end;
$$;

revoke all on function public.apply_academic_year_rollover(uuid, uuid, text, date, date) from public, anon;
grant execute on function public.apply_academic_year_rollover(uuid, uuid, text, date, date) to authenticated;
