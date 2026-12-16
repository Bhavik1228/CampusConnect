create table public.teacher_credentials (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  teacher_id uuid not null,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  login_identifier text not null,
  must_change_password boolean not null default true,
  handover_expires_at timestamptz,
  last_password_change_at timestamptz,
  login_pdf_storage_path text,
  login_pdf_nonce text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (school_id, teacher_id),
  unique (school_id, login_identifier),
  unique (profile_id),
  foreign key (school_id, teacher_id)
    references public.teacher_profiles(school_id, id) on delete cascade,
  constraint teacher_credentials_pdf_archive_check
    check (
      (login_pdf_storage_path is null and login_pdf_nonce is null)
      or (login_pdf_storage_path is not null and login_pdf_nonce is not null)
    )
);

alter table public.teacher_credentials enable row level security;

create policy "Teachers read own credential status"
  on public.teacher_credentials for select to authenticated
  using (
    profile_id = auth.uid()
    and public.has_school_role(school_id, array['teacher']::public.app_role[])
  );

create policy "School administrators read teacher credentials"
  on public.teacher_credentials for select to authenticated
  using (public.has_school_role(school_id, array['school_admin']::public.app_role[]));

grant select on public.teacher_credentials to authenticated;

create table public.teacher_account_audit (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  teacher_id uuid,
  actor_id uuid references public.profiles(id),
  action text not null check (action in (
    'account_created', 'password_reset', 'password_changed',
    'pdf_generated', 'account_failed'
  )),
  outcome text not null check (outcome in ('success', 'failed', 'info')),
  detail text not null check (char_length(detail) <= 500),
  created_at timestamptz not null default timezone('utc', now())
);

alter table public.teacher_account_audit enable row level security;

create policy "School administrators read teacher account audit"
  on public.teacher_account_audit for select to authenticated
  using (public.has_school_role(school_id, array['school_admin']::public.app_role[]));

grant select on public.teacher_account_audit to authenticated;

create or replace function public.get_teacher_password_change_status(target_school uuid)
returns table(must_change_password boolean, handover_expires_at timestamptz)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select credential.must_change_password, credential.handover_expires_at
  from public.teacher_credentials credential
  where credential.school_id = target_school
    and credential.profile_id = auth.uid()
    and public.has_school_role(target_school, array['teacher']::public.app_role[]);
$$;

revoke all on function public.get_teacher_password_change_status(uuid) from public, anon;
grant execute on function public.get_teacher_password_change_status(uuid) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('teacher-login-pdfs', 'teacher-login-pdfs', false, 5242880, array['application/octet-stream'])
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;
