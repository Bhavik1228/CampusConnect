create or replace function public.school_record_scope_allowed(
  target_school uuid,
  target_table text,
  target_row jsonb
)
returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  current_membership_id uuid;
  has_scope boolean;
  row_class uuid;
  row_department uuid;
  row_student uuid;
begin
  select membership.id into current_membership_id
  from public.school_memberships membership
  where membership.school_id = target_school and membership.profile_id = auth.uid();
  if current_membership_id is null then return false; end if;
  if public.has_school_role(target_school, array['school_admin']::public.app_role[]) then return true; end if;
  select exists (
    select 1 from public.school_membership_scopes scope
    where scope.school_id = target_school and scope.membership_id = current_membership_id
  ) into has_scope;
  if not has_scope then return true; end if;

  if target_row ? 'class_id' and nullif(target_row ->> 'class_id', '') is not null then
    row_class := (target_row ->> 'class_id')::uuid;
  elsif target_table in ('student_private_profiles', 'student_emergency_contacts', 'student_lifecycle_records') then
    row_student := nullif(target_row ->> 'student_id', '')::uuid;
    select student.class_id into row_class from public.students student
    where student.school_id = target_school and student.id = row_student;
  elsif target_table = 'attendance_records' then
    select session.class_id into row_class
    from public.attendance_sessions session
    where session.school_id = target_school
      and session.id = nullif(target_row ->> 'session_id', '')::uuid;
  elsif target_table = 'school_classes' then
    row_class := nullif(target_row ->> 'id', '')::uuid;
  end if;

  if row_class is not null and exists (
    select 1 from public.school_membership_scopes scope
    where scope.school_id = target_school and scope.membership_id = current_membership_id
      and scope.scope_type = 'class' and scope.scope_id = row_class
  ) then return true; end if;

  if target_row ? 'department_id' and nullif(target_row ->> 'department_id', '') is not null then
    row_department := (target_row ->> 'department_id')::uuid;
  elsif target_table = 'school_departments' then
    row_department := nullif(target_row ->> 'id', '')::uuid;
  elsif target_table = 'teacher_profiles' then
    select staff.department_id into row_department
    from public.staff_profiles staff
    where staff.school_id = target_school
      and staff.id = nullif(target_row ->> 'staff_profile_id', '')::uuid;
  end if;
  return row_department is not null and exists (
    select 1 from public.school_membership_scopes scope
    where scope.school_id = target_school and scope.membership_id = current_membership_id
      and scope.scope_type = 'department' and scope.scope_id = row_department
  );
end;
$$;

drop policy if exists "Members read events" on public.events;
create policy "Members read audience events" on public.events for select to authenticated using (
  public.is_school_member(school_id)
  and (
    public.has_school_role(school_id, array['school_admin']::public.app_role[])
    or audience = 'school'
    or (audience = 'students' and public.has_school_role(school_id, array['student']::public.app_role[]))
    or (audience = 'parents' and public.has_school_role(school_id, array['parent']::public.app_role[]))
    or (audience = 'staff' and public.has_school_role(school_id, array[
      'school_admin', 'teacher', 'academic_coordinator', 'finance_manager', 'accountant',
      'bursar', 'cashier', 'nurse', 'doctor', 'secretary', 'accounts_payable_officer',
      'auditor', 'librarian', 'website_editor', 'website_publisher', 'admissions_officer',
      'hr_staff_administrator', 'transport_manager', 'facilities_manager',
      'it_support_technician', 'safeguarding_officer', 'procurement_officer',
      'compliance_audit_officer'
    ]::public.app_role[]))
    or (audience = 'class' and public.has_school_role(school_id, array[
      'school_admin', 'teacher', 'academic_coordinator'
    ]::public.app_role[]))
  )
);
