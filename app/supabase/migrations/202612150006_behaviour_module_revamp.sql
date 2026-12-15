drop trigger if exists queue_student_behaviour_record_emails_after_status on public.student_behaviour_records;
drop trigger if exists queue_student_behaviour_meeting_email_after_insert on public.student_behaviour_meetings;
drop trigger if exists queue_student_behaviour_award_email_after_update on public.student_behaviour_awards;
drop trigger if exists queue_student_behaviour_correction_email_after_update on public.student_behaviour_correction_requests;
drop trigger if exists create_student_behaviour_email_defaults_after_school_insert on public.schools;

drop function if exists public.queue_student_behaviour_record_emails();
drop function if exists public.queue_student_behaviour_meeting_email();
drop function if exists public.queue_student_behaviour_award_email();
drop function if exists public.queue_student_behaviour_correction_update();
drop function if exists public.queue_due_student_behaviour_emails();
drop function if exists public.queue_due_student_behaviour_emails_job();
drop function if exists public.enqueue_student_behaviour_email(uuid, uuid, text, uuid, text, uuid, text, text, uuid);
drop function if exists public.approve_student_behaviour_email(uuid);
drop function if exists public.claim_student_behaviour_email(uuid);
drop function if exists public.behaviour_email_scheduled_time(uuid, integer);
drop function if exists public.create_student_behaviour_email_defaults();
drop function if exists public.configure_student_behaviour_email_scheduler(text);

drop table if exists public.student_behaviour_email_deliveries cascade;
drop table if exists public.student_behaviour_email_preferences cascade;
drop table if exists public.student_behaviour_email_templates cascade;

alter table public.student_behaviour_settings
  drop column if exists quiet_hours_start,
  drop column if exists quiet_hours_end,
  drop column if exists school_contact_email;

create or replace function public.get_student_behaviour_summary(target_school uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.can_access_student_behaviour(target_school) then
    raise exception 'Your school role cannot access student behaviour records.';
  end if;
  return jsonb_build_object(
    'total_records', (
      select count(*) from public.student_behaviour_records
      where school_id = target_school
    ),
    'positive_records', (
      select count(*) from public.student_behaviour_records
      where school_id = target_school and category = 'positive'
    ),
    'open_reviews', (
      select count(*) from public.student_behaviour_records
      where school_id = target_school and status in ('submitted', 'under_review', 'returned')
    ),
    'published_records', (
      select count(*) from public.student_behaviour_records
      where school_id = target_school and status in ('published', 'resolved', 'closed')
    ),
    'open_followups', (
      select count(*) from public.student_behaviour_followups
      where school_id = target_school and status in ('open', 'in_progress')
    ),
    'active_support_plans', (
      select count(*) from public.student_behaviour_support_plans
      where school_id = target_school and status = 'active'
    )
  );
end;
$$;

revoke all on function public.get_student_behaviour_summary(uuid) from public, anon;
grant execute on function public.get_student_behaviour_summary(uuid) to authenticated;

create or replace function public.save_student_behaviour_option(
  target_school uuid,
  target_kind text,
  target_id uuid,
  target_name text,
  target_category text,
  target_description text,
  target_points integer,
  target_active boolean
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  saved_id uuid;
begin
  if not public.has_school_role(target_school, array['school_admin']::public.app_role[]) then
    raise exception 'Only school administrators can configure behaviour options.';
  end if;
  if char_length(trim(coalesce(target_name, ''))) not between 2 and 100
    or char_length(coalesce(target_description, '')) > 500
    or target_kind not in ('type', 'action') then
    raise exception 'Check the option name, category, and description.';
  end if;

  if target_kind = 'type' then
    if target_category not in ('positive', 'negative')
      or target_points not between -1000 and 1000
      or (target_category = 'positive' and target_points < 0)
      or (target_category = 'negative' and target_points > 0) then
      raise exception 'Points must match the selected behaviour category.';
    end if;
    if target_id is null then
      insert into public.student_behaviour_types (
        school_id, name, category, description, points, active, created_by
      ) values (
        target_school, trim(target_name), target_category, trim(coalesce(target_description, '')),
        target_points, coalesce(target_active, true), auth.uid()
      ) returning id into saved_id;
    else
      update public.student_behaviour_types
      set name = trim(target_name),
          category = target_category,
          description = trim(coalesce(target_description, '')),
          points = target_points,
          active = coalesce(target_active, true),
          updated_at = timezone('utc', now())
      where school_id = target_school and id = target_id
      returning id into saved_id;
    end if;
  else
    if target_id is null then
      insert into public.student_behaviour_actions (
        school_id, name, description, active, created_by
      ) values (
        target_school, trim(target_name), trim(coalesce(target_description, '')),
        coalesce(target_active, true), auth.uid()
      ) returning id into saved_id;
    else
      update public.student_behaviour_actions
      set name = trim(target_name),
          description = trim(coalesce(target_description, '')),
          active = coalesce(target_active, true),
          updated_at = timezone('utc', now())
      where school_id = target_school and id = target_id
      returning id into saved_id;
    end if;
  end if;
  if saved_id is null then raise exception 'Behaviour option not found.'; end if;
  return saved_id;
end;
$$;

revoke all on function public.save_student_behaviour_option(uuid, text, uuid, text, text, text, integer, boolean) from public, anon;
grant execute on function public.save_student_behaviour_option(uuid, text, uuid, text, text, text, integer, boolean) to authenticated;

select cron.unschedule(jobid)
from cron.job
where jobname = 'campus-connect-behaviour-email-delivery';

do $$
declare
  secret_id uuid;
begin
  select id into secret_id
  from vault.decrypted_secrets
  where name = 'behaviour_email_cron_secret';
  if secret_id is not null then
    delete from vault.secrets
    where id = secret_id;
  end if;
end;
$$;

notify pgrst, 'reload schema';
