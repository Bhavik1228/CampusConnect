alter table public.library_checkouts
  add column if not exists due_at timestamptz,
  add column if not exists renewal_count integer not null default 0 check (renewal_count between 0 and 3),
  add column if not exists returned_condition text check (returned_condition is null or returned_condition in ('good', 'damaged', 'lost')),
  add column if not exists return_notes text;

update public.library_checkouts
set due_at = checked_out_at + interval '14 days'
where due_at is null;

alter table public.library_checkouts
  alter column due_at set not null;

create table if not exists public.library_settings (
  school_id uuid primary key references public.schools(id) on delete cascade,
  default_loan_days integer not null default 14 check (default_loan_days between 1 and 90),
  max_renewals integer not null default 2 check (max_renewals between 0 and 5),
  allow_student_requests boolean not null default true,
  updated_by uuid references public.profiles(id),
  updated_at timestamptz not null default timezone('utc', now())
);

insert into public.library_settings (school_id)
select id from public.schools
on conflict (school_id) do nothing;

alter table public.library_settings enable row level security;

drop policy if exists "Members read library settings" on public.library_settings;
create policy "Members read library settings"
  on public.library_settings for select to authenticated
  using (public.is_school_member(school_id));

drop policy if exists "Library managers manage settings" on public.library_settings;
create policy "Library managers manage settings"
  on public.library_settings for all to authenticated
  using (public.has_school_role(school_id, array['school_admin', 'academic_coordinator', 'librarian']::public.app_role[]))
  with check (public.has_school_role(school_id, array['school_admin', 'academic_coordinator', 'librarian']::public.app_role[]));

grant select, insert, update, delete on public.library_settings to authenticated;

create or replace function public.save_library_book(
  target_book uuid,
  target_school uuid,
  target_barcode text,
  target_isbn text,
  target_title text,
  target_authors text[],
  target_publisher text,
  target_edition text,
  target_publication_year integer,
  target_cover_url text,
  target_description text,
  target_total_copies integer,
  target_available_copies integer
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  saved_id uuid;
begin
  if not public.has_school_role(target_school, array['school_admin', 'academic_coordinator', 'librarian']::public.app_role[]) then
    raise exception 'Only library staff can manage catalogue records.';
  end if;
  if char_length(trim(coalesce(target_title, ''))) < 1
    or char_length(trim(coalesce(target_title, ''))) > 240
    or target_total_copies < 0
    or target_available_copies < 0
    or target_available_copies > target_total_copies
    or (target_publication_year is not null and target_publication_year not between 1000 and 2200) then
    raise exception 'Check the title, copy counts, and publication year.';
  end if;
  if target_isbn is not null and char_length(target_isbn) not between 10 and 17 then
    raise exception 'Enter a valid ISBN or leave it blank.';
  end if;

  if target_book is null then
    insert into public.school_books (
      school_id, barcode, isbn, title, authors, publisher, edition,
      publication_year, cover_url, description, total_copies,
      available_copies, created_by, updated_by
    ) values (
      target_school, trim(target_barcode), nullif(trim(coalesce(target_isbn, '')), ''),
      trim(target_title), coalesce(target_authors, '{}'::text[]),
      nullif(trim(coalesce(target_publisher, '')), ''),
      nullif(trim(coalesce(target_edition, '')), ''),
      target_publication_year, nullif(trim(coalesce(target_cover_url, '')), ''),
      nullif(trim(coalesce(target_description, '')), ''),
      target_total_copies, target_available_copies, auth.uid(), auth.uid()
    ) returning id into saved_id;
  else
    update public.school_books
    set isbn = nullif(trim(coalesce(target_isbn, '')), ''),
        title = trim(target_title),
        authors = coalesce(target_authors, '{}'::text[]),
        publisher = nullif(trim(coalesce(target_publisher, '')), ''),
        edition = nullif(trim(coalesce(target_edition, '')), ''),
        publication_year = target_publication_year,
        cover_url = nullif(trim(coalesce(target_cover_url, '')), ''),
        description = nullif(trim(coalesce(target_description, '')), ''),
        total_copies = target_total_copies,
        available_copies = target_available_copies,
        updated_by = auth.uid(),
        updated_at = timezone('utc', now())
    where id = target_book and school_id = target_school
    returning id into saved_id;
    if saved_id is null then raise exception 'Book not found in this school.'; end if;
  end if;
  return saved_id;
end;
$$;

revoke all on function public.save_library_book(uuid, uuid, text, text, text, text[], text, text, integer, text, text, integer, integer) from public, anon;
grant execute on function public.save_library_book(uuid, uuid, text, text, text, text[], text, text, integer, text, text, integer, integer) to authenticated;

create or replace function public.checkout_library_book_v2(
  target_book uuid,
  target_student uuid,
  requested_code_hash text,
  loan_days integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  actor uuid := auth.uid();
  book_record public.school_books%rowtype;
  student_record public.students%rowtype;
  settings_record public.library_settings%rowtype;
  checkout_id uuid;
  effective_days integer;
begin
  if actor is null then raise exception 'Sign in to check out a book.'; end if;
  select * into book_record from public.school_books where id = target_book and archived_at is null for update;
  if not found then raise exception 'This book is unavailable.'; end if;
  if not public.has_school_role(book_record.school_id, array['school_admin', 'academic_coordinator', 'librarian']::public.app_role[]) then
    raise exception 'Only library staff can check out books.';
  end if;
  if requested_code_hash is null or requested_code_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'A valid one-time return code is required.';
  end if;
  if book_record.available_copies < 1 then raise exception 'There are no available copies of this book.'; end if;
  select * into student_record
  from public.students
  where id = target_student and school_id = book_record.school_id and status = 'active'
  for share;
  if not found then raise exception 'Choose an active student from this school.'; end if;
  if exists (
    select 1 from public.library_checkouts
    where return_code_hash = requested_code_hash
  ) then raise exception 'This return code has already been used.'; end if;

  select * into settings_record from public.library_settings where school_id = book_record.school_id;
  effective_days := coalesce(loan_days, settings_record.default_loan_days);
  if effective_days not between 1 and 90 then raise exception 'Loan duration must be between 1 and 90 days.'; end if;

  update public.school_books
  set available_copies = available_copies - 1, updated_by = actor, updated_at = timezone('utc', now())
  where id = book_record.id;
  insert into public.library_checkouts (
    school_id, book_id, student_id, return_code_hash, checked_out_by, due_at
  ) values (
    book_record.school_id, book_record.id, student_record.id,
    requested_code_hash, actor, timezone('utc', now()) + make_interval(days => effective_days)
  ) returning id into checkout_id;
  return jsonb_build_object(
    'checkout_id', checkout_id,
    'checked_out_at', timezone('utc', now()),
    'due_at', timezone('utc', now()) + make_interval(days => effective_days)
  );
end;
$$;

revoke all on function public.checkout_library_book_v2(uuid, uuid, text, integer) from public, anon;
grant execute on function public.checkout_library_book_v2(uuid, uuid, text, integer) to authenticated;

create or replace function public.return_library_book_v2(
  return_code text,
  returned_condition text default 'good',
  return_notes text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  actor uuid := auth.uid();
  code_hash text;
  checkout_record public.library_checkouts%rowtype;
  book_record public.school_books%rowtype;
begin
  if actor is null then raise exception 'Sign in to process a book return.'; end if;
  if returned_condition not in ('good', 'damaged', 'lost') then raise exception 'Choose a valid return condition.'; end if;
  if return_code is null or length(regexp_replace(return_code, '[^A-Za-z0-9]', '', 'g')) <> 16 then
    raise exception 'Enter the 16-character return code.';
  end if;
  code_hash := encode(extensions.digest(convert_to(upper(regexp_replace(return_code, '[^A-Za-z0-9]', '', 'g')), 'UTF8'), 'sha256'), 'hex');
  select * into checkout_record
  from public.library_checkouts
  where return_code_hash = code_hash and returned_at is null
  for update;
  if not found then raise exception 'No active checkout matches this code.'; end if;
  if not public.has_school_role(checkout_record.school_id, array['school_admin', 'academic_coordinator', 'librarian']::public.app_role[]) then
    raise exception 'Only library staff can process returns.';
  end if;
  select * into book_record from public.school_books where id = checkout_record.book_id for update;
  update public.library_checkouts
  set returned_by = actor,
      returned_at = timezone('utc', now()),
      returned_condition = returned_condition,
      return_notes = nullif(trim(coalesce(return_notes, '')), '')
  where id = checkout_record.id;
  if returned_condition <> 'lost' then
    update public.school_books
    set available_copies = least(total_copies, available_copies + 1),
        updated_by = actor,
        updated_at = timezone('utc', now())
    where id = book_record.id;
  end if;
  return jsonb_build_object(
    'checkout_id', checkout_record.id,
    'book_title', book_record.title,
    'returned_at', timezone('utc', now()),
    'condition', returned_condition
  );
end;
$$;

revoke all on function public.return_library_book_v2(text, text, text) from public, anon;
grant execute on function public.return_library_book_v2(text, text, text) to authenticated;

create or replace function public.renew_library_book(target_checkout uuid, additional_days integer default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  actor uuid := auth.uid();
  checkout_record public.library_checkouts%rowtype;
  settings_record public.library_settings%rowtype;
  extension_days integer;
begin
  select * into checkout_record
  from public.library_checkouts
  where id = target_checkout and returned_at is null
  for update;
  if not found then raise exception 'This active checkout was not found.'; end if;
  if not public.has_school_role(checkout_record.school_id, array['school_admin', 'academic_coordinator', 'librarian']::public.app_role[]) then
    raise exception 'Only library staff can renew loans.';
  end if;
  select * into settings_record from public.library_settings where school_id = checkout_record.school_id;
  if checkout_record.renewal_count >= settings_record.max_renewals then
    raise exception 'This loan has reached the maximum renewal limit.';
  end if;
  extension_days := coalesce(additional_days, settings_record.default_loan_days);
  if extension_days not between 1 and 90 then raise exception 'Renewal duration must be between 1 and 90 days.'; end if;
  update public.library_checkouts
  set due_at = greatest(due_at, timezone('utc', now())) + make_interval(days => extension_days),
      renewal_count = renewal_count + 1
  where id = checkout_record.id;
  return jsonb_build_object('due_at', checkout_record.due_at + make_interval(days => extension_days), 'renewal_count', checkout_record.renewal_count + 1);
end;
$$;

revoke all on function public.renew_library_book(uuid, integer) from public, anon;
grant execute on function public.renew_library_book(uuid, integer) to authenticated;

create or replace function public.get_library_summary(target_school uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_school_member(target_school) then raise exception 'School membership is required.'; end if;
  return jsonb_build_object(
    'total_titles', (select count(*) from public.school_books where school_id = target_school and archived_at is null),
    'total_copies', (select coalesce(sum(total_copies), 0) from public.school_books where school_id = target_school and archived_at is null),
    'available_copies', (select coalesce(sum(available_copies), 0) from public.school_books where school_id = target_school and archived_at is null),
    'active_loans', (select count(*) from public.library_checkouts where school_id = target_school and returned_at is null),
    'overdue_loans', (select count(*) from public.library_checkouts where school_id = target_school and returned_at is null and due_at < timezone('utc', now())),
    'pending_requests', (select count(*) from public.library_requests where school_id = target_school and status = 'pending')
  );
end;
$$;

revoke all on function public.get_library_summary(uuid) from public, anon;
grant execute on function public.get_library_summary(uuid) to authenticated;

drop policy if exists "Library managers and borrower students read checkouts" on public.library_checkouts;
create policy "Library managers and borrower students read checkouts"
  on public.library_checkouts for select to authenticated
  using (
    public.has_school_role(school_id, array['school_admin', 'academic_coordinator', 'librarian']::public.app_role[])
    or exists (
      select 1 from public.students student
      where student.id = library_checkouts.student_id
        and student.school_id = library_checkouts.school_id
        and student.profile_id = auth.uid()
    )
  );

drop policy if exists "School library managers manage books" on public.school_books;
create policy "School library managers manage books"
  on public.school_books for all to authenticated
  using (public.has_school_role(school_id, array['school_admin', 'academic_coordinator', 'librarian']::public.app_role[]))
  with check (public.has_school_role(school_id, array['school_admin', 'academic_coordinator', 'librarian']::public.app_role[]));

drop policy if exists "Requesters and library managers read requests" on public.library_requests;
create policy "Requesters and library managers read requests"
  on public.library_requests for select to authenticated
  using (
    requester_id = auth.uid()
    or public.has_school_role(school_id, array['school_admin', 'academic_coordinator', 'librarian']::public.app_role[])
  );

create or replace function public.review_library_request(
  target_request uuid,
  decision text,
  decision_message text default ''
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  pending_request public.library_requests%rowtype;
begin
  if decision not in ('approved', 'denied') or char_length(coalesce(decision_message, '')) > 1000 then
    raise exception 'Choose approve or deny and provide a decision note of at most 1000 characters.';
  end if;
  select * into pending_request from public.library_requests where id = target_request for update;
  if not found then raise exception 'The book request was not found.'; end if;
  if not public.has_school_role(pending_request.school_id, array['school_admin', 'academic_coordinator', 'librarian']::public.app_role[]) then
    raise exception 'Only library staff can review book requests.';
  end if;
  if pending_request.status <> 'pending' then raise exception 'This request has already been reviewed.'; end if;
  if decision = 'approved' and pending_request.request_type = 'request'
    and not exists (
      select 1 from public.school_books
      where id = pending_request.book_id and archived_at is null and available_copies > 0
    ) then
    raise exception 'No copies are currently available.';
  end if;
  update public.library_requests
  set status = decision,
      decision_note = trim(coalesce(decision_message, '')),
      reviewed_by = auth.uid(),
      reviewed_at = timezone('utc', now()),
      updated_at = timezone('utc', now())
  where id = pending_request.id;
end;
$$;

revoke all on function public.review_library_request(uuid, text, text) from public, anon;
grant execute on function public.review_library_request(uuid, text, text) to authenticated;

notify pgrst, 'reload schema';
