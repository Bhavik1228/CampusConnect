create table public.productivity_academic_plan_items (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  academic_year_id uuid,
  term_id uuid,
  item_type text not null check (item_type in ('annual_plan','term_plan','important_date','milestone','examination','lesson')),
  title text not null check (char_length(trim(title)) between 2 and 180),
  description text not null default '' check (char_length(description) <= 5000),
  starts_on date,
  ends_on date,
  status text not null default 'planned' check (status in ('planned','in_progress','completed','cancelled')),
  progress integer not null default 0 check (progress between 0 and 100),
  responsible_profile_id uuid references public.profiles(id) on delete set null,
  calendar_date_id uuid,
  exam_id uuid,
  lesson_plan_id uuid,
  created_by uuid not null references public.profiles(id),
  updated_by uuid not null references public.profiles(id),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (school_id, id),
  foreign key (school_id, academic_year_id) references public.academic_years(school_id, id) on delete restrict,
  foreign key (school_id, term_id) references public.terms(school_id, id) on delete restrict,
  foreign key (school_id, calendar_date_id) references public.academic_calendar_dates(school_id, id) on delete set null,
  foreign key (school_id, exam_id) references public.exams(school_id, id) on delete set null,
  foreign key (school_id, lesson_plan_id) references public.curriculum_lesson_plans(school_id, id) on delete set null,
  check (ends_on is null or starts_on is null or ends_on >= starts_on)
);

create table public.productivity_goals (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  goal_scope text not null check (goal_scope in ('school','personal')),
  category text not null check (category in ('institutional','department','academic','operational','financial','professional_development','staff_development','personal_task','other')),
  title text not null check (char_length(trim(title)) between 2 and 180),
  description text not null default '' check (char_length(description) <= 5000),
  department_id uuid,
  owner_profile_id uuid references public.profiles(id) on delete set null,
  academic_year_id uuid,
  target_date date,
  status text not null default 'not_started' check (status in ('not_started','in_progress','completed','cancelled')),
  progress integer not null default 0 check (progress between 0 and 100),
  created_by uuid not null references public.profiles(id),
  updated_by uuid not null references public.profiles(id),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (school_id, id),
  foreign key (school_id, department_id) references public.school_departments(school_id, id) on delete set null,
  foreign key (school_id, academic_year_id) references public.academic_years(school_id, id) on delete set null,
  check ((goal_scope = 'personal' and owner_profile_id is not null) or goal_scope = 'school')
);

create table public.productivity_goal_milestones (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  goal_id uuid not null,
  title text not null check (char_length(trim(title)) between 2 and 180),
  due_date date,
  completed_at timestamptz,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default timezone('utc', now()),
  foreign key (school_id, goal_id) references public.productivity_goals(school_id, id) on delete cascade
);

create table public.productivity_deadlines (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 2 and 180),
  description text not null default '' check (char_length(description) <= 3000),
  deadline_type text not null default 'manual' check (deadline_type in ('manual','academic','goal','task','calendar','examination','meeting')),
  due_at timestamptz not null,
  responsibility_profile_id uuid references public.profiles(id) on delete set null,
  responsibility_department_id uuid,
  source_type text,
  source_id uuid,
  status text not null default 'open' check (status in ('open','in_progress','completed','cancelled')),
  reminder_days integer not null default 7 check (reminder_days between 0 and 365),
  created_by uuid not null references public.profiles(id),
  updated_by uuid not null references public.profiles(id),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (school_id, id),
  foreign key (school_id, responsibility_department_id) references public.school_departments(school_id, id) on delete set null
);

create table public.productivity_deadline_reminder_log (
  school_id uuid not null references public.schools(id) on delete cascade,
  deadline_id uuid not null,
  reminder_key text not null check (reminder_key in ('upcoming','overdue')),
  created_at timestamptz not null default timezone('utc', now()),
  primary key (deadline_id, reminder_key),
  foreign key (school_id, deadline_id) references public.productivity_deadlines(school_id, id) on delete cascade
);

create table public.productivity_staff_tasks (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 2 and 180),
  description text not null default '' check (char_length(description) <= 5000),
  department_id uuid,
  assigned_to uuid references public.profiles(id) on delete set null,
  status text not null default 'open' check (status in ('open','assigned','in_progress','blocked','completed','cancelled')),
  priority text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  due_at timestamptz,
  created_by uuid not null references public.profiles(id),
  updated_by uuid not null references public.profiles(id),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (school_id, id),
  foreign key (school_id, department_id) references public.school_departments(school_id, id) on delete set null
);

create table public.productivity_staff_task_comments (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  task_id uuid not null,
  comment_text text not null check (char_length(trim(comment_text)) between 1 and 3000),
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default timezone('utc', now()),
  foreign key (school_id, task_id) references public.productivity_staff_tasks(school_id, id) on delete cascade
);

create table public.productivity_budget_lines (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  academic_year_id uuid,
  department_id uuid,
  category text not null check (char_length(trim(category)) between 2 and 80),
  title text not null check (char_length(trim(title)) between 2 and 180),
  planned_amount numeric(14,2) not null check (planned_amount >= 0),
  currency_code text not null default 'USD' check (currency_code ~ '^[A-Z]{3}$'),
  status text not null default 'draft' check (status in ('draft','approved','closed')),
  created_by uuid not null references public.profiles(id),
  updated_by uuid not null references public.profiles(id),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (school_id, id),
  foreign key (school_id, academic_year_id) references public.academic_years(school_id, id) on delete restrict,
  foreign key (school_id, department_id) references public.school_departments(school_id, id) on delete set null
);

create table public.productivity_budget_actuals (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  budget_line_id uuid not null,
  actual_amount numeric(14,2) not null check (actual_amount >= 0),
  actual_on date not null,
  accounting_reference text not null check (char_length(trim(accounting_reference)) between 2 and 120),
  notes text not null default '' check (char_length(notes) <= 3000),
  entered_by uuid not null references public.profiles(id),
  verified_by uuid references public.profiles(id),
  created_at timestamptz not null default timezone('utc', now()),
  foreign key (school_id, budget_line_id) references public.productivity_budget_lines(school_id, id) on delete cascade
);

create index productivity_academic_plan_year_idx on public.productivity_academic_plan_items(school_id, academic_year_id, item_type);
create index productivity_goals_scope_idx on public.productivity_goals(school_id, goal_scope, status);
create index productivity_deadlines_due_idx on public.productivity_deadlines(school_id, due_at, status);
create index productivity_staff_tasks_status_idx on public.productivity_staff_tasks(school_id, status, due_at);
create index productivity_budget_lines_year_idx on public.productivity_budget_lines(school_id, academic_year_id, department_id);

alter table public.productivity_academic_plan_items enable row level security;
alter table public.productivity_goals enable row level security;
alter table public.productivity_goal_milestones enable row level security;
alter table public.productivity_deadlines enable row level security;
alter table public.productivity_deadline_reminder_log enable row level security;
alter table public.productivity_staff_tasks enable row level security;
alter table public.productivity_staff_task_comments enable row level security;
alter table public.productivity_budget_lines enable row level security;
alter table public.productivity_budget_actuals enable row level security;

create policy "Members read academic plans" on public.productivity_academic_plan_items for select to authenticated using (public.is_school_member(school_id));
create policy "Academic managers write academic plans" on public.productivity_academic_plan_items for all to authenticated using (public.has_school_role(school_id,array['school_admin','academic_coordinator']::public.app_role[])) with check (public.has_school_role(school_id,array['school_admin','academic_coordinator']::public.app_role[]));
create policy "Members read school goals" on public.productivity_goals for select to authenticated using (public.is_school_member(school_id) and (goal_scope='school' or owner_profile_id=auth.uid()));
create policy "Managers write school goals" on public.productivity_goals for all to authenticated using (public.has_school_role(school_id,array['school_admin','academic_coordinator']::public.app_role[]) or (goal_scope='personal' and owner_profile_id=auth.uid())) with check (public.has_school_role(school_id,array['school_admin','academic_coordinator']::public.app_role[]) or (goal_scope='personal' and owner_profile_id=auth.uid()));
create policy "Read visible goal milestones" on public.productivity_goal_milestones for select to authenticated using (exists(select 1 from public.productivity_goals goal where goal.school_id=productivity_goal_milestones.school_id and goal.id=productivity_goal_milestones.goal_id and (goal.goal_scope='school' or goal.owner_profile_id=auth.uid())));
create policy "Write visible goal milestones" on public.productivity_goal_milestones for all to authenticated using (exists(select 1 from public.productivity_goals goal where goal.school_id=productivity_goal_milestones.school_id and goal.id=productivity_goal_milestones.goal_id and (public.has_school_role(goal.school_id,array['school_admin','academic_coordinator']::public.app_role[]) or (goal.goal_scope='personal' and goal.owner_profile_id=auth.uid())))) with check (exists(select 1 from public.productivity_goals goal where goal.school_id=productivity_goal_milestones.school_id and goal.id=productivity_goal_milestones.goal_id and (public.has_school_role(goal.school_id,array['school_admin','academic_coordinator']::public.app_role[]) or (goal.goal_scope='personal' and goal.owner_profile_id=auth.uid()))));
create policy "Members read deadlines" on public.productivity_deadlines for select to authenticated using (public.is_school_member(school_id));
create policy "Responsible roles write deadlines" on public.productivity_deadlines for all to authenticated using (public.has_school_role(school_id,array['school_admin','academic_coordinator']::public.app_role[]) or responsibility_profile_id=auth.uid()) with check (public.has_school_role(school_id,array['school_admin','academic_coordinator']::public.app_role[]) or responsibility_profile_id=auth.uid());
create policy "Members read task reminders" on public.productivity_deadline_reminder_log for select to authenticated using (public.is_school_member(school_id));
create policy "Members read staff tasks" on public.productivity_staff_tasks for select to authenticated using (public.is_school_member(school_id));
create policy "Members create staff tasks" on public.productivity_staff_tasks for insert to authenticated with check (public.is_school_member(school_id) and created_by=auth.uid());
create policy "Task participants update staff tasks" on public.productivity_staff_tasks for update to authenticated using (public.is_school_member(school_id) and (created_by=auth.uid() or assigned_to=auth.uid() or public.has_school_role(school_id,array['school_admin','academic_coordinator']::public.app_role[]))) with check (public.is_school_member(school_id) and (created_by=auth.uid() or assigned_to=auth.uid() or public.has_school_role(school_id,array['school_admin','academic_coordinator']::public.app_role[])));
create policy "Members read task comments" on public.productivity_staff_task_comments for select to authenticated using (public.is_school_member(school_id));
create policy "Members create task comments" on public.productivity_staff_task_comments for insert to authenticated with check (public.is_school_member(school_id) and created_by=auth.uid());
create policy "Comment author updates comments" on public.productivity_staff_task_comments for update to authenticated using (created_by=auth.uid()) with check (created_by=auth.uid());
create policy "Finance roles read budget" on public.productivity_budget_lines for select to authenticated using (public.can_access_finance(school_id));
create policy "Finance managers write budget" on public.productivity_budget_lines for all to authenticated using (public.can_manage_finance(school_id)) with check (public.can_manage_finance(school_id));
create policy "Finance roles read actuals" on public.productivity_budget_actuals for select to authenticated using (public.can_access_finance(school_id));
create policy "Finance managers write actuals" on public.productivity_budget_actuals for all to authenticated using (public.can_manage_finance(school_id)) with check (public.can_manage_finance(school_id));

grant select, insert, update on public.productivity_academic_plan_items, public.productivity_goals, public.productivity_goal_milestones, public.productivity_deadlines, public.productivity_staff_tasks, public.productivity_staff_task_comments, public.productivity_budget_lines, public.productivity_budget_actuals to authenticated;
grant select on public.productivity_deadline_reminder_log to authenticated;

create or replace function public.notify_productivity_task_assignment()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if tg_op='INSERT' or new.assigned_to is distinct from old.assigned_to then
    if new.assigned_to is not null and new.assigned_to is distinct from auth.uid() then
      insert into public.notifications(school_id,profile_id,title,body,target_path)
      values(new.school_id,new.assigned_to,'Staff task assigned',new.title,'/staff-task-board');
    end if;
  end if;
  return new;
end; $$;
create trigger notify_productivity_task_assignment after insert or update of assigned_to on public.productivity_staff_tasks for each row execute function public.notify_productivity_task_assignment();

create or replace function public.notify_productivity_task_comment()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare task_row public.productivity_staff_tasks%rowtype;
begin
  select * into task_row from public.productivity_staff_tasks where school_id=new.school_id and id=new.task_id;
  if task_row.assigned_to is not null and task_row.assigned_to is distinct from new.created_by then
    insert into public.notifications(school_id,profile_id,title,body,target_path) values(new.school_id,task_row.assigned_to,'New task comment',task_row.title,'/staff-task-board');
  end if;
  if task_row.created_by is distinct from new.created_by and task_row.created_by is distinct from task_row.assigned_to then
    insert into public.notifications(school_id,profile_id,title,body,target_path) values(new.school_id,task_row.created_by,'New task comment',task_row.title,'/staff-task-board');
  end if;
  return new;
end; $$;
create trigger notify_productivity_task_comment after insert on public.productivity_staff_task_comments for each row execute function public.notify_productivity_task_comment();

create or replace function public.refresh_productivity_deadline_reminders(target_school uuid)
returns integer language plpgsql security definer set search_path=public,pg_temp as $$
declare created_count integer:=0; deadline_row record;
begin
  if not public.is_school_member(target_school) then raise exception 'A school member is required.'; end if;
  for deadline_row in select * from public.productivity_deadlines where school_id=target_school and status not in ('completed','cancelled') and responsibility_profile_id is not null and due_at <= timezone('utc',now()) + (reminder_days || ' days')::interval loop
    if deadline_row.due_at < timezone('utc',now()) then
      insert into public.productivity_deadline_reminder_log(school_id,deadline_id,reminder_key) values(target_school,deadline_row.id,'overdue') on conflict do nothing;
      if found then
        insert into public.notifications(school_id,profile_id,title,body,target_path) values(target_school,deadline_row.responsibility_profile_id,'Overdue deadline',deadline_row.title,'/deadline-tracker');
        created_count:=created_count+1;
      end if;
    else
      insert into public.productivity_deadline_reminder_log(school_id,deadline_id,reminder_key) values(target_school,deadline_row.id,'upcoming') on conflict do nothing;
      if found then
        insert into public.notifications(school_id,profile_id,title,body,target_path) values(target_school,deadline_row.responsibility_profile_id,'Upcoming deadline',deadline_row.title,'/deadline-tracker');
        created_count:=created_count+1;
      end if;
    end if;
  end loop;
  return created_count;
end; $$;
revoke all on function public.refresh_productivity_deadline_reminders(uuid) from public,anon;
grant execute on function public.refresh_productivity_deadline_reminders(uuid) to authenticated;

do $$ begin
  if exists(select 1 from pg_constraint where conname='academic_calendar_dates_date_type_check') then
    alter table public.academic_calendar_dates drop constraint academic_calendar_dates_date_type_check;
  end if;
  alter table public.academic_calendar_dates add constraint academic_calendar_dates_date_type_check check(date_type in ('public_holiday','closure','examination','activity','special','meeting','reminder'));
end $$;
