create policy "Students read own private profile"
  on public.student_private_profiles for select to authenticated
  using (
    public.has_school_role(school_id, array['student']::public.app_role[])
    and exists (
      select 1 from public.students student
      where student.school_id = student_private_profiles.school_id
        and student.id = student_private_profiles.student_id
        and student.profile_id = auth.uid()
    )
  );

grant select on public.student_private_profiles to authenticated;

create table public.student_profile_correction_requests (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  student_id uuid not null,
  requested_by uuid not null default auth.uid() references public.profiles(id),
  field_name text not null
    check (field_name in ('name', 'student_number', 'email', 'phone', 'address', 'date_of_birth', 'class')),
  current_value text,
  requested_value text not null
    check (char_length(trim(requested_value)) between 1 and 2000),
  reason text not null
    check (char_length(trim(reason)) between 1 and 1000),
  status text not null default 'pending'
    check (status in ('pending', 'reviewed', 'declined')),
  reviewed_by uuid references public.profiles(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  foreign key (school_id, student_id)
    references public.students(school_id, id) on delete cascade,
  check (
    (status = 'pending' and reviewed_by is null and reviewed_at is null)
    or (status <> 'pending' and reviewed_by is not null and reviewed_at is not null)
  )
);

create index student_profile_correction_requests_school_status_idx
  on public.student_profile_correction_requests(school_id, status, created_at desc);

alter table public.student_profile_correction_requests enable row level security;

create policy "Students read own profile correction requests"
  on public.student_profile_correction_requests for select to authenticated
  using (
    requested_by = auth.uid()
    and public.has_school_role(school_id, array['student']::public.app_role[])
    and exists (
      select 1 from public.students student
      where student.school_id = student_profile_correction_requests.school_id
        and student.id = student_profile_correction_requests.student_id
        and student.profile_id = auth.uid()
    )
  );

create policy "Students request own profile corrections"
  on public.student_profile_correction_requests for insert to authenticated
  with check (
    requested_by = auth.uid()
    and status = 'pending'
    and reviewed_by is null
    and reviewed_at is null
    and public.has_school_role(school_id, array['student']::public.app_role[])
    and exists (
      select 1 from public.students student
      where student.school_id = student_profile_correction_requests.school_id
        and student.id = student_profile_correction_requests.student_id
        and student.profile_id = auth.uid()
    )
  );

create policy "School admins read profile correction requests"
  on public.student_profile_correction_requests for select to authenticated
  using (public.has_school_role(school_id, array['school_admin']::public.app_role[]));

create policy "School admins review profile correction requests"
  on public.student_profile_correction_requests for update to authenticated
  using (
    status = 'pending'
    and public.has_school_role(school_id, array['school_admin']::public.app_role[])
  )
  with check (
    status in ('reviewed', 'declined')
    and reviewed_by = auth.uid()
    and reviewed_at is not null
    and public.has_school_role(school_id, array['school_admin']::public.app_role[])
  );

grant select, insert, update on public.student_profile_correction_requests to authenticated;

drop policy if exists "Members read timetable date exceptions"
  on public.timetable_date_overrides;
create policy "Members read timetable date exceptions"
  on public.timetable_date_overrides for select to authenticated
  using (
    public.can_manage_timetable(school_id)
    or (
      public.is_school_member(school_id)
      and exists (
        select 1 from public.timetable_schedules schedule
        where schedule.id = timetable_date_overrides.schedule_id
          and schedule.school_id = timetable_date_overrides.school_id
          and schedule.status = 'published'
      )
      and (
        not public.has_school_role(school_id, array['student']::public.app_role[])
        or exists (
          select 1 from public.students student
          where student.school_id = timetable_date_overrides.school_id
            and student.class_id = timetable_date_overrides.class_id
            and student.profile_id = auth.uid()
        )
        or (class_id is null and entry_type <> 'lesson')
      )
    )
  );

drop policy if exists "Members read events" on public.events;
create policy "Members read events"
  on public.events for select to authenticated
  using (
    public.is_school_member(school_id)
    and (
      not public.has_school_role(school_id, array['student']::public.app_role[])
      or audience in ('school', 'students')
    )
  );
