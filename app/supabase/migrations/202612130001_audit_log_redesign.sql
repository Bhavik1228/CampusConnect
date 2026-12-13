drop policy if exists "Admins read audit logs" on public.audit_logs;
create policy "Authorized school roles read audit logs"
  on public.audit_logs for select to authenticated using (
    public.has_school_role(
      school_id,
      array['school_admin', 'auditor', 'compliance_audit_officer']::public.app_role[]
    )
  );

create or replace function public.list_school_audit_logs(
  target_school uuid,
  action_filter text default null,
  table_filter text default null,
  actor_filter uuid default null,
  search_filter text default null,
  date_from timestamptz default null,
  date_to timestamptz default null,
  page_limit integer default 100,
  page_offset integer default 0
)
returns table (
  id uuid,
  actor_id uuid,
  actor_name text,
  action text,
  target_table text,
  target_id uuid,
  metadata jsonb,
  created_at timestamptz,
  total_count bigint
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with filtered_logs as (
    select
      log.id,
      log.actor_id,
      log.action,
      log.target_table,
      log.target_id,
      log.metadata,
      log.created_at
    from public.audit_logs log
    where log.school_id = target_school
      and public.has_school_role(
        target_school,
        array['school_admin', 'auditor', 'compliance_audit_officer']::public.app_role[]
      )
      and (action_filter is null or action_filter = '' or log.action = action_filter)
      and (table_filter is null or table_filter = '' or log.target_table = table_filter)
      and (actor_filter is null or log.actor_id = actor_filter)
      and (date_from is null or log.created_at >= date_from)
      and (date_to is null or log.created_at < date_to)
      and (
        search_filter is null
        or btrim(search_filter) = ''
        or log.action ilike '%' || btrim(search_filter) || '%'
        or log.target_table ilike '%' || btrim(search_filter) || '%'
        or log.metadata::text ilike '%' || btrim(search_filter) || '%'
        or exists (
          select 1
          from public.profiles profile
          where profile.id = log.actor_id
            and coalesce(profile.full_name, '') ilike '%' || btrim(search_filter) || '%'
        )
        or coalesce(log.target_id::text, '') ilike '%' || btrim(search_filter) || '%'
      )
  ),
  counted_logs as (
    select filtered_logs.*, count(*) over () as result_count
    from filtered_logs
  )
  select
    counted_logs.id,
    counted_logs.actor_id,
    coalesce(profile.full_name, 'System / public'),
    counted_logs.action,
    counted_logs.target_table,
    counted_logs.target_id,
    counted_logs.metadata,
    counted_logs.created_at,
    counted_logs.result_count
  from counted_logs
  left join public.profiles profile on profile.id = counted_logs.actor_id
  order by counted_logs.created_at desc, counted_logs.id desc
  limit greatest(1, least(coalesce(page_limit, 100), 5000))
  offset greatest(coalesce(page_offset, 0), 0);
$$;

revoke all on function public.list_school_audit_logs(
  uuid, text, text, uuid, text, timestamptz, timestamptz, integer, integer
) from public, anon;
grant execute on function public.list_school_audit_logs(
  uuid, text, text, uuid, text, timestamptz, timestamptz, integer, integer
) to authenticated;

create or replace function public.get_school_audit_summary(
  target_school uuid,
  action_filter text default null,
  table_filter text default null,
  actor_filter uuid default null,
  search_filter text default null,
  date_from timestamptz default null,
  date_to timestamptz default null
)
returns table (
  total_count bigint,
  created_count bigint,
  updated_count bigint,
  deleted_count bigint,
  today_count bigint
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    count(*)::bigint,
    count(*) filter (where log.action = 'insert')::bigint,
    count(*) filter (where log.action = 'update')::bigint,
    count(*) filter (where log.action = 'delete')::bigint,
    count(*) filter (where log.created_at >= date_trunc('day', timezone('utc', now())))::bigint
  from public.audit_logs log
  where log.school_id = target_school
    and public.has_school_role(
      target_school,
      array['school_admin', 'auditor', 'compliance_audit_officer']::public.app_role[]
    )
    and (action_filter is null or action_filter = '' or log.action = action_filter)
    and (table_filter is null or table_filter = '' or log.target_table = table_filter)
    and (actor_filter is null or log.actor_id = actor_filter)
    and (date_from is null or log.created_at >= date_from)
    and (date_to is null or log.created_at < date_to)
    and (
      search_filter is null
      or btrim(search_filter) = ''
      or log.action ilike '%' || btrim(search_filter) || '%'
      or log.target_table ilike '%' || btrim(search_filter) || '%'
      or log.metadata::text ilike '%' || btrim(search_filter) || '%'
      or exists (
        select 1
        from public.profiles profile
        where profile.id = log.actor_id
          and coalesce(profile.full_name, '') ilike '%' || btrim(search_filter) || '%'
      )
      or coalesce(log.target_id::text, '') ilike '%' || btrim(search_filter) || '%'
    );
$$;

revoke all on function public.get_school_audit_summary(
  uuid, text, text, uuid, text, timestamptz, timestamptz
) from public, anon;
grant execute on function public.get_school_audit_summary(
  uuid, text, text, uuid, text, timestamptz, timestamptz
) to authenticated;
