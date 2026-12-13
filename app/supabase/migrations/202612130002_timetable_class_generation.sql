create or replace function public.generate_timetable_class(
  target_schedule uuid,
  target_class uuid,
  generated_entries jsonb
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  target_school uuid;
  schedule_status text;
  schedule_calendar uuid;
  schedule_year uuid;
  schedule_cycle_weeks smallint;
  class_name text;
  inserted_count integer;
begin
  if target_schedule is null or target_class is null
      or generated_entries is null
      or jsonb_typeof(generated_entries) <> 'array'
      or jsonb_array_length(generated_entries) > 2000 then
    raise exception 'Choose a class and provide at most 2000 generated timetable periods.';
  end if;

  select schedule.school_id, schedule.status, schedule.calendar_id,
      schedule.academic_year_id, schedule.cycle_weeks
    into target_school, schedule_status, schedule_calendar,
      schedule_year, schedule_cycle_weeks
    from public.timetable_schedules schedule
    where schedule.id = target_schedule
    for update;

  if not found or not public.can_manage_timetable(target_school) then
    raise exception 'You are not authorized to generate this timetable.';
  end if;
  if schedule_status <> 'draft' then
    raise exception 'Only draft timetables can be regenerated.';
  end if;

  select school_class.name into class_name
  from public.school_classes school_class
  where school_class.school_id = target_school
    and school_class.id = target_class
    and school_class.calendar_id = schedule_calendar
    and (
      schedule_year is null
      or school_class.academic_year_id is null
      or school_class.academic_year_id = schedule_year
    );
  if not found then
    raise exception 'The selected class does not belong to this timetable calendar and academic year.';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(generated_entries) as entry(
      entry_type text, class_id uuid, subject_id uuid, teacher_id uuid,
      day_of_week smallint, starts_at time, ends_at time, room text,
      label text, cycle_week smallint
    )
    where entry.entry_type not in ('lesson', 'registration', 'break', 'lunch', 'other')
      or entry.day_of_week not between 1 and 7
      or coalesce(entry.cycle_week, 1) not between 1 and schedule_cycle_weeks
      or entry.starts_at is null
      or entry.ends_at is null
      or entry.ends_at <= entry.starts_at
      or (entry.class_id is not null and entry.class_id <> target_class)
      or (
        (entry.entry_type = 'lesson' and (entry.class_id is null or entry.subject_id is null))
        or (entry.entry_type <> 'lesson' and (entry.label is null or char_length(trim(entry.label)) = 0))
      )
  ) then
    raise exception 'The generated class timetable contains an invalid period.';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(generated_entries) as entry(
      class_id uuid, subject_id uuid, teacher_id uuid
    )
    left join public.school_classes school_class
      on school_class.school_id = target_school and school_class.id = entry.class_id
    left join public.subjects subject
      on subject.school_id = target_school and subject.id = entry.subject_id
    left join public.teacher_profiles teacher
      on teacher.school_id = target_school and teacher.id = entry.teacher_id
    where (entry.class_id is not null and school_class.id is null)
       or (entry.subject_id is not null and subject.id is null)
       or (entry.teacher_id is not null and teacher.id is null)
       or (entry.teacher_id is not null and teacher.status is distinct from 'active')
  ) then
    raise exception 'A generated period references an unavailable class, subject, or teacher.';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(generated_entries) as entry(
      subject_id uuid, teacher_id uuid
    )
    where entry.teacher_id is not null
      and not exists (
        select 1 from public.teacher_subjects assignment
        where assignment.school_id = target_school
          and assignment.teacher_id = entry.teacher_id
          and assignment.subject_id = entry.subject_id
      )
  ) then
    raise exception 'A generated lesson assigns a teacher who is not assigned to this subject.';
  end if;

  if exists (
    with generated as (
      select source.ordinality,
        entry.entry_type, entry.day_of_week, entry.starts_at, entry.ends_at,
        entry.class_id, entry.teacher_id, entry.room, entry.cycle_week
      from jsonb_array_elements(generated_entries) with ordinality as source(value, ordinality)
      cross join lateral jsonb_to_record(source.value) as entry(
        entry_type text, day_of_week smallint, starts_at time, ends_at time,
        class_id uuid, teacher_id uuid, room text, cycle_week smallint
      )
    )
    select 1 from generated first_entry
    join generated second_entry on second_entry.ordinality > first_entry.ordinality
    where first_entry.entry_type = 'lesson'
      and second_entry.entry_type = 'lesson'
      and coalesce(first_entry.cycle_week, 1) = coalesce(second_entry.cycle_week, 1)
      and first_entry.day_of_week = second_entry.day_of_week
      and first_entry.starts_at < second_entry.ends_at
      and second_entry.starts_at < first_entry.ends_at
      and (
        first_entry.class_id = second_entry.class_id
        or (first_entry.teacher_id is not null and first_entry.teacher_id = second_entry.teacher_id)
        or (
          nullif(btrim(first_entry.room), '') is not null
          and lower(btrim(first_entry.room)) = lower(btrim(second_entry.room))
        )
      )
  ) then
    raise exception 'The generated class timetable contains overlapping periods.';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(generated_entries) as entry(
      entry_type text, day_of_week smallint, starts_at time, ends_at time,
      class_id uuid, teacher_id uuid, room text, cycle_week smallint
    )
    join public.timetable existing
      on existing.school_id = target_school
      and existing.schedule_id = target_schedule
      and existing.entry_type = 'lesson'
      and existing.class_id <> target_class
      and existing.cycle_week = coalesce(entry.cycle_week, 1)
      and existing.day_of_week = entry.day_of_week
      and existing.starts_at < entry.ends_at
      and entry.starts_at < existing.ends_at
    where entry.entry_type = 'lesson'
      and (
        (entry.teacher_id is not null and entry.teacher_id = existing.teacher_id)
        or (
          nullif(btrim(entry.room), '') is not null
          and lower(btrim(entry.room)) = lower(btrim(existing.room))
        )
      )
  ) then
    raise exception 'The selected class conflicts with another class using the same teacher or room.';
  end if;

  delete from public.timetable
  where school_id = target_school
    and schedule_id = target_schedule
    and class_id = target_class;

  insert into public.timetable (
    school_id, schedule_id, class_id, subject_id, teacher_id,
    day_of_week, starts_at, ends_at, room, entry_type, label,
    cycle_week, bell_period_id
  )
  select
    target_school, target_schedule, entry.class_id, entry.subject_id, entry.teacher_id,
    entry.day_of_week, entry.starts_at, entry.ends_at, nullif(btrim(entry.room), ''),
    entry.entry_type, nullif(btrim(entry.label), ''), coalesce(entry.cycle_week, 1), entry.bell_period_id
  from jsonb_to_recordset(generated_entries) as entry(
    entry_type text, class_id uuid, subject_id uuid, teacher_id uuid,
    day_of_week smallint, starts_at time, ends_at time, room text, label text,
    cycle_week smallint, bell_period_id uuid
  )
  where entry.class_id = target_class;

  get diagnostics inserted_count = row_count;
  insert into public.timetable_schedule_changes (school_id, schedule_id, actor_id, action, summary)
  values (
    target_school, target_schedule, auth.uid(), 'generated',
    'Generated ' || inserted_count || ' timetable periods for ' || class_name || '.'
  );
  return inserted_count;
end;
$$;

revoke all on function public.generate_timetable_class(uuid, uuid, jsonb) from public, anon;
grant execute on function public.generate_timetable_class(uuid, uuid, jsonb) to authenticated;

create or replace function public.validate_timetable_schedule_entry()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  schedule_status text;
  schedule_calendar uuid;
  schedule_year uuid;
  teacher_status text;
begin
  if new.schedule_id is null then
    return new;
  end if;

  select schedule.status, schedule.calendar_id, schedule.academic_year_id
    into schedule_status, schedule_calendar, schedule_year
    from public.timetable_schedules schedule
    where schedule.id = new.schedule_id and schedule.school_id = new.school_id;

  if schedule_status is distinct from 'draft' then
    raise exception 'Only draft timetable periods can be edited.';
  end if;

  if new.entry_type = 'lesson' then
    if not exists (
      select 1 from public.school_classes school_class
      where school_class.school_id = new.school_id
        and school_class.id = new.class_id
        and school_class.calendar_id = schedule_calendar
        and (
          schedule_year is null
          or school_class.academic_year_id is null
          or school_class.academic_year_id = schedule_year
        )
    ) then
      raise exception 'The selected class does not match this timetable calendar and academic year.';
    end if;

    if exists (
      select 1 from public.class_subjects assignment
      where assignment.school_id = new.school_id
        and assignment.class_id = new.class_id
    ) and not exists (
      select 1 from public.class_subjects assignment
      where assignment.school_id = new.school_id
        and assignment.class_id = new.class_id
        and assignment.subject_id = new.subject_id
    ) then
      raise exception 'The selected subject is not assigned to this class.';
    end if;

    if new.teacher_id is not null then
      select teacher.status into teacher_status
      from public.teacher_profiles teacher
      where teacher.school_id = new.school_id and teacher.id = new.teacher_id;

      if teacher_status is distinct from 'active' then
        raise exception 'The selected teacher is not active.';
      end if;

      if not exists (
        select 1 from public.teacher_subjects assignment
        where assignment.school_id = new.school_id
          and assignment.teacher_id = new.teacher_id
          and assignment.subject_id = new.subject_id
      ) then
        raise exception 'The selected teacher is not assigned to this subject.';
      end if;

      if exists (
        select 1 from public.teacher_class_assignments assignment
        where assignment.school_id = new.school_id and assignment.class_id = new.class_id
      ) and not exists (
        select 1 from public.teacher_class_assignments assignment
        where assignment.school_id = new.school_id
          and assignment.class_id = new.class_id
          and assignment.teacher_id = new.teacher_id
      ) then
        raise exception 'The selected teacher is not assigned to this class.';
      end if;
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.validate_timetable_schedule_entry() from public, anon, authenticated;

notify pgrst, 'reload schema';
