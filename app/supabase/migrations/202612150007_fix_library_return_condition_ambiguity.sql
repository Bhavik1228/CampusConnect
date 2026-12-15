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
  if returned_condition not in ('good', 'damaged', 'lost') then
    raise exception 'Choose a valid return condition.';
  end if;
  if return_code is null or length(regexp_replace(return_code, '[^A-Za-z0-9]', '', 'g')) <> 16 then
    raise exception 'Enter the 16-character return code.';
  end if;

  code_hash := encode(
    extensions.digest(
      convert_to(upper(regexp_replace(return_code, '[^A-Za-z0-9]', '', 'g')), 'UTF8'),
      'sha256'
    ),
    'hex'
  );
  select * into checkout_record
  from public.library_checkouts
  where library_checkouts.return_code_hash = code_hash
    and library_checkouts.returned_at is null
  for update;
  if not found then raise exception 'No active checkout matches this code.'; end if;
  if not public.has_school_role(
    checkout_record.school_id,
    array['school_admin', 'academic_coordinator', 'librarian']::public.app_role[]
  ) then
    raise exception 'Only library staff can process returns.';
  end if;

  select * into book_record
  from public.school_books
  where school_books.id = checkout_record.book_id
  for update;

  update public.library_checkouts
  set returned_by = actor,
      returned_at = timezone('utc', now()),
      returned_condition = return_library_book_v2.returned_condition,
      return_notes = nullif(trim(coalesce(return_notes, '')), '')
  where library_checkouts.id = checkout_record.id;

  if return_library_book_v2.returned_condition <> 'lost' then
    update public.school_books
    set available_copies = least(school_books.total_copies, school_books.available_copies + 1),
        updated_by = actor,
        updated_at = timezone('utc', now())
    where school_books.id = book_record.id;
  end if;

  return jsonb_build_object(
    'checkout_id', checkout_record.id,
    'book_title', book_record.title,
    'returned_at', timezone('utc', now()),
    'condition', return_library_book_v2.returned_condition
  );
end;
$$;

revoke all on function public.return_library_book_v2(text, text, text) from public, anon;
grant execute on function public.return_library_book_v2(text, text, text) to authenticated;

notify pgrst, 'reload schema';
