-- 2027 achievements and memories. Achievements are computed from existing
-- verifiable records; this migration does not create arbitrary activity scores.

create table public.new_year_memories (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 2 and 120),
  description text not null check (char_length(trim(description)) between 2 and 3000),
  memory_date date not null,
  category text not null default 'school' check (category in ('school','student','teacher','academic','community','event')),
  source_type text check (source_type is null or source_type in ('student_behaviour_award','exam','assignment','attendance_session','library_checkout','admission_application','school_event')),
  source_id uuid,
  is_published boolean not null default false,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table public.new_year_milestones (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 2 and 120),
  description text not null default '' check (char_length(description) <= 2000),
  target_date date,
  status text not null default 'planned' check (status in ('planned','in_progress','completed','cancelled')),
  progress integer not null default 0 check (progress between 0 and 100),
  source_type text check (source_type is null or source_type in ('student_behaviour_award','exam','assignment','attendance_session','library_checkout','admission_application','school_event')),
  source_id uuid,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

alter table public.new_year_memories enable row level security;
alter table public.new_year_milestones enable row level security;

create policy "Members read published memories" on public.new_year_memories for select to authenticated
  using (is_published and public.is_school_member(school_id));
create policy "School admins read all memories" on public.new_year_memories for select to authenticated
  using (public.has_school_role(school_id, array['school_admin']::public.app_role[]));
create policy "School admins manage memories" on public.new_year_memories for all to authenticated
  using (public.has_school_role(school_id, array['school_admin']::public.app_role[]))
  with check (public.has_school_role(school_id, array['school_admin']::public.app_role[]));

create policy "Leads read annual milestones" on public.new_year_milestones for select to authenticated
  using (public.has_school_role(school_id, array['school_admin','academic_coordinator']::public.app_role[]));
create policy "School admins manage annual milestones" on public.new_year_milestones for all to authenticated
  using (public.has_school_role(school_id, array['school_admin']::public.app_role[]))
  with check (public.has_school_role(school_id, array['school_admin']::public.app_role[]));

grant select, insert, update, delete on public.new_year_memories, public.new_year_milestones to authenticated;

create or replace function public.get_new_year_achievements(target_school uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  member_role text;
  own_teacher uuid;
  own_student uuid;
  academic_average numeric;
  attendance_percentage numeric;
  attendance_marks bigint;
begin
  if target_school is null or not public.is_school_member(target_school) then
    raise exception 'You are not a member of this school.';
  end if;
  select role::text into member_role from public.school_memberships
    where school_id=target_school and profile_id=auth.uid() limit 1;

  if member_role = 'school_admin' then
    return jsonb_build_object(
      'role','school_admin',
      'school_milestones', jsonb_build_array(
        jsonb_build_object('title','Verified student register','detail',format('%s active student records', (select count(*) from public.students s where s.school_id=target_school and s.status='active' and s.merged_into_student_id is null))),
        jsonb_build_object('title','Verified teacher register','detail',format('%s active teacher records', (select count(*) from public.teacher_profiles t where t.school_id=target_school and t.status='active'))),
        jsonb_build_object('title','Submitted attendance register','detail',format('%s submitted or closed attendance sessions', (select count(*) from public.attendance_sessions a where a.school_id=target_school and a.status in ('submitted','closed')))),
        jsonb_build_object('title','Published examination','detail',format('%s examinations with publication records', (select count(*) from public.exams e where e.school_id=target_school and e.published_at is not null))),
        jsonb_build_object('title','Published assignment','detail',format('%s published assignments', (select count(*) from public.assignments x where x.school_id=target_school and x.status='published'))),
        jsonb_build_object('title','Approved student achievement','detail',format('%s approved behaviour awards', (select count(*) from public.student_behaviour_awards x where x.school_id=target_school and x.status='approved'))),
        jsonb_build_object('title','Library circulation','detail',format('%s verified library checkouts', (select count(*) from public.library_checkouts x where x.school_id=target_school))),
        jsonb_build_object('title','Annual memory archive','detail',format('%s published school memories', (select count(*) from public.new_year_memories x where x.school_id=target_school and x.is_published)))
      )
    );
  end if;

  if member_role = 'teacher' then
    select id into own_teacher from public.teacher_profiles
      where school_id=target_school and profile_id=auth.uid() limit 1;
    return jsonb_build_object(
      'role','teacher',
      'badges', coalesce((
        select jsonb_agg(badge)
        from (
          select jsonb_build_object('title','Verified Attendance Steward','detail','Submitted or closed a verified attendance register.') badge
          where exists(select 1 from public.attendance_sessions a where a.school_id=target_school and a.submitted_by=auth.uid() and a.status in ('submitted','closed'))
          union all
          select jsonb_build_object('title','Published Exam Builder','detail','Created and published an examination.')
          where exists(select 1 from public.exams e where e.school_id=target_school and e.teacher_id=own_teacher and e.published_at is not null)
          union all
          select jsonb_build_object('title','Published Assignment Guide','detail','Created and published an assignment.')
          where exists(select 1 from public.assignments x where x.school_id=target_school and x.teacher_id=own_teacher and x.status='published')
          union all
          select jsonb_build_object('title','Verified Positive Contribution Recorder','detail','Recorded a published positive student contribution.')
          where exists(select 1 from public.student_behaviour_records r where r.school_id=target_school and r.reported_by=auth.uid() and r.category='positive' and r.status in ('published','resolved'))
        ) earned
      ), '[]'::jsonb)
    );
  end if;

  if member_role = 'student' then
    select id into own_student from public.students
      where school_id=target_school and profile_id=auth.uid() limit 1;
    select avg(r.marks/e.max_marks*100) into academic_average
      from public.exam_results r join public.exams e on e.school_id=r.school_id and e.id=r.exam_id
      where r.school_id=target_school and r.student_id=own_student and r.published_at is not null and e.published_at is not null;
    select count(*), (count(*) filter(where a.status='present')::numeric/nullif(count(*),0))*100 into attendance_marks, attendance_percentage
      from public.attendance_records r join public.attendance_sessions a on a.school_id=r.school_id and a.id=r.session_id
      where r.school_id=target_school and r.student_id=own_student and a.status in ('submitted','closed');
    return jsonb_build_object(
      'role','student',
      'badges', coalesce((
        select jsonb_agg(badge)
        from (
          select jsonb_build_object('title','Verified Positive Achievement','detail','A school-approved student achievement is on record.') badge
          where exists(select 1 from public.student_behaviour_awards x where x.school_id=target_school and x.student_id=own_student and x.status='approved')
          union all
          select jsonb_build_object('title','Academic Excellence','detail',format('Published examination average is %s%%.', round(academic_average,1)))
          where academic_average>=80
          union all
          select jsonb_build_object('title','Attendance Consistency','detail',format('Attendance is %s%% across %s verified marks.', round(attendance_percentage,1), attendance_marks))
          where attendance_marks>=10 and attendance_percentage>=95
          union all
          select jsonb_build_object('title','Assignment Completion','detail','A submitted assignment is verifiably on record.')
          where exists(select 1 from public.assignment_submissions s where s.school_id=target_school and s.student_id=own_student and s.submitted_at is not null)
        ) earned
      ), '[]'::jsonb)
    );
  end if;

  if member_role = 'parent' then
    return jsonb_build_object('role','parent','children',
      coalesce((select jsonb_agg(jsonb_build_object(
        'student_id',s.id,'student_name',s.first_name||' '||s.last_name,
        'badges',coalesce((
          select jsonb_agg(badge)
          from (
            select jsonb_build_object('title','Verified Positive Achievement','detail','A school-approved student achievement is on record.') badge
            where exists(select 1 from public.student_behaviour_awards x where x.school_id=target_school and x.student_id=s.id and x.status='approved')
            union all
            select jsonb_build_object('title','Assignment Completion','detail','A submitted assignment is verifiably on record.')
            where exists(select 1 from public.assignment_submissions x where x.school_id=target_school and x.student_id=s.id and x.submitted_at is not null)
          ) earned
        ),'[]'::jsonb)
      )) from public.parent_profiles p join public.parent_students ps on ps.school_id=p.school_id and ps.parent_id=p.id
        join public.students s on s.school_id=ps.school_id and s.id=ps.student_id
        where p.school_id=target_school and p.profile_id=auth.uid()),'[]'::jsonb));
  end if;

  return jsonb_build_object('role',member_role,'badges','[]'::jsonb);
end;
$$;

revoke all on function public.get_new_year_achievements(uuid) from public, anon;
grant execute on function public.get_new_year_achievements(uuid) to authenticated;
alter table public.seasonal_settings add column if not exists welcome_back_mode boolean not null default false;
