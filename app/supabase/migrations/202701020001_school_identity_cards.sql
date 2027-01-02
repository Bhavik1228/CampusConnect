create table public.school_identity_cards (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  card_type text not null check (card_type in ('student','staff','temporary_access')),
  holder_type text not null check (holder_type in ('student','staff','temporary')),
  holder_id uuid,
  holder_profile_id uuid references public.profiles(id) on delete set null,
  holder_name text not null check (char_length(trim(holder_name)) between 1 and 160),
  holder_identifier text not null default '',
  holder_secondary text not null default '',
  holder_role text not null default '',
  temporary_organization text not null default '',
  temporary_purpose text not null default '',
  card_number text not null,
  qr_token uuid not null default gen_random_uuid(),
  barcode_value text not null,
  status text not null default 'active'
    check (status in ('active','lost','replaced','revoked','expired')),
  issued_at timestamptz not null default timezone('utc', now()),
  expires_at timestamptz,
  valid_from timestamptz,
  valid_until timestamptz,
  replaced_by uuid,
  revoked_at timestamptz,
  template_json jsonb not null default '{}'::jsonb,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (school_id, id),
  unique (school_id, card_number),
  unique (school_id, barcode_value),
  unique (school_id, qr_token),
  foreign key (school_id, replaced_by)
    references public.school_identity_cards(school_id, id) on delete set null (replaced_by),
  check (
    (holder_type = 'student' and card_type = 'student' and holder_id is not null)
    or (holder_type = 'staff' and card_type = 'staff' and holder_id is not null)
    or (holder_type = 'temporary' and card_type = 'temporary_access' and holder_id is null)
  )
);

create table public.school_identity_card_events (
  id bigint generated always as identity primary key,
  school_id uuid not null references public.schools(id) on delete cascade,
  card_id uuid not null,
  event_type text not null check (event_type in ('issued','replaced','lost','revoked','expired','downloaded','attendance_marked')),
  event_note text not null default '',
  actor_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  foreign key (school_id, card_id)
    references public.school_identity_cards(school_id, id) on delete cascade
);

create table public.school_identity_card_scans (
  id bigint generated always as identity primary key,
  school_id uuid not null references public.schools(id) on delete cascade,
  card_id uuid,
  lookup_value text not null,
  lookup_result text not null check (lookup_result in ('found','not_found','inactive','attendance_marked')),
  scanned_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  foreign key (school_id, card_id)
    references public.school_identity_cards(school_id, id) on delete set null (card_id)
);

create index school_identity_cards_school_status_idx
  on public.school_identity_cards(school_id, status, issued_at desc);
create index school_identity_cards_holder_idx
  on public.school_identity_cards(school_id, holder_type, holder_id);
create index school_identity_card_events_card_idx
  on public.school_identity_card_events(school_id, card_id, created_at desc);
create index school_identity_card_scans_school_idx
  on public.school_identity_card_scans(school_id, created_at desc);

alter table public.school_identity_cards enable row level security;
alter table public.school_identity_card_events enable row level security;
alter table public.school_identity_card_scans enable row level security;

revoke all on public.school_identity_cards, public.school_identity_card_events, public.school_identity_card_scans
  from public, anon, authenticated;

create policy "School admins read identity cards"
  on public.school_identity_cards for select to authenticated
  using (public.has_school_role(school_id, array['school_admin']::public.app_role[]));
create policy "School admins manage identity cards"
  on public.school_identity_cards for all to authenticated
  using (public.has_school_role(school_id, array['school_admin']::public.app_role[]))
  with check (public.has_school_role(school_id, array['school_admin']::public.app_role[]));
create policy "School admins read identity card events"
  on public.school_identity_card_events for select to authenticated
  using (public.has_school_role(school_id, array['school_admin']::public.app_role[]));
create policy "School admins read identity card scans"
  on public.school_identity_card_scans for select to authenticated
  using (public.has_school_role(school_id, array['school_admin']::public.app_role[]));

grant select, insert, update, delete on public.school_identity_cards to authenticated;
grant select on public.school_identity_card_events, public.school_identity_card_scans to authenticated;

create or replace function public.issue_school_identity_card(
  target_school uuid,
  target_card_type text,
  target_holder_id uuid default null,
  temporary_name text default null,
  temporary_organization text default null,
  temporary_purpose text default null,
  valid_from timestamptz default null,
  valid_until timestamptz default null,
  template_json jsonb default '{}'::jsonb
)
returns public.school_identity_cards
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  card_record public.school_identity_cards%rowtype;
  holder_name_value text;
  holder_identifier_value text;
  holder_secondary_value text;
  holder_role_value text;
  holder_profile_id_value uuid;
  holder_type_value text;
  card_number_value text;
  barcode_value_value text;
  random_suffix text;
begin
  if not public.has_school_role(target_school, array['school_admin']::public.app_role[]) then
    raise exception 'Only a school administrator can issue identity cards.';
  end if;
  if target_card_type not in ('student','staff','temporary_access') then
    raise exception 'Choose a valid identity card type.';
  end if;
  random_suffix := upper(substr(replace(gen_random_uuid()::text,'-',''),1,8));

  if target_card_type = 'student' then
    holder_type_value := 'student';
    select student.first_name || ' ' || student.last_name,
      student.student_number,
      coalesce(school_class.name, ''),
      '',
      student.profile_id
    into holder_name_value, holder_identifier_value, holder_secondary_value, holder_role_value, holder_profile_id_value
    from public.students student
    left join public.school_classes school_class
      on school_class.school_id = student.school_id and school_class.id = student.class_id
    where student.school_id = target_school and student.id = target_holder_id;
    if holder_name_value is null then raise exception 'The selected student was not found.'; end if;
    card_number_value := 'STU-' || holder_identifier_value || '-' || random_suffix;
  elsif target_card_type = 'staff' then
    holder_type_value := 'staff';
    select staff.first_name || ' ' || staff.last_name,
      staff.employee_number,
      coalesce(department.name, ''),
      coalesce(staff.job_title, ''),
      staff.profile_id
    into holder_name_value, holder_identifier_value, holder_secondary_value, holder_role_value, holder_profile_id_value
    from public.staff_profiles staff
    left join public.school_departments department
      on department.school_id = staff.school_id and department.id = staff.department_id
    where staff.school_id = target_school and staff.id = target_holder_id;
    if holder_name_value is null then raise exception 'The selected staff record was not found.'; end if;
    card_number_value := 'STA-' || holder_identifier_value || '-' || random_suffix;
  else
    holder_type_value := 'temporary';
    holder_name_value := trim(coalesce(temporary_name, ''));
    if holder_name_value = '' then raise exception 'Enter the temporary access holder name.'; end if;
    holder_identifier_value := 'TEMP-' || random_suffix;
    holder_secondary_value := trim(coalesce(temporary_organization, ''));
    holder_role_value := 'Temporary access';
    holder_profile_id_value := null;
    card_number_value := 'ACC-' || random_suffix;
  end if;

  barcode_value_value := 'CC-' || upper(substr(replace(target_school::text,'-',''),1,8)) || '-' || card_number_value;

  insert into public.school_identity_cards (
    school_id, card_type, holder_type, holder_id, holder_profile_id,
    holder_name, holder_identifier, holder_secondary, holder_role,
    temporary_organization, temporary_purpose, card_number, barcode_value,
    expires_at, valid_from, valid_until, template_json, created_by
  ) values (
    target_school, target_card_type, holder_type_value,
    case when target_card_type in ('student','staff') then target_holder_id else null end,
    holder_profile_id_value,
    holder_name_value, holder_identifier_value, holder_secondary_value, holder_role_value,
    case when target_card_type = 'temporary_access' then trim(coalesce(temporary_organization,'')) else '' end,
    case when target_card_type = 'temporary_access' then trim(coalesce(temporary_purpose,'')) else '' end,
    card_number_value, barcode_value_value,
    case when target_card_type = 'temporary_access' then valid_until else valid_until end,
    valid_from, valid_until,
    coalesce(template_json,'{}'::jsonb), auth.uid()
  ) returning * into card_record;

  insert into public.school_identity_card_events(
    school_id, card_id, event_type, event_note, actor_id
  ) values (
    target_school, card_record.id, 'issued',
    format('%s card issued.', target_card_type), auth.uid()
  );
  return card_record;
end;
$$;

create or replace function public.lookup_school_identity_card(
  target_school uuid,
  lookup_value text
)
returns table (
  card_id uuid,
  card_type text,
  holder_type text,
  holder_id uuid,
  holder_name text,
  holder_identifier text,
  holder_secondary text,
  holder_role text,
  temporary_organization text,
  temporary_purpose text,
  card_number text,
  qr_token uuid,
  barcode_value text,
  status text,
  expires_at timestamptz,
  valid_from timestamptz,
  valid_until timestamptz,
  template_json jsonb,
  student_number text,
  class_id uuid,
  class_name text,
  student_status text,
  staff_employee_number text,
  department_name text,
  staff_status text
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  normalized text := trim(coalesce(lookup_value,''));
  found_card public.school_identity_cards%rowtype;
begin
  if not public.has_school_role(target_school, array['school_admin']::public.app_role[]) then
    raise exception 'Only a school administrator can look up identity cards.';
  end if;
  select card.* into found_card
  from public.school_identity_cards card
  where card.school_id = target_school
    and (
      card.card_number = normalized
      or card.barcode_value = normalized
      or card.qr_token::text = normalized
    )
  limit 1;
  if found_card.id is null then
    insert into public.school_identity_card_scans(
      school_id, lookup_value, lookup_result, scanned_by
    ) values (target_school, normalized, 'not_found', auth.uid());
    return;
  end if;
  insert into public.school_identity_card_scans(
    school_id, card_id, lookup_value, lookup_result, scanned_by
  ) values (
    target_school, found_card.id, normalized,
    case when found_card.status = 'active' then 'found' else 'inactive' end,
    auth.uid()
  );
  return query
  select
    found_card.id, found_card.card_type, found_card.holder_type, found_card.holder_id,
    found_card.holder_name, found_card.holder_identifier, found_card.holder_secondary,
    found_card.holder_role, found_card.temporary_organization, found_card.temporary_purpose,
    found_card.card_number, found_card.qr_token, found_card.barcode_value,
    found_card.status, found_card.expires_at, found_card.valid_from, found_card.valid_until,
    found_card.template_json,
    student.student_number, student.class_id, school_class.name, student.status::text,
    staff.employee_number, department.name, staff.employment_status
  from (select 1) seed
  left join public.students student
    on found_card.holder_type = 'student' and student.school_id = target_school and student.id = found_card.holder_id
  left join public.school_classes school_class
    on school_class.school_id = target_school and school_class.id = student.class_id
  left join public.staff_profiles staff
    on found_card.holder_type = 'staff' and staff.school_id = target_school and staff.id = found_card.holder_id
  left join public.school_departments department
    on department.school_id = target_school and department.id = staff.department_id;
end;
$$;

create or replace function public.mark_school_identity_card_attendance(
  target_school uuid,
  lookup_value text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  card_record public.school_identity_cards%rowtype;
  student_record public.students%rowtype;
  session_id_value uuid;
  target_class_id uuid;
begin
  if not public.has_school_role(target_school, array['school_admin']::public.app_role[]) then
    raise exception 'Only a school administrator can mark identity-card attendance.';
  end if;
  select card.* into card_record
  from public.school_identity_cards card
  where card.school_id = target_school
    and (card.card_number = trim(lookup_value) or card.barcode_value = trim(lookup_value)
      or card.qr_token::text = trim(lookup_value))
  limit 1;
  if card_record.id is null then raise exception 'Identity card not found.'; end if;
  if card_record.status <> 'active' then raise exception 'This identity card is not active.'; end if;
  if card_record.holder_type <> 'student' then raise exception 'Only student ID cards can mark attendance.'; end if;
  select student.* into student_record
  from public.students student
  where student.school_id = target_school and student.id = card_record.holder_id;
  if student_record.id is null then raise exception 'The student record is unavailable.'; end if;
  target_class_id := student_record.class_id;
  if target_class_id is null then raise exception 'This student is not assigned to a class.'; end if;
  select session.id into session_id_value
  from public.attendance_sessions session
  where session.school_id = target_school and session.class_id = target_class_id
    and session.attendance_date = current_date and session.session_type = 'daily'
  order by session.created_at desc limit 1;
  if session_id_value is null then
    insert into public.attendance_sessions(
      school_id, class_id, attendance_date, recorded_by, session_type, status
    ) values (
      target_school, target_class_id, current_date, auth.uid(), 'daily', 'open'
    ) returning id into session_id_value;
  end if;
  insert into public.attendance_records(
    school_id, session_id, student_id, status, note
  ) values (
    target_school, session_id_value, student_record.id, 'present', 'Marked by student ID card scan.'
  )
  on conflict (session_id, student_id) do update set
    status = 'present',
    note = 'Marked by student ID card scan.',
    updated_at = timezone('utc', now());
  insert into public.school_identity_card_scans(
    school_id, card_id, lookup_value, lookup_result, scanned_by
  ) values (
    target_school, card_record.id, trim(lookup_value), 'attendance_marked', auth.uid()
  );
  insert into public.school_identity_card_events(
    school_id, card_id, event_type, event_note, actor_id
  ) values (
    target_school, card_record.id, 'attendance_marked',
    format('Attendance marked present for %s.', student_record.first_name || ' ' || student_record.last_name),
    auth.uid()
  );
  return jsonb_build_object(
    'attendanceMarked', true,
    'sessionId', session_id_value,
    'studentId', student_record.id,
    'studentName', student_record.first_name || ' ' || student_record.last_name,
    'status', 'present'
  );
end;
$$;

revoke all on function public.issue_school_identity_card(uuid,text,uuid,text,text,text,timestamptz,timestamptz,jsonb) from public, anon;
revoke all on function public.lookup_school_identity_card(uuid,text) from public, anon;
revoke all on function public.mark_school_identity_card_attendance(uuid,text) from public, anon;
grant execute on function public.issue_school_identity_card(uuid,text,uuid,text,text,text,timestamptz,timestamptz,jsonb) to authenticated;
grant execute on function public.lookup_school_identity_card(uuid,text) to authenticated;
grant execute on function public.mark_school_identity_card_attendance(uuid,text) to authenticated;
