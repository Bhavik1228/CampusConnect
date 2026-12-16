create or replace function public.record_guardian_contact_verification(
  target_parent uuid,
  contact_channel text,
  next_status text,
  verification_method text,
  verification_note text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  target_school uuid;
  contact_value text;
  normalized_value text;
begin
  if contact_channel is null
    or contact_channel not in ('email', 'phone')
    or next_status is null
    or next_status not in ('unverified', 'verified', 'invalid')
    or char_length(coalesce(verification_note, '')) > 500 then
    raise exception 'Choose a valid contact channel and verification status.';
  end if;

  select parent.school_id,
    case
      when contact_channel = 'email' then nullif(lower(trim(parent.email)), '')
      else nullif(regexp_replace(trim(parent.phone), '\s+', '', 'g'), '')
    end
  into target_school, contact_value
  from public.parent_profiles parent
  where parent.id = target_parent;

  if target_school is null
    or not public.has_school_role(target_school, array['school_admin']::public.app_role[]) then
    raise exception 'Guardian not found or school administrator authorization is required.';
  end if;
  if next_status <> 'unverified' and contact_value is null then
    raise exception 'A contact value is required before it can be verified.';
  end if;
  if next_status <> 'unverified' and (
    verification_method is null
    or verification_method not in ('phone_call', 'email_reply', 'in_person', 'document_review')
    or (contact_channel = 'email' and verification_method = 'phone_call')
    or (contact_channel = 'phone' and verification_method = 'email_reply')
  ) then
    raise exception 'Select a verification method that matches the contact channel.';
  end if;

  normalized_value := case when next_status = 'unverified' then null else contact_value end;

  insert into public.guardian_contact_verifications(
    school_id, parent_id, contact_channel, status, checked_value, verification_method,
    verified_at, verified_by, note, updated_at, updated_by
  ) values (
    target_school, target_parent, contact_channel, next_status, normalized_value,
    case when next_status = 'unverified' then null else verification_method end,
    case when next_status = 'verified' then timezone('utc', now()) else null end,
    case when next_status = 'verified' then auth.uid() else null end,
    trim(coalesce(verification_note, '')), timezone('utc', now()), auth.uid()
  )
  on conflict (school_id, parent_id, contact_channel) do update set
    status = excluded.status,
    checked_value = excluded.checked_value,
    verification_method = excluded.verification_method,
    verified_at = excluded.verified_at,
    verified_by = excluded.verified_by,
    note = excluded.note,
    updated_at = excluded.updated_at,
    updated_by = excluded.updated_by;

  insert into public.guardian_contact_verification_events(
    school_id, parent_id, contact_channel, status, checked_value, verification_method,
    note, checked_by
  ) values (
    target_school, target_parent, contact_channel, next_status, normalized_value,
    case when next_status = 'unverified' then null else verification_method end,
    trim(coalesce(verification_note, '')), auth.uid()
  );
end;
$$;
