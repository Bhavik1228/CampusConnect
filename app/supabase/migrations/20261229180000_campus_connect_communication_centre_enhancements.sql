-- Communication Centre enhancements:
-- department audiences, scheduled announcements, and delivery/read tracking.

alter table public.announcements
  add column if not exists department_id uuid,
  add column if not exists scheduled_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'announcements_school_department_fk'
      and conrelid = 'public.announcements'::regclass
  ) then
    alter table public.announcements
      add constraint announcements_school_department_fk
      foreign key (school_id, department_id)
      references public.school_departments(school_id, id) on delete set null (department_id);
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'announcements_school_id_id_key'
      and conrelid = 'public.announcements'::regclass
  ) then
    alter table public.announcements
      add constraint announcements_school_id_id_key unique (school_id, id);
  end if;
end;
$$;

create table if not exists public.announcement_deliveries (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  announcement_id uuid not null,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  delivered_at timestamptz not null default timezone('utc', now()),
  read_at timestamptz,
  unique (school_id, announcement_id, profile_id),
  foreign key (school_id, announcement_id)
    references public.announcements(school_id, id) on delete cascade
);

create index if not exists announcement_deliveries_tracking_idx
  on public.announcement_deliveries(school_id, announcement_id, read_at);
create index if not exists announcement_deliveries_profile_idx
  on public.announcement_deliveries(school_id, profile_id, delivered_at desc);

alter table public.announcement_deliveries enable row level security;
revoke all on public.announcement_deliveries from public, anon, authenticated;

create policy "Users read own announcement deliveries"
  on public.announcement_deliveries for select to authenticated
  using (profile_id = auth.uid() and public.is_school_member(school_id));
grant select on public.announcement_deliveries to authenticated;

drop policy if exists "Members read announcements" on public.announcements;
create policy "Members read announcements"
  on public.announcements for select to authenticated
  using (
    public.has_school_role(school_id, array['school_admin']::public.app_role[])
    or (published_at is not null and (
      audience = 'school'
      or (audience = 'staff' and public.has_school_role(school_id, array[
        'school_admin','academic_coordinator','teacher','finance_manager','accountant','bursar',
        'cashier','accounts_payable_officer','auditor','librarian','website_editor','website_publisher',
        'admissions_officer','hr_staff_administrator','transport_manager','facilities_manager',
        'it_support_technician','safeguarding_officer','procurement_officer','compliance_audit_officer',
        'nurse','doctor','secretary'
      ]::public.app_role[]))
      or (audience = 'students' and public.has_school_role(school_id, array['student']::public.app_role[]))
      or (audience = 'parents' and public.has_school_role(school_id, array['parent']::public.app_role[]))
      or (audience = 'class' and class_id is not null and (
        public.is_teacher_for_class(school_id, class_id)
        or public.is_student_in_class(school_id, class_id)
        or public.is_parent_of_class_student(school_id, class_id)
      ))
      or (audience = 'department' and department_id is not null and exists (
        select 1 from public.staff_profiles staff
        where staff.school_id = announcements.school_id
          and staff.profile_id = auth.uid()
          and staff.department_id = announcements.department_id
          and staff.employment_status = 'active'
      ))
    ))
  );

drop policy if exists "Admins and teachers manage announcements" on public.announcements;
create policy "Admins and authorised staff manage announcements"
  on public.announcements for all to authenticated
  using (
    public.has_school_role(school_id, array['school_admin']::public.app_role[])
    or (audience = 'class' and class_id is not null and public.is_teacher_for_class(school_id, class_id))
    or (audience = 'department' and department_id is not null and public.is_hod_for_department(school_id, department_id))
  )
  with check (
    public.has_school_role(school_id, array['school_admin']::public.app_role[])
    or (audience = 'class' and class_id is not null and public.is_teacher_for_class(school_id, class_id))
    or (audience = 'department' and department_id is not null and public.is_hod_for_department(school_id, department_id))
  );

create or replace function public.create_announcement_deliveries(target_announcement uuid)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  delivery_count integer;
begin
  insert into public.announcement_deliveries (school_id, announcement_id, profile_id)
  select distinct announcement.school_id, announcement.id, recipient.profile_id
  from public.announcements announcement
  cross join lateral (
    select membership.profile_id
    from public.school_memberships membership
    where membership.school_id = announcement.school_id
      and announcement.audience = 'school'
    union
    select membership.profile_id
    from public.school_memberships membership
    where membership.school_id = announcement.school_id
      and announcement.audience = 'staff'
      and membership.role in (
        'school_admin','academic_coordinator','teacher','finance_manager','accountant','bursar',
        'cashier','accounts_payable_officer','auditor','librarian','website_editor','website_publisher',
        'admissions_officer','hr_staff_administrator','transport_manager','facilities_manager',
        'it_support_technician','safeguarding_officer','procurement_officer','compliance_audit_officer',
        'nurse','doctor','secretary'
      )
    union
    select membership.profile_id
    from public.school_memberships membership
    where membership.school_id = announcement.school_id
      and announcement.audience = 'students'
      and membership.role = 'student'
    union
    select membership.profile_id
    from public.school_memberships membership
    where membership.school_id = announcement.school_id
      and announcement.audience = 'parents'
      and membership.role = 'parent'
    union
    select staff.profile_id
    from public.staff_profiles staff
    join public.school_memberships membership
      on membership.school_id = staff.school_id and membership.profile_id = staff.profile_id
    where staff.school_id = announcement.school_id
      and announcement.audience = 'department'
      and staff.department_id = announcement.department_id
      and staff.employment_status = 'active'
      and staff.profile_id is not null
    union
    select student.profile_id
    from public.students student
    where student.school_id = announcement.school_id
      and announcement.audience = 'class'
      and student.status = 'active'
      and student.profile_id is not null
      and (student.class_id = announcement.class_id or exists (
        select 1 from public.class_students class_link
        where class_link.school_id = announcement.school_id
          and class_link.class_id = announcement.class_id
          and class_link.student_id = student.id
      ))
    union
    select parent.profile_id
    from public.parent_profiles parent
    join public.parent_students family_link
      on family_link.school_id = parent.school_id and family_link.parent_id = parent.id
    join public.students student
      on student.school_id = family_link.school_id and student.id = family_link.student_id
    where parent.school_id = announcement.school_id
      and announcement.audience = 'class'
      and parent.profile_id is not null
      and student.status = 'active'
      and (student.class_id = announcement.class_id or exists (
        select 1 from public.class_students class_link
        where class_link.school_id = announcement.school_id
          and class_link.class_id = announcement.class_id
          and class_link.student_id = student.id
      ))
    union
    select teacher.profile_id
    from public.teacher_profiles teacher
    join public.teacher_class_assignments assignment
      on assignment.school_id = teacher.school_id and assignment.teacher_id = teacher.id
    where teacher.school_id = announcement.school_id
      and announcement.audience = 'class'
      and assignment.class_id = announcement.class_id
      and teacher.profile_id is not null
  ) recipient
  where announcement.id = target_announcement
    and recipient.profile_id is not null
  on conflict (school_id, announcement_id, profile_id) do nothing;
  get diagnostics delivery_count = row_count;
  return delivery_count;
end;
$$;

create or replace function public.create_school_announcement(
  target_school uuid,
  p_title text,
  p_content text,
  p_audience text,
  p_class_id uuid default null,
  p_department_id uuid default null,
  p_scheduled_at timestamptz default null,
  p_publish boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  audience_value public.audience_type;
  announcement_id uuid;
begin
  begin
    audience_value := p_audience::public.audience_type;
  exception when invalid_text_representation then
    raise exception 'Unsupported announcement audience.';
  end;
  if char_length(trim(coalesce(p_title, ''))) between 2 and 200
    and char_length(trim(coalesce(p_content, ''))) between 2 and 4000 then
    null;
  else
    raise exception 'Enter a title and announcement content within the permitted length.';
  end if;
  if not public.has_school_role(target_school, array['school_admin']::public.app_role[]) then
    if audience_value <> 'class' or p_class_id is null
      or not public.is_teacher_for_class(target_school, p_class_id) then
      if audience_value <> 'department' or p_department_id is null
        or not public.is_hod_for_department(target_school, p_department_id) then
        raise exception 'You do not have permission to create this announcement.';
      end if;
    end if;
  end if;
  if audience_value = 'class' and (p_class_id is null or not exists (
    select 1 from public.school_classes where school_id = target_school and id = p_class_id
  )) then raise exception 'The selected class is not part of this school.'; end if;
  if audience_value = 'department' and (p_department_id is null or not exists (
    select 1 from public.school_departments where school_id = target_school and id = p_department_id
  )) then raise exception 'The selected department is not part of this school.'; end if;

  insert into public.announcements (
    school_id, author_id, title, content, audience, class_id, department_id,
    published_at, scheduled_at
  ) values (
    target_school, auth.uid(), trim(p_title), trim(p_content), audience_value,
    case when audience_value = 'class' then p_class_id end,
    case when audience_value = 'department' then p_department_id end,
    case
      when p_scheduled_at is null and p_publish then timezone('utc', now())
      when p_scheduled_at is not null and p_scheduled_at <= timezone('utc', now()) then timezone('utc', now())
      else null
    end,
    case
      when p_scheduled_at is not null and p_scheduled_at > timezone('utc', now()) then p_scheduled_at
      else null
    end
  ) returning id into announcement_id;

  if p_scheduled_at is null and p_publish
    or p_scheduled_at is not null and p_scheduled_at <= timezone('utc', now()) then
    perform public.create_announcement_deliveries(announcement_id);
  end if;
  return announcement_id;
end;
$$;

create or replace function public.publish_school_announcement(target_announcement uuid)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  announcement_record public.announcements%rowtype;
  delivery_count integer;
begin
  select * into announcement_record
  from public.announcements
  where id = target_announcement;
  if not found then raise exception 'Announcement not found.'; end if;
  if not public.has_school_role(announcement_record.school_id, array['school_admin']::public.app_role[]) then
    if announcement_record.audience <> 'class' or announcement_record.class_id is null
      or not public.is_teacher_for_class(announcement_record.school_id, announcement_record.class_id) then
      if announcement_record.audience <> 'department' or announcement_record.department_id is null
        or not public.is_hod_for_department(announcement_record.school_id, announcement_record.department_id) then
        raise exception 'You do not have permission to publish this announcement.';
      end if;
    end if;
  end if;
  if announcement_record.published_at is null then
    update public.announcements
    set published_at = timezone('utc', now()), scheduled_at = null, updated_at = timezone('utc', now())
    where id = target_announcement;
    delivery_count := public.create_announcement_deliveries(target_announcement);
  else
    select count(*)::integer into delivery_count
    from public.announcement_deliveries
    where announcement_id = target_announcement;
  end if;
  return delivery_count;
end;
$$;

create or replace function public.publish_scheduled_announcements()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  announcement_record record;
  published_count integer := 0;
begin
  for announcement_record in
    select id
    from public.announcements
    where published_at is null
      and scheduled_at is not null
      and scheduled_at <= timezone('utc', now())
    order by scheduled_at
  loop
    update public.announcements
    set published_at = timezone('utc', now()), scheduled_at = null, updated_at = timezone('utc', now())
    where id = announcement_record.id;
    perform public.create_announcement_deliveries(announcement_record.id);
    published_count := published_count + 1;
  end loop;
  return published_count;
end;
$$;

create or replace function public.list_announcement_delivery_tracking(target_school uuid)
returns table (
  announcement_id uuid,
  title text,
  audience public.audience_type,
  scheduled_at timestamptz,
  published_at timestamptz,
  recipient_count bigint,
  delivered_count bigint,
  read_count bigint
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.has_school_role(target_school, array['school_admin']::public.app_role[]) then
    raise exception 'School administrator access is required.';
  end if;
  return query
  select
    announcement.id,
    announcement.title,
    announcement.audience,
    announcement.scheduled_at,
    announcement.published_at,
    count(delivery.id),
    count(delivery.id) filter (where delivery.delivered_at is not null),
    count(delivery.id) filter (where delivery.read_at is not null)
  from public.announcements announcement
  left join public.announcement_deliveries delivery
    on delivery.school_id = announcement.school_id
    and delivery.announcement_id = announcement.id
  where announcement.school_id = target_school
  group by announcement.id
  order by coalesce(announcement.published_at, announcement.scheduled_at, announcement.created_at) desc;
end;
$$;

create or replace function public.mark_announcement_read(target_announcement uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.announcement_deliveries delivery
  set read_at = coalesce(delivery.read_at, timezone('utc', now()))
  where delivery.announcement_id = target_announcement
    and delivery.profile_id = auth.uid()
    and exists (
      select 1 from public.announcements announcement
      where announcement.id = target_announcement
        and announcement.school_id = delivery.school_id
        and announcement.published_at is not null
    );
  if not found then
    raise exception 'The announcement delivery is unavailable.';
  end if;
end;
$$;

revoke all on function public.create_announcement_deliveries(uuid) from public;
revoke all on function public.create_school_announcement(uuid,text,text,text,uuid,uuid,timestamptz,boolean) from public;
revoke all on function public.publish_school_announcement(uuid) from public;
revoke all on function public.publish_scheduled_announcements() from public;
revoke all on function public.list_announcement_delivery_tracking(uuid) from public;
revoke all on function public.mark_announcement_read(uuid) from public;
grant execute on function public.create_school_announcement(uuid,text,text,text,uuid,uuid,timestamptz,boolean) to authenticated;
grant execute on function public.publish_school_announcement(uuid) to authenticated;
grant execute on function public.list_announcement_delivery_tracking(uuid) to authenticated;
grant execute on function public.mark_announcement_read(uuid) to authenticated;

create extension if not exists pg_cron;
do $$
begin
  if not exists (select 1 from cron.job where jobname = 'publish_scheduled_school_announcements') then
    perform cron.schedule(
      'publish_scheduled_school_announcements',
      '* * * * *',
      $cron$select public.publish_scheduled_announcements();$cron$
    );
  end if;
end;
$$;
