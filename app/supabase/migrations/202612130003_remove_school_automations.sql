select cron.unschedule(jobid)
from cron.job
where jobname = 'campus-connect-school-automations';

do $$
declare
  trigger_row record;
begin
  for trigger_row in
    select trigger_record.tgrelid::regclass::text as table_name,
           trigger_record.tgname as trigger_name
    from pg_trigger trigger_record
    where trigger_record.tgisinternal = false
      and trigger_record.tgname like 'school_automation%'
  loop
    execute format(
      'drop trigger if exists %I on %s',
      trigger_row.trigger_name,
      trigger_row.table_name
    );
  end loop;

  if to_regclass('public.school_automations') is not null then
    execute 'drop trigger if exists school_automations_schedule_update on public.school_automations';
    execute 'drop trigger if exists school_automations_updated_at on public.school_automations';
  end if;
end;
$$;

drop function if exists public.execute_school_automation(uuid, boolean, uuid, text);
drop function if exists public.run_school_automation(uuid, boolean);
drop function if exists public.run_due_school_automations();
drop function if exists public.fire_school_automation_event(uuid, text, text, jsonb, text);
drop function if exists public.capture_school_automation_record_change();
drop function if exists public.capture_school_automation_student_enrolment();
drop function if exists public.next_school_automation_run(uuid, jsonb, timestamptz);
drop function if exists public.set_school_automation_schedule();
drop function if exists public.is_school_automation_manager(uuid);
drop function if exists public.can_manage_school_automation(uuid);

drop table if exists public.school_automation_runs cascade;
drop table if exists public.school_automations cascade;

alter table public.school_module_settings
  drop column if exists module_automations;
