alter table public.student_credentials
  add column if not exists login_pdf_storage_path text,
  add column if not exists login_pdf_nonce text;

alter table public.student_credentials
  drop constraint if exists student_credentials_login_pdf_archive_check;

alter table public.student_credentials
  add constraint student_credentials_login_pdf_archive_check
  check (
    (login_pdf_storage_path is null and login_pdf_nonce is null)
    or (login_pdf_storage_path is not null and login_pdf_nonce is not null)
  );

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('student-login-pdfs', 'student-login-pdfs', false, 5242880, array['application/octet-stream'])
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;
