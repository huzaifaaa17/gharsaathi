-- GharSaathi: apply to the HOSTED project via Dashboard > SQL Editor (one run).
-- Requires parts 1 and 2. Safe to run once only: it stops with an error (and changes nothing) if already applied.

-- ===================== 20261211000700_messaging_v2.sql =====================
-- =============================================================================
-- 17. Messaging v2: attachments, previews, message notifications, safety.
--
-- Builds on migration 6 (conversations, messages, read pointers, unread
-- counts, RLS, Realtime). Nothing is dropped; existing messages are kept.
--
-- Attachments
--   * Private bucket 'chat-attachments' (10 MB; JPEG/PNG/WebP/PDF only).
--     Path: {conversation_id}/{uploader_id}/{random}.{ext}
--   * Storage RLS: only a participant of that conversation may upload, and only
--     into their own sub-folder; only participants may read; the uploader may
--     delete a file only while it is not attached to a message. No updates.
--   * Files are attached through public.send_message(), which checks the file
--     is in the right folder, really uploaded, of an allowed type and size,
--     not attached elsewhere, and not named like an identity document.
--   * Identity documents live in a separate bucket ('identity-documents') whose
--     policies are untouched; chat can never reference that bucket.
--
-- CNIC protection (best effort, server-side)
--   * Attachment names that look like identity documents (CNIC, NICOP, NADRA,
--     ID card, a 13-digit CNIC number, Urdu "shanakhti") are refused.
--   * Message text containing a CNIC-format number is refused.
--   These checks look at names and text, not at image contents; the UI also
--   tells users never to share identity documents in chat.
--
-- Notifications: the recipient gets ONE unread "message.new" notification per
-- conversation (updated with the count), cleared when they read the chat.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Messages: attachment count; body may be empty when files are attached.
-- -----------------------------------------------------------------------------
alter table public.messages
  add column attachment_count smallint not null default 0 check (attachment_count between 0 and 5),
  drop constraint messages_body_check,
  add constraint messages_body_check check (
    char_length(body) <= 4000
    and (char_length(btrim(body)) >= 1 or attachment_count > 0));

-- Conversation list preview.
alter table public.conversations
  add column last_message_preview   text check (char_length(last_message_preview) <= 140),
  add column last_message_sender_id uuid references auth.users (id) on delete set null;
create index conversations_last_sender_idx on public.conversations (last_message_sender_id);

-- Backfill previews from existing history (no data is removed).
update public.conversations c
set last_message_preview = left(regexp_replace(btrim(m.body), '\s+', ' ', 'g'), 140),
    last_message_sender_id = m.sender_id
from (
  select distinct on (conversation_id) conversation_id, body, sender_id
  from public.messages
  order by conversation_id, created_at desc, id desc
) m
where m.conversation_id = c.id;

-- -----------------------------------------------------------------------------
-- Safety guard on every message insert (RPC or direct insert).
-- -----------------------------------------------------------------------------
create function private.contains_cnic_number(p_text text)
returns boolean
language sql immutable set search_path = ''
as $$
  select coalesce(p_text, '') ~ '(^|[^0-9])[0-9]{5}[- ]?[0-9]{7}[- ]?[0-9]([^0-9]|$)';
$$;
revoke all on function private.contains_cnic_number(text) from public, anon, authenticated;

create function private.guard_message_insert()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if private.contains_cnic_number(new.body) then
    raise exception 'For your safety, CNIC numbers cannot be shared in chat.' using errcode = '22023';
  end if;
  -- Anti-spam: at most 30 messages a minute per sender.
  if (select count(*) from public.messages
      where sender_id = new.sender_id and created_at > now() - interval '1 minute') >= 30 then
    raise exception 'You are sending messages too quickly. Please wait a moment.' using errcode = '55000';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_message_insert() from public, anon, authenticated;

create trigger messages_guard
  before insert on public.messages
  for each row execute function private.guard_message_insert();

-- Previews, read pointer of the sender, and the recipient's notification.
create or replace function private.after_message_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c public.conversations;
  v_recipient uuid;
  v_sender_name text;
  v_unread integer;
begin
  update public.conversations c
  set last_message_at = new.created_at,
      last_message_preview = case
        when char_length(btrim(new.body)) > 0 then left(regexp_replace(btrim(new.body), '\s+', ' ', 'g'), 140)
        else '📎 Attachment' end,
      last_message_sender_id = new.sender_id,
      customer_last_read_at = case when new.sender_id = c.customer_id then new.created_at else c.customer_last_read_at end,
      provider_last_read_at = case when new.sender_id = c.provider_id then new.created_at else c.provider_last_read_at end
  where c.id = new.conversation_id
  returning * into v_c;

  v_recipient := case when new.sender_id = v_c.customer_id then v_c.provider_id else v_c.customer_id end;
  select coalesce(display_name, 'Someone') into v_sender_name from public.profiles where id = new.sender_id;
  select count(*) into v_unread
  from public.messages m
  where m.conversation_id = new.conversation_id and m.sender_id <> v_recipient
    and m.created_at > coalesce(case when v_recipient = v_c.customer_id then v_c.customer_last_read_at
                                     else v_c.provider_last_read_at end, '-infinity'::timestamptz);

  -- One unread notification per conversation: refresh it, or create it.
  update public.notifications
  set title = 'New message from ' || left(v_sender_name, 80),
      body = case when v_unread > 1 then v_unread || ' unread messages' else 'You have a new message.' end,
      data = jsonb_build_object('conversation_id', new.conversation_id, 'count', v_unread),
      created_at = now()
  where user_id = v_recipient and type = 'message.new' and read_at is null
    and data ->> 'conversation_id' = new.conversation_id::text;
  if not found then
    insert into public.notifications (user_id, type, title, body, link, data)
    values (v_recipient, 'message.new', 'New message from ' || left(v_sender_name, 80), 'You have a new message.',
            '/messages/' || new.conversation_id,
            jsonb_build_object('conversation_id', new.conversation_id, 'count', 1));
  end if;
  return new;
end;
$$;

create index notifications_message_idx on public.notifications (user_id, ((data ->> 'conversation_id')))
  where type = 'message.new' and read_at is null;

-- Reading a conversation also clears its message notification.
create or replace function public.mark_conversation_read(p_conversation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  update public.conversations
  set customer_last_read_at = case when customer_id = v_uid then now() else customer_last_read_at end,
      provider_last_read_at = case when provider_id = v_uid then now() else provider_last_read_at end
  where id = p_conversation_id and v_uid in (customer_id, provider_id);
  if not found then
    raise exception 'Conversation not found' using errcode = '42501';
  end if;
  update public.notifications set read_at = now()
  where user_id = v_uid and type = 'message.new' and read_at is null
    and data ->> 'conversation_id' = p_conversation_id::text;
end;
$$;

-- -----------------------------------------------------------------------------
-- Attachments
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('chat-attachments', 'chat-attachments', false, 10485760,
        array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do nothing;

create table public.message_attachments (
  id              bigint generated always as identity primary key,
  message_id      bigint not null references public.messages (id) on delete cascade,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  uploader_id     uuid not null references auth.users (id) on delete cascade,
  storage_path    text not null unique,
  file_name       text not null check (char_length(file_name) between 1 and 120),
  mime_type       text not null check (mime_type in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  size_bytes      integer not null check (size_bytes between 1 and 10485760),
  created_at      timestamptz not null default now()
);
create index message_attachments_message_idx on public.message_attachments (message_id);
create index message_attachments_conversation_idx on public.message_attachments (conversation_id);
create index message_attachments_uploader_idx on public.message_attachments (uploader_id);

alter table public.message_attachments enable row level security;
create policy "message_attachments: participants read" on public.message_attachments
  for select to authenticated
  using (private.is_conversation_participant(conversation_id));
revoke all on public.message_attachments from anon;
revoke insert, update, delete, truncate on public.message_attachments from authenticated;
grant select on public.message_attachments to authenticated;

-- The conversation a chat file belongs to, from its path (null if malformed).
create function private.chat_file_conversation(p_name text)
returns uuid
language sql immutable set search_path = ''
as $$
  select case
    when p_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[A-Za-z0-9_-]{8,64}\.(jpg|jpeg|png|webp|pdf)$'
    then split_part(p_name, '/', 1)::uuid
  end;
$$;
grant execute on function private.chat_file_conversation(text) to authenticated;

create policy "chat-attachments: participant upload to own folder" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'chat-attachments'
    and split_part(name, '/', 2) = (select auth.uid())::text
    and private.is_conversation_participant(private.chat_file_conversation(name))
    and private.is_active_account((select auth.uid()))
  );

create policy "chat-attachments: participants read" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'chat-attachments'
    and private.is_conversation_participant(private.chat_file_conversation(name))
  );

create function private.is_chat_file_attached(p_name text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.message_attachments where storage_path = p_name);
$$;
revoke all on function private.is_chat_file_attached(text) from public, anon;
grant execute on function private.is_chat_file_attached(text) to authenticated;

create policy "chat-attachments: uploader delete unsent" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'chat-attachments'
    and split_part(name, '/', 2) = (select auth.uid())::text
    and not private.is_chat_file_attached(name)
  );
-- No UPDATE policy: files are never replaced in place.

create function private.looks_like_identity_document(p_file_name text)
returns boolean
language sql immutable set search_path = ''
as $$
  select lower(coalesce(p_file_name, '')) ~ '(cnic|nicop|nadra|smart[ _.-]?card|national[ _.-]?id|identity[ _.-]?card|id[ _.-]?card|شناختی)'
      or private.contains_cnic_number(p_file_name)
      or regexp_replace(coalesce(p_file_name, ''), '[^0-9]', '', 'g') ~ '^[0-9]{13}$';
$$;
revoke all on function private.looks_like_identity_document(text) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- RPC: send a message with optional attachments, in one transaction.
-- p_attachments: [{"path": "...", "name": "original file name"}, ...] (max 5)
-- -----------------------------------------------------------------------------
create function public.send_message(p_conversation_id uuid, p_body text default '', p_attachments jsonb default '[]')
returns public.messages
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_body text := coalesce(p_body, '');
  v_items jsonb := coalesce(p_attachments, '[]'::jsonb);
  v_item jsonb;
  v_path text;
  v_name text;
  v_mime text;
  v_size bigint;
  v_msg public.messages;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if not private.is_conversation_participant(p_conversation_id) then
    raise exception 'Conversation not found' using errcode = '42501';
  end if;
  if not private.is_active_account(v_uid) then
    raise exception 'Account is suspended' using errcode = '42501';
  end if;
  if jsonb_typeof(v_items) <> 'array' or jsonb_array_length(v_items) > 5 then
    raise exception 'Attach at most 5 files' using errcode = '22023';
  end if;
  if char_length(btrim(v_body)) = 0 and jsonb_array_length(v_items) = 0 then
    raise exception 'Write a message or attach a file' using errcode = '22023';
  end if;

  -- Validate every file before writing anything.
  for v_item in select * from jsonb_array_elements(v_items) loop
    v_path := v_item ->> 'path';
    v_name := btrim(coalesce(v_item ->> 'name', ''));
    if private.chat_file_conversation(v_path) is distinct from p_conversation_id
       or split_part(v_path, '/', 2) <> v_uid::text then
      raise exception 'Attachment must be uploaded to this conversation' using errcode = '42501';
    end if;
    if char_length(v_name) not between 1 and 120 then
      raise exception 'Attachment names must be 1 to 120 characters' using errcode = '22023';
    end if;
    if private.looks_like_identity_document(v_name) then
      raise exception 'Identity documents (CNIC) cannot be shared in chat.' using errcode = '22023';
    end if;
    select o.metadata ->> 'mimetype', (o.metadata ->> 'size')::bigint into v_mime, v_size
    from storage.objects o where o.bucket_id = 'chat-attachments' and o.name = v_path;
    if not found then
      raise exception 'Attachment has not been uploaded' using errcode = '22023';
    end if;
    if v_mime is null or v_mime not in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf') then
      raise exception 'Only JPEG, PNG, WebP images and PDF documents can be attached' using errcode = '22023';
    end if;
    if v_size is null or v_size not between 1 and 10485760 then
      raise exception 'Attachments must be at most 10 MB' using errcode = '22023';
    end if;
    if private.is_chat_file_attached(v_path) then
      raise exception 'This file is already attached to a message' using errcode = '23505';
    end if;
  end loop;
  if (select count(distinct e ->> 'path') from jsonb_array_elements(v_items) e) <> jsonb_array_length(v_items) then
    raise exception 'Each attachment must be a different file' using errcode = '22023';
  end if;

  insert into public.messages (conversation_id, sender_id, body, attachment_count)
  values (p_conversation_id, v_uid, v_body, jsonb_array_length(v_items))
  returning * into v_msg;

  insert into public.message_attachments (message_id, conversation_id, uploader_id, storage_path, file_name, mime_type, size_bytes)
  select v_msg.id, p_conversation_id, v_uid, e ->> 'path', btrim(e ->> 'name'),
         o.metadata ->> 'mimetype', (o.metadata ->> 'size')::integer
  from jsonb_array_elements(v_items) e
  join storage.objects o on o.bucket_id = 'chat-attachments' and o.name = e ->> 'path';

  return v_msg;
end;
$$;
revoke all on function public.send_message(uuid, text, jsonb) from public, anon;
grant execute on function public.send_message(uuid, text, jsonb) to authenticated;

-- Record this migration in Supabase's migration history.
insert into supabase_migrations.schema_migrations (version, name) values
  ('20261211000700', 'messaging_v2')
on conflict (version) do nothing;
