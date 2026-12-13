create or replace function public.get_timetable_readiness(
  target_school uuid,
  target_calendar uuid default null,
  target_year uuid default null,
  target_pattern uuid default null,
  target_bell_schedule uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_calendar_id uuid;
  v_year_id uuid;
  v_pattern_id uuid;
  v_bell_schedule_id uuid;
  v_bell_cycle_weeks smallint := 1;
  has_calendar boolean := false;
  has_year boolean := false;
  open_pattern_count integer := 0;
  teaching_week_count integer := 0;
  bell_period_count integer := 0;
  class_count integer := 0;
  subject_count integer := 0;
  teacher_count integer := 0;
  class_subject_count integer := 0;
  teacher_subject_count integer := 0;
  teacher_class_count integer := 0;
  manual_ready boolean;
  generation_ready boolean;
begin
  if target_school is null or not public.can_manage_timetable(target_school) then
    raise exception 'Only academic managers can inspect timetable readiness.';
  end if;

  if target_calendar is null then
    select calendar.id into v_calendar_id
    from public.academic_calendars calendar
    where calendar.school_id = target_school
    order by calendar.is_default desc, calendar.name
    limit 1;
  else
    select calendar.id into v_calendar_id
    from public.academic_calendars calendar
    where calendar.school_id = target_school and calendar.id = target_calendar;
    if not found then
      raise exception 'The selected academic calendar does not belong to this school.';
    end if;
  end if;
  has_calendar := v_calendar_id is not null;

  if target_year is null and v_calendar_id is not null then
    select year.id into v_year_id
    from public.academic_years year
    where year.school_id = target_school and year.calendar_id = v_calendar_id
    order by year.is_current desc, year.start_date desc
    limit 1;
  elsif target_year is not null then
    select year.id into v_year_id
    from public.academic_years year
    where year.school_id = target_school
      and year.calendar_id = v_calendar_id
      and year.id = target_year;
    if not found then
      raise exception 'The selected academic year does not belong to this school calendar.';
    end if;
  end if;
  has_year := v_year_id is not null;

  if v_calendar_id is not null then
    if target_pattern is null then
      select pattern.id into v_pattern_id
      from public.academic_calendar_week_patterns pattern
      where pattern.school_id = target_school and pattern.calendar_id = v_calendar_id
      order by (pattern.name = 'Standard') desc, pattern.name
      limit 1;
    else
      select pattern.id into v_pattern_id
      from public.academic_calendar_week_patterns pattern
      where pattern.school_id = target_school
        and pattern.calendar_id = v_calendar_id
        and pattern.id = target_pattern;
      if not found then
        raise exception 'The selected week pattern does not belong to this school calendar.';
      end if;
    end if;
    if target_bell_schedule is not null then
      select bell.id, bell.cycle_weeks into v_bell_schedule_id, v_bell_cycle_weeks
      from public.academic_bell_schedules bell
      where bell.school_id = target_school
        and bell.calendar_id = v_calendar_id
        and bell.week_pattern_id = v_pattern_id
        and bell.id = target_bell_schedule;
      if not found then
        raise exception 'The selected bell schedule does not match this school calendar and week pattern.';
      end if;
    end if;
    select count(*)::integer into open_pattern_count
    from public.academic_calendar_pattern_days day
    where day.school_id = target_school
      and day.calendar_id = v_calendar_id
      and day.pattern_id = v_pattern_id
      and day.is_open;
    select count(*)::integer into bell_period_count
    from public.academic_bell_periods period
    join public.academic_bell_schedules bell
      on bell.school_id = period.school_id and bell.id = period.bell_schedule_id
    where bell.school_id = target_school and bell.id = v_bell_schedule_id;
    select count(*)::integer into class_count
    from public.school_classes school_class
    where school_class.school_id = target_school
      and school_class.calendar_id = v_calendar_id
      and (v_year_id is null or school_class.academic_year_id is null or school_class.academic_year_id = v_year_id);
    if v_year_id is not null then
      select count(*)::integer into teaching_week_count
      from public.academic_calendar_weeks week
      where week.school_id = target_school
        and week.calendar_id = v_calendar_id
        and week.academic_year_id = v_year_id
        and week.pattern_id = v_pattern_id;
    end if;
  end if;

  select count(*)::integer into subject_count
  from public.subjects subject
  where subject.school_id = target_school;
  select count(*)::integer into teacher_count
  from public.teacher_profiles teacher
  where teacher.school_id = target_school and teacher.status = 'active';
  select count(*)::integer into class_subject_count
  from public.class_subjects assignment
  join public.school_classes school_class
    on school_class.school_id = assignment.school_id and school_class.id = assignment.class_id
  where assignment.school_id = target_school
    and (v_calendar_id is null or school_class.calendar_id = v_calendar_id)
    and (v_year_id is null or school_class.academic_year_id is null or school_class.academic_year_id = v_year_id);
  select count(*)::integer into teacher_subject_count
  from public.teacher_subjects assignment
  where assignment.school_id = target_school;
  select count(*)::integer into teacher_class_count
  from public.teacher_class_assignments assignment
  join public.school_classes school_class
    on school_class.school_id = assignment.school_id and school_class.id = assignment.class_id
  where assignment.school_id = target_school
    and (v_calendar_id is null or school_class.calendar_id = v_calendar_id)
    and (v_year_id is null or school_class.academic_year_id is null or school_class.academic_year_id = v_year_id);

  manual_ready := has_calendar and open_pattern_count > 0 and class_count > 0 and subject_count > 0;
  generation_ready := manual_ready and has_year
    and (v_bell_cycle_weeks <> 2 or teaching_week_count > 0)
    and bell_period_count > 0 and teacher_count > 0
    and class_subject_count > 0 and teacher_subject_count > 0;

  return jsonb_build_object(
    'calendar_id', v_calendar_id,
    'academic_year_id', v_year_id,
    'week_pattern_id', v_pattern_id,
    'bell_schedule_id', v_bell_schedule_id,
    'ready_for_manual_planning', manual_ready,
    'ready_for_auto_generation', generation_ready,
    'checks', jsonb_build_array(
      jsonb_build_object('key', 'calendar', 'label', 'Academic calendar', 'status',
        case when has_calendar then 'ready' else 'blocker' end,
        'detail', case when has_calendar then 'A school calendar is available.' else 'Create an academic calendar before planning a timetable.' end),
      jsonb_build_object('key', 'academic_year', 'label', 'Academic year', 'status',
        case when has_year then 'ready' else 'warning' end,
        'detail', case when has_year then 'The selected calendar has an academic year.' else 'Select or create an academic year to scope the timetable and teaching weeks.' end),
      jsonb_build_object('key', 'week_pattern', 'label', 'Operating-day pattern', 'status',
        case when open_pattern_count > 0 then 'ready' else 'blocker' end,
        'detail', case when open_pattern_count > 0 then open_pattern_count::text || ' open teaching day(s) are configured.' else 'Configure the selected week pattern with one or more open teaching days.' end),
      jsonb_build_object('key', 'teaching_weeks', 'label', 'Teaching weeks', 'status',
        case when not has_year then 'warning' when v_bell_cycle_weeks <> 2 or teaching_week_count > 0 then 'ready' else 'warning' end,
        'detail', case when not has_year then 'Select an academic year to check the teaching-week calendar.' when v_bell_cycle_weeks <> 2 then 'The selected bell schedule does not use an A/B cycle.' when teaching_week_count > 0 then teaching_week_count::text || ' teaching week(s) are configured for this pattern.' else 'Teaching weeks are not configured for this pattern; A/B rotation dates will default to cycle week A.' end),
      jsonb_build_object('key', 'bell_periods', 'label', 'Bell schedule', 'status',
        case when bell_period_count > 0 then 'ready' else 'warning' end,
        'detail', case when bell_period_count > 0 then bell_period_count::text || ' bell period(s) are available.' else 'Optional for manual planning; configure bell periods to use guided or automatic generation.' end),
      jsonb_build_object('key', 'classes', 'label', 'Classes', 'status',
        case when class_count > 0 then 'ready' else 'blocker' end,
        'detail', case when class_count > 0 then class_count::text || ' class(es) match this calendar and year.' else 'Create classes for this calendar and academic year.' end),
      jsonb_build_object('key', 'subjects', 'label', 'Subjects', 'status',
        case when subject_count > 0 then 'ready' else 'blocker' end,
        'detail', case when subject_count > 0 then subject_count::text || ' subject(s) are available.' else 'Add subjects before scheduling lessons.' end),
      jsonb_build_object('key', 'teachers', 'label', 'Active teachers', 'status',
        case when teacher_count > 0 then 'ready' else 'warning' end,
        'detail', case when teacher_count > 0 then teacher_count::text || ' active teacher(s) are available.' else 'Add active teacher profiles and assign them to subjects before generating lessons.' end),
      jsonb_build_object('key', 'class_subjects', 'label', 'Class subject assignments', 'status',
        case when class_subject_count > 0 then 'ready' else 'warning' end,
        'detail', case when class_subject_count > 0 then class_subject_count::text || ' class-subject assignment(s) are configured.' else 'Assign subjects to classes for accurate lesson generation.' end),
      jsonb_build_object('key', 'teacher_subjects', 'label', 'Teacher subject assignments', 'status',
        case when teacher_subject_count > 0 then 'ready' else 'warning' end,
        'detail', case when teacher_subject_count > 0 then teacher_subject_count::text || ' teacher-subject assignment(s) are configured.' else 'Assign teachers to subjects before generating lessons.' end),
      jsonb_build_object('key', 'teacher_classes', 'label', 'Teacher class assignments', 'status',
        case when teacher_class_count > 0 then 'ready' else 'warning' end,
        'detail', case when teacher_class_count > 0 then teacher_class_count::text || ' teacher-class assignment(s) are configured.' else 'Teacher-class assignments improve eligibility checks and workload planning.' end)
    )
  );
end;
$$;

revoke all on function public.get_timetable_readiness(uuid, uuid, uuid, uuid, uuid) from public, anon;
grant execute on function public.get_timetable_readiness(uuid, uuid, uuid, uuid, uuid) to authenticated;

notify pgrst, 'reload schema';
