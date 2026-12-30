create or replace function public.get_campus_wrapped_2026(
  target_school uuid,
  owner_authorized_override boolean
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  period_start timestamptz := '2026-01-01T00:00:00Z'::timestamptz;
  period_end timestamptz := '2027-01-01T00:00:00Z'::timestamptz;
  previous_start timestamptz := '2025-01-01T00:00:00Z'::timestamptz;
  previous_end timestamptz := '2026-01-01T00:00:00Z'::timestamptz;
begin
  if target_school is null and owner_authorized_override then
    return jsonb_build_object(
      'role', 'system_owner',
      'period', jsonb_build_object('start', '2026-01-01', 'end', '2026-12-31'),
      'metrics', jsonb_build_object(
        'total_registered_schools', (select count(*) from public.schools),
        'active_schools', (select count(*) from public.schools where platform_status = 'active'),
        'new_registrations_2026', (select count(*) from public.schools where created_at >= period_start and created_at < period_end),
        'registrations_2025', (select count(*) from public.schools where created_at >= previous_start and created_at < previous_end),
        'platform_activity_2026', (select count(*) from public.platform_runtime_performance_events where created_at >= period_start and created_at < period_end),
        'active_users_2026', (select count(distinct profile_id) from public.platform_runtime_performance_events where created_at >= period_start and created_at < period_end),
        'active_sessions_2026', (select count(distinct session_id) from public.platform_runtime_performance_events where created_at >= period_start and created_at < period_end),
        'feature_adoption', (
          select coalesce(jsonb_agg(jsonb_build_object('feature', feature, 'events', event_count) order by event_count desc), '[]'::jsonb)
          from (
            select case
              when split_part(route, '/', 2) in ('academic-planning','timetable','calendar','attendance','classes','subjects','grades-results','learning','courses-lessons','assignments','curriculum-intelligence') then 'Academics & learning'
              when split_part(route, '/', 2) in ('students','parent-access','guardian-contact-verification') then 'Student & family administration'
              when split_part(route, '/', 2) in ('staff','teachers','accounting-staff') then 'Staff management'
              when split_part(route, '/', 2) = 'finance' then 'Finance'
              when split_part(route, '/', 2) = 'library' then 'Library'
              when split_part(route, '/', 2) in ('behaviour','health','visitors') then 'Wellbeing & campus'
              when split_part(route, '/', 2) in ('messaging','family-communications','support') then 'Communication & support'
              when split_part(route, '/', 2) in ('settings','permissions','website-management','admin-workflows','school-data','setup-health','audit-log') then 'School administration'
              else 'Other'
            end feature, count(*) event_count
            from public.platform_runtime_performance_events
            where created_at >= period_start and created_at < period_end and event_type = 'page'
            group by 1
          ) adoption
        ),
        'operational_events_2026', (select count(*) from public.platform_runtime_performance_events where created_at >= period_start and created_at < period_end and event_type in ('request','database'))
      ),
      'insufficient', jsonb_build_object(
        'feature_adoption', (select count(*) = 0 from public.platform_runtime_performance_events where created_at >= period_start and created_at < period_end and event_type = 'page'),
        'platform_activity', (select count(*) = 0 from public.platform_runtime_performance_events where created_at >= period_start and created_at < period_end)
      )
    );
  end if;
  return public.get_campus_wrapped_2026(target_school);
end;
$$;

revoke all on function public.get_campus_wrapped_2026(uuid, boolean) from public, anon;
grant execute on function public.get_campus_wrapped_2026(uuid, boolean) to authenticated;
