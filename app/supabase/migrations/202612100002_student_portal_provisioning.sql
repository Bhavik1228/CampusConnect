alter table public.schools
  add column if not exists student_portal_login_domain text;

create table if not exists public.student_credential_setup (
  school_id uuid primary key references public.schools(id) on delete cascade,
  login_domain text,
  subdomain text,
  auto_generated boolean not null default false,
  temporary_password_expiry_hours integer not null default 72
    check (temporary_password_expiry_hours between 1 and 720),
  generated_at timestamptz,
  updated_by uuid references public.profiles(id),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint student_credential_setup_login_domain_check
    check (
      login_domain is null
      or (
        char_length(login_domain) between 3 and 253
        and login_domain ~ '^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$'
      )
    )
);

alter table public.student_credential_setup enable row level security;

drop policy if exists "School administrators manage student credential setup"
  on public.student_credential_setup;
create policy "School administrators manage student credential setup"
  on public.student_credential_setup for all to authenticated
  using (public.has_school_role(school_id, array['school_admin']::public.app_role[]))
  with check (public.has_school_role(school_id, array['school_admin']::public.app_role[]));

grant select, insert, update, delete on public.student_credential_setup to authenticated;

create table if not exists public.student_credentials (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  student_id uuid not null,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  login_identifier text not null,
  must_change_password boolean not null default true,
  handover_expires_at timestamptz,
  last_password_change_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (school_id, student_id),
  unique (school_id, login_identifier),
  unique (profile_id),
  foreign key (school_id, student_id)
    references public.students(school_id, id) on delete cascade
);

alter table public.student_credentials enable row level security;

drop policy if exists "Students read own credential status"
  on public.student_credentials;
create policy "Students read own credential status"
  on public.student_credentials for select to authenticated
  using (
    profile_id = auth.uid()
    and public.has_school_role(school_id, array['student']::public.app_role[])
  );

drop policy if exists "School administrators read student credentials"
  on public.student_credentials;
create policy "School administrators read student credentials"
  on public.student_credentials for select to authenticated
  using (public.has_school_role(school_id, array['school_admin']::public.app_role[]));

grant select on public.student_credentials to authenticated;

create table if not exists public.student_account_audit (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  student_id uuid,
  actor_id uuid references public.profiles(id),
  action text not null check (action in (
    'account_created', 'bulk_preview', 'bulk_setup', 'account_skipped',
    'account_failed', 'password_reset', 'password_changed',
    'pdf_generated', 'credential_handover_expired'
  )),
  outcome text not null check (outcome in ('success', 'skipped', 'failed', 'info')),
  detail text not null check (char_length(detail) <= 500),
  created_at timestamptz not null default timezone('utc', now())
);

alter table public.student_account_audit enable row level security;

drop policy if exists "School administrators read student account audit"
  on public.student_account_audit;
create policy "School administrators read student account audit"
  on public.student_account_audit for select to authenticated
  using (public.has_school_role(school_id, array['school_admin']::public.app_role[]));

drop policy if exists "School administrators create student account audit"
  on public.student_account_audit;
create policy "School administrators create student account audit"
  on public.student_account_audit for insert to authenticated
  with check (
    actor_id = auth.uid()
    and public.has_school_role(school_id, array['school_admin']::public.app_role[])
  );

grant select, insert on public.student_account_audit to authenticated;

create or replace function public.get_student_password_change_status(target_school uuid)
returns table(must_change_password boolean, handover_expires_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select credential.must_change_password, credential.handover_expires_at
  from public.student_credentials credential
  where credential.school_id = target_school
    and credential.profile_id = auth.uid();
$$;

revoke all on function public.get_student_password_change_status(uuid) from public, anon;
grant execute on function public.get_student_password_change_status(uuid) to authenticated;

create or replace function public.mark_student_password_changed(target_school uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  credential_row public.student_credentials%rowtype;
begin
  select * into credential_row
  from public.student_credentials
  where school_id = target_school and profile_id = auth.uid()
  for update;
  if not found then
    return true;
  end if;
  update public.student_credentials
  set must_change_password = false,
      handover_expires_at = null,
      last_password_change_at = timezone('utc', now()),
      updated_at = timezone('utc', now())
  where id = credential_row.id;
  insert into public.student_account_audit (
    school_id, student_id, actor_id, action, outcome, detail
  ) values (
    target_school, credential_row.student_id, auth.uid(),
    'password_changed', 'success', 'Student completed the temporary password change.'
  );
  return true;
end;
$$;

revoke all on function public.mark_student_password_changed(uuid) from public, anon;
grant execute on function public.mark_student_password_changed(uuid) to authenticated;

create or replace function public.student_portal_password_changed(target_school uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select not exists (
    select 1
    from public.student_credentials credential
    where credential.school_id = target_school
      and credential.profile_id = auth.uid()
      and credential.must_change_password
  );
$$;

revoke all on function public.student_portal_password_changed(uuid) from public, anon;
grant execute on function public.student_portal_password_changed(uuid) to authenticated;

drop policy if exists "Students must finish password change" on public.students;
create policy "Students must finish password change"
  on public.students as restrictive for select to authenticated
  using (
    not public.has_school_role(school_id, array['student']::public.app_role[])
    or public.student_portal_password_changed(school_id)
  );

drop policy if exists "Students must finish password change" on public.student_private_profiles;
create policy "Students must finish password change"
  on public.student_private_profiles as restrictive for select to authenticated
  using (
    not public.has_school_role(school_id, array['student']::public.app_role[])
    or public.student_portal_password_changed(school_id)
  );

drop policy if exists "Students must finish password change" on public.attendance_records;
create policy "Students must finish password change"
  on public.attendance_records as restrictive for select to authenticated
  using (
    not public.has_school_role(school_id, array['student']::public.app_role[])
    or public.student_portal_password_changed(school_id)
  );

drop policy if exists "Students must finish password change" on public.assignment_submissions;
create policy "Students must finish password change"
  on public.assignment_submissions as restrictive for select to authenticated
  using (
    not public.has_school_role(school_id, array['student']::public.app_role[])
    or public.student_portal_password_changed(school_id)
  );

drop policy if exists "Students must finish password change" on public.learning_assessment_results;
create policy "Students must finish password change"
  on public.learning_assessment_results as restrictive for select to authenticated
  using (
    not public.has_school_role(school_id, array['student']::public.app_role[])
    or public.student_portal_password_changed(school_id)
  );
