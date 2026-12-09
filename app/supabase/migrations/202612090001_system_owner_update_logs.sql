create table public.system_update_logs (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 1 and 120),
  message text not null check (char_length(btrim(message)) between 1 and 2000),
  target_role public.app_role not null,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default timezone('utc', now()),
  is_active boolean not null default true
);

create index system_update_logs_active_role_created_idx
  on public.system_update_logs(target_role, created_at desc)
  where is_active;

alter table public.system_update_logs enable row level security;
revoke all on public.system_update_logs from public, anon, authenticated;
grant select on public.system_update_logs to authenticated;
grant all on public.system_update_logs to service_role;

create policy "School members read active updates for their role"
  on public.system_update_logs for select to authenticated
  using (
    is_active
    and exists (
      select 1
      from public.school_memberships membership
      where membership.profile_id = auth.uid()
        and membership.role = target_role
    )
  );

create table public.user_dismissed_update_logs (
  user_id uuid not null references auth.users(id) on delete cascade,
  update_log_id uuid not null references public.system_update_logs(id) on delete cascade,
  dismissed_at timestamptz not null default timezone('utc', now()),
  primary key (user_id, update_log_id)
);

alter table public.user_dismissed_update_logs enable row level security;
revoke all on public.user_dismissed_update_logs from public, anon, authenticated;
grant select, insert on public.user_dismissed_update_logs to authenticated;
grant all on public.user_dismissed_update_logs to service_role;

create policy "Users read their own dismissed updates"
  on public.user_dismissed_update_logs for select to authenticated
  using (user_id = auth.uid());

create policy "Users dismiss active updates for their role"
  on public.user_dismissed_update_logs for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (
      select 1
      from public.system_update_logs update_log
      join public.school_memberships membership
        on membership.profile_id = auth.uid()
       and membership.role = update_log.target_role
      where update_log.id = update_log_id
        and update_log.is_active
    )
  );
