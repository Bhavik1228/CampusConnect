create or replace function public.get_campus_wrapped_2026(target_school uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  role_value public.app_role;
  teacher_record uuid;
  student_record uuid;
  period_start timestamptz := '2026-01-01T00:00:00Z'::timestamptz;
  period_end timestamptz := '2027-01-01T00:00:00Z'::timestamptz;
  previous_start timestamptz := '2025-01-01T00:00:00Z'::timestamptz;
  previous_end timestamptz := '2026-01-01T00:00:00Z'::timestamptz;
  owner_authorized boolean;
begin
  select exists (
    select 1 from public.system_owner_administrators owner
    where owner.profile_id = auth.uid() and owner.revoked_at is null
  ) into owner_authorized;
  if current_setting('request.jwt.claim.role', true) = 'service_role' then
    owner_authorized := true;
  end if;

  if target_school is null then
    if not owner_authorized then
      raise exception 'System Owner authorization is required.';
    end if;
    return jsonb_build_object(
      'role', 'system_owner',
      'period', jsonb_build_object('start', '2026-01-01', 'end', '2026-12-31'),
      'metrics', jsonb_build_object(
        'total_registered_schools', (select count(*) from public.schools),
        'active_schools', (select count(*) from public.schools where platform_status = 'active'),
        'new_registrations_2026', (select count(*) from public.schools where created_at >= period_start and created_at < period_end),
        'registrations_2025', (select count(*) from public.schools where created_at >= previous_start and created_at < previous_end),
        'platform_activity_2026', (select count(*) from public.platform_runtime_performance_events where created_at >= period_start and created_at < period_end),
        'active_users_2026', (select count(distinct profile_id) from public.platform_runtime_performance_events where created_at >= period_start and created_at < period_end),
        'active_sessions_2026', (select count(distinct session_id) from public.platform_runtime_performance_events where created_at >= period_start and created_at < period_end),
        'feature_adoption', (
          select coalesce(jsonb_agg(jsonb_build_object('feature', feature, 'events', event_count) order by event_count desc), '[]'::jsonb)
          from (
            select case
              when split_part(route, '/', 2) in ('academic-planning','timetable','calendar','attendance','classes','subjects','grades-results','learning','courses-lessons','assignments','curriculum-intelligence') then 'Academics & learning'
              when split_part(route, '/', 2) in ('students','parent-access','guardian-contact-verification') then 'Student & family administration'
              when split_part(route, '/', 2) in ('staff','teachers','accounting-staff') then 'Staff management'
              when split_part(route, '/', 2) = 'finance' then 'Finance'
              when split_part(route, '/', 2) = 'library' then 'Library'
              when split_part(route, '/', 2) in ('behaviour','health','visitors') then 'Wellbeing & campus'
              when split_part(route, '/', 2) in ('messaging','family-communications','support') then 'Communication & support'
              when split_part(route, '/', 2) in ('settings','permissions','website-management','admin-workflows','school-data','setup-health','audit-log') then 'School administration'
              else 'Other'
            end feature, count(*) event_count
            from public.platform_runtime_performance_events
            where created_at >= period_start and created_at < period_end and event_type = 'page'
            group by 1
          ) adoption
        ),
        'operational_events_2026', (select count(*) from public.platform_runtime_performance_events where created_at >= period_start and created_at < period_end and event_type in ('request','database'))
      ),
      'insufficient', jsonb_build_object(
        'feature_adoption', (select count(*) = 0 from public.platform_runtime_performance_events where created_at >= period_start and created_at < period_end and event_type = 'page'),
        'platform_activity', (select count(*) = 0 from public.platform_runtime_performance_events where created_at >= period_start and created_at < period_end)
      )
    );
  end if;

  select membership.role into role_value
  from public.school_memberships membership
  where membership.profile_id = auth.uid() and membership.school_id = target_school
  order by membership.created_at limit 1;
  if role_value is null then raise exception 'You do not belong to this school.'; end if;

  if role_value = 'school_admin' then
    return jsonb_build_object(
      'role','school_admin',
      'period',jsonb_build_object('start','2026-01-01','end','2026-12-31'),
      'metrics',jsonb_build_object(
        'total_students',(select count(*) from public.students where school_id=target_school and status='active'),
        'total_teachers',(select count(*) from public.teacher_profiles where school_id=target_school and employment_status='active'),
        'enrolment_2026',(select count(*) from public.students where school_id=target_school and created_at>=period_start and created_at<period_end),
        'enrolment_2025',(select count(*) from public.students where school_id=target_school and created_at>=previous_start and created_at<previous_end),
        'attendance',(
          select jsonb_build_object('total',count(record.id),'present',count(*) filter(where record.status='present'),'late',count(*) filter(where record.status='late'),'absent',count(*) filter(where record.status='absent'),'excused',count(*) filter(where record.status='excused'))
          from public.attendance_records record join public.attendance_sessions session on session.id=record.session_id and session.school_id=record.school_id
          where record.school_id=target_school and session.attendance_date>= '2026-01-01' and session.attendance_date<'2027-01-01'
        ),
        'academic_performance',(
          select jsonb_build_object('result_count',count(result.id),'average_percentage',round(avg(result.marks/exam.max_marks*100),1))
          from public.exam_results result join public.exams exam on exam.id=result.exam_id and exam.school_id=result.school_id
          where result.school_id=target_school and result.created_at>=period_start and result.created_at<period_end
        ),
        'most_populated_classes',(
          select coalesce(jsonb_agg(jsonb_build_object('class',class_name,'students',student_count) order by student_count desc,class_name), '[]'::jsonb)
          from (
            select school_class.name class_name,count(*) student_count
            from public.class_students roster
            join public.school_classes school_class on school_class.id=roster.class_id and school_class.school_id=roster.school_id
            where roster.school_id=target_school
            group by school_class.name
            order by student_count desc,class_name
            limit 10
          ) top_classes
        ),
        'examinations_2026',(select count(*) from public.exams where school_id=target_school and created_at>=period_start and created_at<period_end),
        'assignments_completed_2026',(select count(*) from public.assignment_submissions where school_id=target_school and submitted_at>=period_start and submitted_at<period_end),
        'fees_collected_2026',(select coalesce(sum(amount),0) from public.student_fee_payments where school_id=target_school and payment_date>= '2026-01-01' and payment_date<'2027-01-01'),
        'outstanding_fees',(
          select coalesce(sum(greatest(0, invoice.amount-invoice.discount_amount+coalesce(adjustments.adjustment_total,0)-coalesce(allocations.payment_total,0))),0)
          from public.student_fee_invoices invoice
          left join (select invoice_id,sum(case when adjustment_type='charge' then amount else -amount end) adjustment_total from public.student_fee_adjustments where school_id=target_school group by invoice_id) adjustments on adjustments.invoice_id=invoice.id
          left join (select invoice_id,sum(amount) payment_total from public.student_fee_payment_allocations where school_id=target_school group by invoice_id) allocations on allocations.invoice_id=invoice.id
          where invoice.school_id=target_school and invoice.status='issued'
        ),
        'library_borrowing_2026',(select count(*) from public.library_checkouts where school_id=target_school and checked_out_at>=period_start and checked_out_at<period_end),
        'department_performance','[]'::jsonb,
        'school_activity',jsonb_build_object(
          'runtime_events',(select count(*) from public.platform_runtime_performance_events where school_id=target_school and created_at>=period_start and created_at<period_end),
          'active_users',(select count(distinct profile_id) from public.platform_runtime_performance_events where school_id=target_school and created_at>=period_start and created_at<period_end)
        )
      ),
      'insufficient',jsonb_build_object(
        'attendance',(select count(*)=0 from public.attendance_records record join public.attendance_sessions session on session.id=record.session_id and session.school_id=record.school_id where record.school_id=target_school and session.attendance_date>= '2026-01-01' and session.attendance_date<'2027-01-01'),
        'academic_performance',(select count(*)=0 from public.exam_results result where result.school_id=target_school and result.created_at>=period_start and result.created_at<period_end),
        'fees',(select count(*)=0 from public.student_fee_payments where school_id=target_school and payment_date>= '2026-01-01' and payment_date<'2027-01-01'),
        'department_performance',true,
        'library',(select count(*)=0 from public.library_checkouts where school_id=target_school and checked_out_at>=period_start and checked_out_at<period_end)
      )
    );
  elsif role_value = 'teacher' then
    select teacher.id into teacher_record from public.teacher_profiles teacher where teacher.school_id=target_school and teacher.profile_id=auth.uid() limit 1;
    if teacher_record is null then raise exception 'No teacher profile is linked to your account.'; end if;
    return jsonb_build_object(
      'role','teacher','period',jsonb_build_object('start','2026-01-01','end','2026-12-31'),
      'metrics',jsonb_build_object(
        'lessons_conducted',(select count(*) from public.attendance_sessions session where session.school_id=target_school and session.session_type='lesson' and session.status in ('submitted','closed') and session.submitted_by=auth.uid() and session.attendance_date>= '2026-01-01' and session.attendance_date<'2027-01-01'),
        'classes_taught',(select count(*) from public.teacher_class_assignments where school_id=target_school and teacher_id=teacher_record),
        'attendance_submitted',(select count(*) from public.attendance_sessions where school_id=target_school and submitted_by=auth.uid() and status in ('submitted','closed') and attendance_date>= '2026-01-01' and attendance_date<'2027-01-01'),
        'examinations_created',(select count(*) from public.exams where school_id=target_school and teacher_id=teacher_record and created_at>=period_start and created_at<period_end),
        'assignments_created',(select count(*) from public.assignments where school_id=target_school and teacher_id=teacher_record and created_at>=period_start and created_at<period_end),
        'student_performance',(
          select jsonb_build_object('result_count',count(result.id),'average_percentage',round(avg(result.marks/exam.max_marks*100),1))
          from public.exam_results result join public.exams exam on exam.id=result.exam_id and exam.school_id=result.school_id
          where result.school_id=target_school and exam.teacher_id=teacher_record and result.created_at>=period_start and result.created_at<period_end
        ),
        'teaching_activity',(select count(*) from public.platform_runtime_performance_events where school_id=target_school and profile_id=auth.uid() and created_at>=period_start and created_at<period_end)
      ),
      'insufficient',jsonb_build_object(
        'lessons',(select count(*)=0 from public.attendance_sessions session where session.school_id=target_school and session.session_type='lesson' and session.status in ('submitted','closed') and session.submitted_by=auth.uid() and session.attendance_date>= '2026-01-01' and session.attendance_date<'2027-01-01'),
        'student_performance',(select count(*)=0 from public.exam_results result join public.exams exam on exam.id=result.exam_id and exam.school_id=result.school_id where result.school_id=target_school and exam.teacher_id=teacher_record and result.created_at>=period_start and result.created_at<period_end)
      )
    );
  elsif role_value = 'student' then
    select student.id into student_record from public.students student where student.school_id=target_school and student.profile_id=auth.uid() limit 1;
    if student_record is null then raise exception 'No student profile is linked to your account.'; end if;
    return jsonb_build_object(
      'role','student','period',jsonb_build_object('start','2026-01-01','end','2026-12-31'),
      'metrics',jsonb_build_object(
        'attendance',(
          select jsonb_build_object('total',count(record.id),'present',count(*) filter(where record.status='present'),'late',count(*) filter(where record.status='late'),'absent',count(*) filter(where record.status='absent'),'excused',count(*) filter(where record.status='excused'),'percentage',round(100.0*count(*) filter(where record.status in ('present','late'))/nullif(count(record.id),0),1))
          from public.attendance_records record join public.attendance_sessions session on session.id=record.session_id and session.school_id=record.school_id
          where record.school_id=target_school and record.student_id=student_record and session.attendance_date>= '2026-01-01' and session.attendance_date<'2027-01-01'
        ),
        'academic_performance',(
          select jsonb_build_object('result_count',count(result.id),'average_percentage',round(avg(result.marks/exam.max_marks*100),1))
          from public.exam_results result join public.exams exam on exam.id=result.exam_id and exam.school_id=result.school_id
          where result.school_id=target_school and result.student_id=student_record and result.created_at>=period_start and result.created_at<period_end
        ),
        'examination_results',(select count(*) from public.exam_results result where result.school_id=target_school and result.student_id=student_record and result.created_at>=period_start and result.created_at<period_end),
        'assignments_completed',(select count(*) from public.assignment_submissions where school_id=target_school and student_id=student_record and submitted_at>=period_start and submitted_at<period_end),
        'library_borrowing',(select count(*) from public.library_checkouts where school_id=target_school and student_id=student_record and checked_out_at>=period_start and checked_out_at<period_end),
        'academic_improvement',(
          select jsonb_build_object('first_average',round(avg(first.marks/first.max_marks*100),1),'latest_average',round(avg(latest.marks/latest.max_marks*100),1))
          from (
            select result.marks,exam.max_marks from public.exam_results result join public.exams exam on exam.id=result.exam_id and exam.school_id=result.school_id
            where result.school_id=target_school and result.student_id=student_record and result.created_at>=period_start and result.created_at<period_end order by exam.exam_at asc limit 1
          ) first cross join (
            select result.marks,exam.max_marks from public.exam_results result join public.exams exam on exam.id=result.exam_id and exam.school_id=result.school_id
            where result.school_id=target_school and result.student_id=student_record and result.created_at>=period_start and result.created_at<period_end order by exam.exam_at desc limit 1
          ) latest
        ),
        'achievements','[]'::jsonb
      ),
      'insufficient',jsonb_build_object(
        'attendance',(select count(*)=0 from public.attendance_records record join public.attendance_sessions session on session.id=record.session_id and session.school_id=record.school_id where record.school_id=target_school and record.student_id=student_record and session.attendance_date>= '2026-01-01' and session.attendance_date<'2027-01-01'),
        'academic_performance',(select count(*)=0 from public.exam_results result where result.school_id=target_school and result.student_id=student_record and result.created_at>=period_start and result.created_at<period_end),
        'improvement',(select count(*)<2 from public.exam_results result where result.school_id=target_school and result.student_id=student_record and result.created_at>=period_start and result.created_at<period_end),
        'achievements',true
      )
    );
  else
    raise exception 'Wrapped 2026 is available to School Admin, Teacher, Student, and System Owner roles.';
  end if;
end;
$$;

revoke all on function public.get_campus_wrapped_2026(uuid) from public, anon;
grant execute on function public.get_campus_wrapped_2026(uuid) to authenticated;

create or replace function public.get_school_readiness_2027(target_school uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  item jsonb;
  items jsonb := '[]'::jsonb;
  complete_count integer;
  critical_count integer;
  recommended_count integer;
begin
  if not public.has_school_role(target_school,array['school_admin']::public.app_role[]) then
    raise exception 'Only School Administrators can inspect the 2027 School Readiness Centre.';
  end if;

  with checks as (
    select * from (values
      ('student_records','Student records','Students','/students','Student administration','Critical',true,
       (select count(*) from public.students where school_id=target_school and status='active'),
       (select max(updated_at) from public.students where school_id=target_school)),
      ('teacher_records','Teacher records','Teaching','/staff','Teaching','Critical',true,
       (select count(*) from public.teacher_profiles where school_id=target_school and employment_status='active'),
       (select max(updated_at) from public.teacher_profiles where school_id=target_school)),
      ('staff_information','Staff information','Human Resources','/staff','Human Resources','Recommended',false,
       (select count(*) from public.staff_profiles where school_id=target_school and employment_status='active' and char_length(trim(employee_number))>0 and char_length(trim(first_name))>0 and char_length(trim(last_name))>0),
       (select max(updated_at) from public.staff_profiles where school_id=target_school)),
      ('classes','Classes','Academic administration','/classes','Academic administration','Critical',true,
       (select count(*) from public.school_classes where school_id=target_school),
       (select max(updated_at) from public.school_classes where school_id=target_school)),
      ('subjects','Subjects','Academic administration','/subjects','Academic administration','Critical',true,
       (select count(*) from public.subjects where school_id=target_school),
       (select max(updated_at) from public.subjects where school_id=target_school)),
      ('class_allocations','Class allocations','Academic administration','/classes','Academic administration','Critical',true,
       (select count(*) from public.class_students where school_id=target_school),
       (select max(enrolled_at::timestamptz) from public.class_students where school_id=target_school)),
      ('timetables','Timetables','Academic administration','/timetable','Academic administration','Critical',true,
       (select count(*) from public.timetable where school_id=target_school),
       (select max(updated_at) from public.timetable where school_id=target_school)),
      ('fee_structures','Fee structures','Finance','/finance','Finance','Critical',true,
       (select count(*) from public.fee_structures where school_id=target_school and (due_date>= '2027-01-01' and due_date<'2028-01-01' or academic_year_id in (select id from public.academic_years where school_id=target_school and name ilike '%2027%'))),
       (select max(updated_at) from public.fee_structures where school_id=target_school)),
      ('academic_calendar','Academic calendar','Academic administration','/calendar','Academic administration','Critical',true,
       (select count(*) from public.academic_calendars where school_id=target_school),
       (select max(updated_at) from public.academic_calendars where school_id=target_school)),
      ('examination_schedules','Examination schedules','Examinations','/grades-results','Examinations','Recommended',false,
       (select count(*) from public.exams where school_id=target_school and exam_at>= '2027-01-01' and exam_at<'2028-01-01'),
       (select max(updated_at) from public.exams where school_id=target_school)),
      ('attendance_configuration','Attendance configuration','Academic administration','/attendance','Academic administration','Critical',true,
       (select count(*) from public.attendance_settings where school_id=target_school),
       (select max(updated_at) from public.attendance_settings where school_id=target_school)),
      ('parent_contact_information','Parent contact information','Student administration','/parent-access','Student administration','Recommended',false,
       (select count(*) from public.parent_profiles where school_id=target_school and (char_length(trim(coalesce(phone,'')))>0 or char_length(trim(coalesce(email,'')))>0)),
       (select max(updated_at) from public.parent_profiles where school_id=target_school)),
      ('school_settings','School settings','School administration','/settings','School administration','Critical',true,
       (select count(*) from public.schools where id=target_school and char_length(trim(name))>0 and char_length(trim(coalesce(timezone,'')))>0 and (char_length(trim(coalesce(address,'')))>0 or char_length(trim(coalesce(contact_email,'')))>0 or char_length(trim(coalesce(contact_phone,'')))>0)),
       (select updated_at from public.schools where id=target_school)),
      ('administrative_documents','Required administrative documents','School administration','/reports','School administration','Recommended',false,
       (select count(*) from public.school_documents where school_id=target_school and status in ('generated','issued')),
       (select max(created_at) from public.school_documents where school_id=target_school))
    ) v(key,label,module,direct_route,responsible_department,priority,critical,recommendation,completed_count,completion_date)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'key',key,'label',label,'module',module,'direct_route',direct_route,
    'responsible_department',responsible_department,'priority',priority,'critical',critical,
    'recommendation',recommendation,
    'status',case when completed_count>0 then 'complete' else 'incomplete' end,
    'complete',completed_count>0,'completion_date',completion_date,
    'detail',case when completed_count>0 then 'Underlying school records verify this requirement.' else 'No verified underlying record currently satisfies this requirement.' end
  ) order by key), '[]'::jsonb) into items from checks;

  select count(*) filter(where (item->>'complete')::boolean) into complete_count from jsonb_array_elements(items) item;
  select count(*) filter(where (item->>'critical')::boolean and not (item->>'complete')::boolean) into critical_count from jsonb_array_elements(items) item;
  select count(*) filter(where (item->>'priority')='Recommended' and not (item->>'complete')::boolean) into recommended_count from jsonb_array_elements(items) item;

  return jsonb_build_object(
    'school_id',target_school,'academic_year','2027',
    'overall_percentage',round(100.0*complete_count/jsonb_array_length(items),1),
    'completed',complete_count,'incomplete',jsonb_array_length(items)-complete_count,
    'critical_issues',critical_count,'recommended_actions',recommended_count,
    'items',items,
    'verified_at',timezone('utc',now())
  );
end;
$$;

revoke all on function public.get_school_readiness_2027(uuid) from public, anon;
grant execute on function public.get_school_readiness_2027(uuid) to authenticated;
