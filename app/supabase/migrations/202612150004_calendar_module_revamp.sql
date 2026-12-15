create or replace function public.save_calendar_date(
  target_school uuid,
  target_calendar uuid,
  target_date uuid,
  target_event_date date,
  target_academic_year uuid,
  target_title text,
  target_description text,
  target_date_type text,
  target_lessons_allowed boolean
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  saved_id uuid;
begin
  if not public.can_manage_timetable(target_school) then
    raise exception 'An academic manager is required to manage calendar dates.';
  end if;
  if char_length(trim(coalesce(target_title, ''))) not between 2 and 120
    or target_event_date is null
    or target_date_type not in ('public_holiday', 'closure', 'examination', 'activity', 'special') then
    raise exception 'Enter a valid title, date, and date type.';
  end if;
  if not exists (
    select 1
    from public.academic_calendars calendar
    where calendar.id = target_calendar and calendar.school_id = target_school
  ) then
    raise exception 'Choose a calendar belonging to this school.';
  end if;
  if target_academic_year is not null and not exists (
    select 1
    from public.academic_years year
    where year.id = target_academic_year
      and year.school_id = target_school
      and year.calendar_id = target_calendar
      and target_event_date between year.start_date and year.end_date
  ) then
    raise exception 'The selected academic year does not contain this date.';
  end if;

  if target_date is null then
    insert into public.academic_calendar_dates (
      school_id, calendar_id, academic_year_id, event_date, title,
      description, date_type, lessons_allowed, created_by
    ) values (
      target_school, target_calendar, target_academic_year, target_event_date,
      trim(target_title), nullif(trim(coalesce(target_description, '')), ''),
      target_date_type, target_lessons_allowed, auth.uid()
    )
    returning id into saved_id;
  else
    update public.academic_calendar_dates
    set academic_year_id = target_academic_year,
        event_date = target_event_date,
        title = trim(target_title),
        description = nullif(trim(coalesce(target_description, '')), ''),
        date_type = target_date_type,
        lessons_allowed = target_lessons_allowed,
        updated_at = timezone('utc', now())
    where id = target_date
      and school_id = target_school
      and calendar_id = target_calendar
    returning id into saved_id;
    if saved_id is null then
      raise exception 'Calendar date not found.';
    end if;
  end if;
  return saved_id;
end;
$$;

revoke all on function public.save_calendar_date(uuid, uuid, uuid, date, uuid, text, text, text, boolean) from public, anon;
grant execute on function public.save_calendar_date(uuid, uuid, uuid, date, uuid, text, text, text, boolean) to authenticated;

create or replace function public.get_calendar_module_summary(
  target_school uuid,
  target_calendar uuid,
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
  if not public.is_school_member(target_school) then
    raise exception 'A school member is required to inspect the calendar.';
  end if;
  if not exists (
    select 1
    from public.academic_calendars calendar
    where calendar.id = target_calendar and calendar.school_id = target_school
  ) then
    raise exception 'Calendar not found in this school.';
  end if;

  select jsonb_build_object(
    'academic_years', (
      select count(*) from public.academic_years year
      where year.school_id = target_school and year.calendar_id = target_calendar
    ),
    'terms', (
      select count(*) from public.terms term
      where term.school_id = target_school and term.calendar_id = target_calendar
        and (target_year is null or term.academic_year_id = target_year)
    ),
    'teaching_weeks', (
      select count(*) from public.academic_calendar_weeks week
      where week.school_id = target_school and week.calendar_id = target_calendar
        and (target_year is null or week.academic_year_id = target_year)
    ),
    'calendar_dates', (
      select count(*) from public.academic_calendar_dates calendar_date
      where calendar_date.school_id = target_school and calendar_date.calendar_id = target_calendar
        and (target_year is null or calendar_date.academic_year_id = target_year)
    ),
    'events', (
      select count(*) from public.events event
      where event.school_id = target_school
        and event.starts_at >= timezone('utc', now())
    ),
    'closures', (
      select count(*) from public.academic_calendar_dates calendar_date
      where calendar_date.school_id = target_school
        and calendar_date.calendar_id = target_calendar
        and calendar_date.date_type in ('public_holiday', 'closure')
        and (target_year is null or calendar_date.academic_year_id = target_year)
    )
  ) into result;
  return result;
end;
$$;

revoke all on function public.get_calendar_module_summary(uuid, uuid, uuid) from public, anon;
grant execute on function public.get_calendar_module_summary(uuid, uuid, uuid) to authenticated;

create policy "Academic managers manage events"
  on public.events for all to authenticated
  using (public.can_manage_timetable(school_id))
  with check (public.can_manage_timetable(school_id));
