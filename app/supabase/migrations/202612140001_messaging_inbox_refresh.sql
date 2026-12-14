create index if not exists messages_school_conversation_cursor_idx
  on public.messages(school_id, conversation_id, created_at desc, id desc);

create or replace function public.send_direct_message(
  target_school uuid,
  target_conversation uuid,
  message_body text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  new_message_id uuid;
begin
  if auth.uid() is null
    or not public.messaging_is_enabled(target_school)
    or not public.can_send_conversation_message(target_school, target_conversation) then
    raise exception 'You are not authorized to send a message in this conversation.';
  end if;

  if char_length(trim(coalesce(message_body, ''))) not between 1 and 10000 then
    raise exception 'Enter a message of 1 to 10,000 characters.';
  end if;

  insert into public.messages (school_id, conversation_id, sender_id, body)
  values (target_school, target_conversation, auth.uid(), trim(message_body))
  returning id into new_message_id;

  update public.conversations
  set updated_at = timezone('utc', now())
  where school_id = target_school
    and id = target_conversation;

  return new_message_id;
end;
$$;

create or replace function public.list_conversation_messages(
  target_conversation uuid,
  target_page_size integer default 50,
  before_message uuid default null
)
returns table (
  id uuid,
  sender_id uuid,
  body text,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  target_school uuid;
  cursor_created_at timestamptz;
begin
  select conversation.school_id into target_school
  from public.conversations conversation
  join public.conversation_members own_member
    on own_member.school_id = conversation.school_id
   and own_member.conversation_id = conversation.id
   and own_member.profile_id = auth.uid()
  where conversation.id = target_conversation
    and public.messaging_is_enabled(conversation.school_id)
    and (
      select count(*)
      from public.conversation_members participants
      where participants.school_id = conversation.school_id
        and participants.conversation_id = conversation.id
    ) = 2
    and exists (
      select 1
      from public.conversation_members other_member
      where other_member.school_id = conversation.school_id
        and other_member.conversation_id = conversation.id
        and other_member.profile_id <> auth.uid()
        and public.can_message_school_profile(conversation.school_id, other_member.profile_id)
    );

  if target_school is null then
    raise exception 'This conversation is unavailable or your access has changed.';
  end if;

  if before_message is not null then
    select message.created_at into cursor_created_at
    from public.messages message
    where message.school_id = target_school
      and message.conversation_id = target_conversation
      and message.id = before_message;

    if cursor_created_at is null then
      raise exception 'The message history cursor is not part of this conversation.';
    end if;
  end if;

  return query
  with message_page as (
    select message.id, message.sender_id, message.body, message.created_at
    from public.messages message
    where message.school_id = target_school
      and message.conversation_id = target_conversation
      and (
        before_message is null
        or (message.created_at, message.id) < (cursor_created_at, before_message)
      )
    order by message.created_at desc, message.id desc
    limit greatest(1, least(coalesce(target_page_size, 50), 100))
  )
  select message_page.id, message_page.sender_id, message_page.body, message_page.created_at
  from message_page
  order by message_page.created_at, message_page.id;
end;
$$;

revoke all on function public.send_direct_message(uuid, uuid, text) from public, anon;
grant execute on function public.send_direct_message(uuid, uuid, text) to authenticated;
revoke all on function public.list_conversation_messages(uuid, integer, uuid) from public, anon;
grant execute on function public.list_conversation_messages(uuid, integer, uuid) to authenticated;

revoke insert on public.messages from authenticated;
grant select on public.messages to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'messages'
    ) then
    alter publication supabase_realtime add table public.messages;
  end if;
end;
$$;
