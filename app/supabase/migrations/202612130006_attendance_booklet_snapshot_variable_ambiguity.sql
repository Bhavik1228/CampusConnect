create or replace function public.create_attendance_booklet_snapshot(
  target_school uuid,
  target_class uuid,
  target_academic_year uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  school_record public.schools%rowtype;
  class_record public.school_classes%rowtype;
  year_record public.academic_years%rowtype;
  tutor_record public.teacher_profiles%rowtype;
  v_booklet_id uuid;
  snapshot_students jsonb;
  generated_time timestamptz := now();
begin
  if target_school is null
    or target_class is null
    or target_academic_year is null
    or not public.can_manage_timetable(target_school) then
    raise exception 'Only academic managers can create attendance booklets.';
  end if;

  select * into school_record
  from public.schools school
  where school.id = target_school;
  if not found then
    raise exception 'The selected school does not exist.';
  end if;

  select * into class_record
  from public.school_classes target
  where target.school_id = target_school
    and target.id = target_class;
  if not found then
    raise exception 'The selected class does not belong to this school.';
  end if;

  select * into year_record
  from public.academic_years target
  where target.school_id = target_school
    and target.id = target_academic_year
    and target.is_current;
  if not found then
    raise exception 'Choose the current academic year before creating a booklet.';
  end if;

  if class_record.calendar_id <> year_record.calendar_id then
    raise exception 'The selected class and academic year belong to different calendars.';
  end if;

  if class_record.academic_year_id is not null
    and class_record.academic_year_id <> target_academic_year then
    raise exception 'The selected class is not assigned to the current academic year.';
  end if;

  if class_record.tutor_teacher_id is null then
    raise exception 'Assign a form tutor to the class before creating its attendance booklet.';
  end if;

  select * into tutor_record
  from public.teacher_profiles teacher
  where teacher.school_id = target_school
    and teacher.id = class_record.tutor_teacher_id
    and teacher.status = 'active'
    and teacher.employment_status = 'active';
  if not found then
    raise exception 'The assigned form tutor is not active. Assign an active teacher before creating the booklet.';
  end if;

  if not exists (
    select 1
    from public.class_students roster
    join public.students student
      on student.school_id = roster.school_id
     and student.id = roster.student_id
    where roster.school_id = target_school
      and roster.class_id = target_class
  ) then
    raise exception 'The selected class has no enrolled students.';
  end if;

  insert into public.attendance_booklets (
    school_id, class_id, academic_year_id, school_name, logo_path, primary_color,
    class_name, academic_year_name, academic_year_start_date, academic_year_end_date,
    form_tutor_name, generated_at, generated_by
  )
  values (
    target_school, target_class, target_academic_year, school_record.name,
    school_record.logo_path, school_record.primary_color, class_record.name,
    year_record.name, year_record.start_date, year_record.end_date,
    concat_ws(' ', tutor_record.first_name, tutor_record.last_name), generated_time, auth.uid()
  )
  returning id into v_booklet_id;

  insert into public.attendance_booklet_students (
    school_id, booklet_id, roster_order, student_id, first_name, last_name, student_number
  )
  select target_school, v_booklet_id,
    row_number() over (order by student.last_name, student.first_name, student.student_number)::integer,
    student.id, student.first_name, student.last_name, student.student_number
  from public.class_students roster
  join public.students student
    on student.school_id = roster.school_id
   and student.id = roster.student_id
  where roster.school_id = target_school
    and roster.class_id = target_class;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', snapshot.student_id,
        'first_name', snapshot.first_name,
        'last_name', snapshot.last_name,
        'student_number', snapshot.student_number
      ) order by snapshot.roster_order
    ),
    '[]'::jsonb
  )
  into snapshot_students
  from public.attendance_booklet_students snapshot
  where snapshot.school_id = target_school
    and snapshot.booklet_id = v_booklet_id;

  return jsonb_build_object(
    'id', v_booklet_id,
    'school_name', school_record.name,
    'logo_path', school_record.logo_path,
    'primary_color', school_record.primary_color,
    'class_id', target_class,
    'class_name', class_record.name,
    'academic_year_id', year_record.id,
    'academic_year_name', year_record.name,
    'academic_year_start_date', year_record.start_date,
    'academic_year_end_date', year_record.end_date,
    'form_tutor_name', concat_ws(' ', tutor_record.first_name, tutor_record.last_name),
    'generated_at', generated_time,
    'students', snapshot_students
  );
end;
$$;

revoke all on function public.create_attendance_booklet_snapshot(uuid, uuid, uuid) from public, anon;
grant execute on function public.create_attendance_booklet_snapshot(uuid, uuid, uuid) to authenticated;

notify pgrst, 'reload schema';
