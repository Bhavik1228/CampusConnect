-- Campus Connect 2027 seasonal settings, messages and greeting cards.
-- Seasonal content is fail closed: enabled must be true and both explicit dates
-- must contain the current UTC time. The application also enforces fixed
-- activation and expiration constants.

create table public.seasonal_settings (
  school_id uuid primary key references public.schools(id) on delete cascade,
  enabled boolean not null default false,
  activation_at timestamptz,
  expiration_at timestamptz,
  theme_enabled boolean not null default false,
  animations_enabled boolean not null default true,
  confetti_on_first_login boolean not null default false,
  principal_welcome text not null default '',
  updated_at timestamptz not null default timezone('utc', now())
);

create table public.seasonal_messages (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  kind text not null check (kind in ('welcome','principal','parent','student','staff','email')),
  audience text not null check (audience in ('all','principal','parent','student','staff','email')),
  title text not null check (char_length(trim(title)) between 1 and 120),
  body text not null check (char_length(trim(body)) between 1 and 5000),
  is_active boolean not null default true,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table public.seasonal_cards (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 120),
  greeting text not null check (char_length(trim(greeting)) between 1 and 2000),
  recipient_type text not null check (recipient_type in ('all','parent','student','staff')),
  is_active boolean not null default true,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

alter table public.seasonal_settings enable row level security;
alter table public.seasonal_messages enable row level security;
alter table public.seasonal_cards enable row level security;

create policy "Members read seasonal settings" on public.seasonal_settings for select to authenticated
  using (public.is_school_member(school_id));
create policy "School admins manage seasonal settings" on public.seasonal_settings for all to authenticated
  using (public.has_school_role(school_id, array['school_admin']::public.app_role[]))
  with check (public.has_school_role(school_id, array['school_admin']::public.app_role[]));

create policy "Members read seasonal messages" on public.seasonal_messages for select to authenticated
  using (public.is_school_member(school_id));
create policy "School admins manage seasonal messages" on public.seasonal_messages for all to authenticated
  using (public.has_school_role(school_id, array['school_admin']::public.app_role[]))
  with check (public.has_school_role(school_id, array['school_admin']::public.app_role[]));

create policy "Members read seasonal cards" on public.seasonal_cards for select to authenticated
  using (public.is_school_member(school_id));
create policy "School admins manage seasonal cards" on public.seasonal_cards for all to authenticated
  using (public.has_school_role(school_id, array['school_admin']::public.app_role[]))
  with check (public.has_school_role(school_id, array['school_admin']::public.app_role[]));

grant select on public.seasonal_settings, public.seasonal_messages, public.seasonal_cards to authenticated;
grant insert, update, delete on public.seasonal_settings, public.seasonal_messages, public.seasonal_cards to authenticated;
