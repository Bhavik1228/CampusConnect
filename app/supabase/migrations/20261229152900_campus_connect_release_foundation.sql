create table public.release_categories (
  slug text primary key,
  label text not null unique,
  description text not null,
  sort_order integer not null default 0
);

insert into public.release_categories (slug, label, description, sort_order) values
  ('major', 'Major Update', 'A significant product, architectural or redesign release.', 10),
  ('minor', 'Minor Update', 'A new feature or substantial functionality without a breaking major change.', 20),
  ('patch', 'Patch', 'A small improvement, correction or non-breaking fix.', 30),
  ('hotfix', 'Hotfix', 'An urgent emergency release for a serious reliability or operational issue.', 40),
  ('security', 'Security Update', 'A security fix or hardening release.', 50);

create table public.platform_releases (
  id uuid primary key default gen_random_uuid(),
  version text not null unique check (version ~ '^CC-[0-9]+\.[0-9]+\.[0-9]+$'),
  title text not null check (char_length(btrim(title)) between 1 and 160),
  summary text not null check (char_length(btrim(summary)) between 1 and 2000),
  category_slug text not null references public.release_categories(slug),
  status text not null default 'draft' check (status in ('draft', 'scheduled', 'published', 'archived')),
  scheduled_at timestamptz,
  published_at timestamptz,
  critical boolean not null default false,
  notes jsonb not null default '{}'::jsonb,
  target_roles public.app_role[] not null default '{}',
  target_school_ids uuid[] not null default '{}',
  created_by uuid not null references auth.users(id) on delete restrict,
  published_by uuid references auth.users(id) on delete restrict,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  check ((status = 'scheduled' and scheduled_at is not null) or status <> 'scheduled'),
  check ((status = 'published' and published_at is not null) or status <> 'published')
);

create index platform_releases_published_at_idx on public.platform_releases(published_at desc) where status = 'published';
create index platform_releases_scheduled_at_idx on public.platform_releases(scheduled_at) where status = 'scheduled';

create table public.release_notifications (
  id uuid primary key default gen_random_uuid(),
  release_id uuid references public.platform_releases(id) on delete cascade,
  notification_type text not null default 'release_available'
    check (notification_type in ('release_available', 'major_update', 'important_improvement', 'maintenance', 'security_update')),
  title text not null check (char_length(btrim(title)) between 1 and 160),
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  target_role public.app_role,
  target_school_id uuid references public.schools(id) on delete cascade,
  target_all_schools boolean not null default true,
  status text not null default 'draft' check (status in ('draft', 'scheduled', 'published')),
  scheduled_at timestamptz,
  published_at timestamptz,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default timezone('utc', now()),
  check ((status = 'scheduled' and scheduled_at is not null) or status <> 'scheduled'),
  check ((status = 'published' and published_at is not null) or status <> 'published'),
  check (target_all_schools or target_school_id is not null)
);

create table public.release_notification_reads (
  notification_id uuid not null references public.release_notifications(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  school_id uuid not null references public.schools(id) on delete cascade,
  read_at timestamptz not null default timezone('utc', now()),
  primary key (notification_id, user_id, school_id)
);

create table public.release_adoptions (
  release_id uuid not null references public.platform_releases(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  school_id uuid not null references public.schools(id) on delete cascade,
  first_seen_at timestamptz not null default timezone('utc', now()),
  adopted_at timestamptz,
  dismissed_at timestamptz,
  primary key (release_id, user_id, school_id)
);

alter table public.release_categories enable row level security;
alter table public.platform_releases enable row level security;
alter table public.release_notifications enable row level security;
alter table public.release_notification_reads enable row level security;
alter table public.release_adoptions enable row level security;

revoke all on public.release_categories, public.platform_releases, public.release_notifications,
  public.release_notification_reads, public.release_adoptions from public, anon, authenticated;
grant select on public.release_categories to authenticated;
grant select on public.platform_releases to authenticated;
grant select on public.release_notifications to authenticated;
grant select, insert on public.release_notification_reads to authenticated;
grant select, insert, update on public.release_adoptions to authenticated;
grant all on public.release_categories, public.platform_releases, public.release_notifications,
  public.release_notification_reads, public.release_adoptions to service_role;

create policy "Authenticated users read release categories"
  on public.release_categories for select to authenticated using (true);

create policy "Members read published releases for their role and school"
  on public.platform_releases for select to authenticated
  using (
    status = 'published'
    and exists (
      select 1 from public.school_memberships membership
      where membership.profile_id = auth.uid()
        and (cardinality(target_roles) = 0 or membership.role = any(target_roles))
        and (cardinality(target_school_ids) = 0 or membership.school_id = any(target_school_ids))
    )
  );

create policy "Members read published notifications for their role and school"
  on public.release_notifications for select to authenticated
  using (
    status = 'published'
    and exists (
      select 1 from public.school_memberships membership
      where membership.profile_id = auth.uid()
        and (target_role is null or membership.role = target_role)
        and (target_all_schools or target_school_id is null or membership.school_id = target_school_id)
    )
  );

create policy "Users read their notification reads"
  on public.release_notification_reads for select to authenticated
  using (user_id = auth.uid());

create policy "Users insert their notification reads"
  on public.release_notification_reads for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.school_memberships membership
      where membership.profile_id = auth.uid() and membership.school_id = release_notification_reads.school_id
    )
  );

create policy "Users read their release adoption"
  on public.release_adoptions for select to authenticated using (user_id = auth.uid());

create policy "Users insert their release adoption"
  on public.release_adoptions for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.school_memberships membership
      where membership.profile_id = auth.uid() and membership.school_id = release_adoptions.school_id
    )
  );

create policy "Users update their release adoption"
  on public.release_adoptions for update to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.school_memberships membership
      where membership.profile_id = auth.uid() and membership.school_id = release_adoptions.school_id
    )
  );
