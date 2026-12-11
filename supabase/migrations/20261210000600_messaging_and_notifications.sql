-- =============================================================================
-- GharSaathi — Migration 6: chat (conversations, messages, read receipts) and
-- in-app notifications. Both are published to Supabase Realtime; Realtime
-- respects these RLS policies, so users only receive their own rows.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Notifications
-- -----------------------------------------------------------------------------
create table public.notifications (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  type       text not null check (type ~ '^[a-z_]+(\.[a-z_]+)*$'),
  title      text not null check (char_length(title) between 1 and 120),
  body       text check (char_length(body) <= 500),
  link       text check (link ~ '^/[^/\\]'),             -- in-app relative links only
  data       jsonb not null default '{}',
  read_at    timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);
create index notifications_unread_idx on public.notifications (user_id) where read_at is null;

-- Internal: create a notification. Not callable by clients.
create function private.notify(p_user_id uuid, p_type text, p_title text, p_body text default null, p_link text default null)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notifications (user_id, type, title, body, link)
  values (p_user_id, p_type, p_title, p_body, p_link);
$$;
revoke all on function private.notify(uuid, text, text, text, text) from public, anon, authenticated;

alter table public.notifications enable row level security;

create policy "notifications: owner read" on public.notifications
  for select to authenticated using (user_id = (select auth.uid()));
create policy "notifications: owner mark read" on public.notifications
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "notifications: owner delete" on public.notifications
  for delete to authenticated using (user_id = (select auth.uid()));

revoke all on public.notifications from anon;
revoke insert, update, truncate on public.notifications from authenticated;
grant update (read_at) on public.notifications to authenticated;

-- -----------------------------------------------------------------------------
-- Conversations: one per (customer, provider) pair.
-- Read receipts are per side: a message is "read" when its created_at is
-- <= the other participant's *_last_read_at.
-- -----------------------------------------------------------------------------
create table public.conversations (
  id                    uuid primary key default gen_random_uuid(),
  customer_id           uuid not null references auth.users (id) on delete cascade,
  provider_id           uuid not null references auth.users (id) on delete cascade,
  created_at            timestamptz not null default now(),
  last_message_at       timestamptz,
  customer_last_read_at timestamptz,
  provider_last_read_at timestamptz,
  unique (customer_id, provider_id),
  check (customer_id <> provider_id)
);
create index conversations_customer_idx on public.conversations (customer_id, last_message_at desc nulls last);
create index conversations_provider_idx on public.conversations (provider_id, last_message_at desc nulls last);

create table public.messages (
  id              bigint generated always as identity primary key,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  sender_id       uuid not null references auth.users (id) on delete cascade,
  body            text not null check (char_length(btrim(body)) between 1 and 4000),
  created_at      timestamptz not null default now()
);
create index messages_conversation_idx on public.messages (conversation_id, created_at desc);
create index messages_sender_idx on public.messages (sender_id);

create function private.is_conversation_participant(p_conversation_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.conversations
    where id = p_conversation_id and (select auth.uid()) in (customer_id, provider_id)
  );
$$;
revoke all on function private.is_conversation_participant(uuid) from public;
grant execute on function private.is_conversation_participant(uuid) to authenticated;

create function private.shares_conversation_with(p_other uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.conversations
    where (customer_id = (select auth.uid()) and provider_id = p_other)
       or (provider_id = (select auth.uid()) and customer_id = p_other)
  );
$$;
revoke all on function private.shares_conversation_with(uuid) from public;
grant execute on function private.shares_conversation_with(uuid) to authenticated;

-- Keep last_message_at fresh and implicitly mark the sender's side as read.
create function private.after_message_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.conversations c
  set last_message_at = new.created_at,
      customer_last_read_at = case when new.sender_id = c.customer_id then new.created_at else c.customer_last_read_at end,
      provider_last_read_at = case when new.sender_id = c.provider_id then new.created_at else c.provider_last_read_at end
  where c.id = new.conversation_id;
  return new;
end;
$$;

create trigger messages_after_insert
  after insert on public.messages
  for each row execute function private.after_message_insert();

-- -----------------------------------------------------------------------------
-- RPC: open (or fetch) a conversation.
--   * A verified, active user may message any PUBLIC provider (customer side).
--   * A provider may message a customer they share a booking with.
-- -----------------------------------------------------------------------------
create function public.start_conversation(p_other_user_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_customer uuid;
  v_provider uuid;
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if v_uid = p_other_user_id then
    raise exception 'You cannot message yourself' using errcode = '22023';
  end if;
  if not private.is_active_account(v_uid) then
    raise exception 'Account is suspended' using errcode = '42501';
  end if;

  if exists (select 1 from public.bookings where provider_id = v_uid and customer_id = p_other_user_id) then
    v_customer := p_other_user_id; v_provider := v_uid;
  elsif exists (select 1 from public.bookings where customer_id = v_uid and provider_id = p_other_user_id)
        or private.is_provider_public(p_other_user_id) then
    if not private.is_identity_verified(v_uid) then
      raise exception 'Identity verification is required before messaging providers' using errcode = 'GS001';
    end if;
    v_customer := v_uid; v_provider := p_other_user_id;
  else
    raise exception 'You cannot message this user' using errcode = '42501';
  end if;

  insert into public.conversations (customer_id, provider_id)
  values (v_customer, v_provider)
  on conflict (customer_id, provider_id) do nothing;

  select id into v_id from public.conversations where customer_id = v_customer and provider_id = v_provider;
  return v_id;
end;
$$;
revoke all on function public.start_conversation(uuid) from public, anon;
grant execute on function public.start_conversation(uuid) to authenticated;

-- RPC: mark a conversation read up to now (read receipt for the other side).
create function public.mark_conversation_read(p_conversation_id uuid)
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
end;
$$;
revoke all on function public.mark_conversation_read(uuid) from public, anon;
grant execute on function public.mark_conversation_read(uuid) to authenticated;

-- RPC: unread message count per conversation for the caller.
create function public.get_unread_counts()
returns table (conversation_id uuid, unread integer)
language sql
stable
security definer
set search_path = ''
as $$
  select c.id, count(m.id)::integer
  from public.conversations c
  join public.messages m on m.conversation_id = c.id
  where (select auth.uid()) in (c.customer_id, c.provider_id)
    and m.sender_id <> (select auth.uid())
    and m.created_at > coalesce(
      case when c.customer_id = (select auth.uid()) then c.customer_last_read_at else c.provider_last_read_at end,
      '-infinity'::timestamptz)
  group by c.id;
$$;
revoke all on function public.get_unread_counts() from public, anon;
grant execute on function public.get_unread_counts() to authenticated;

-- -----------------------------------------------------------------------------
-- RLS
-- -----------------------------------------------------------------------------
alter table public.conversations enable row level security;
alter table public.messages      enable row level security;

create policy "conversations: participants read" on public.conversations
  for select to authenticated
  using ((select auth.uid()) in (customer_id, provider_id));

-- Admins do NOT read chats by default; reported messages are surfaced through
-- the reports workflow (migration 7).
create policy "messages: participants read" on public.messages
  for select to authenticated
  using (private.is_conversation_participant(conversation_id));
create policy "messages: participants send" on public.messages
  for insert to authenticated
  with check (
    sender_id = (select auth.uid())
    and private.is_conversation_participant(conversation_id)
    and private.is_active_account((select auth.uid()))
  );

revoke all on public.conversations, public.messages from anon;
revoke insert, update, delete, truncate on public.conversations from authenticated;
revoke update, delete, truncate on public.messages from authenticated;
revoke insert on public.messages from authenticated;
grant insert (conversation_id, sender_id, body) on public.messages to authenticated;

-- Conversation counterparts can see each other's display profile.
create policy "profiles: conversation counterpart read" on public.profiles
  for select to authenticated
  using (private.shares_conversation_with(id));

-- -----------------------------------------------------------------------------
-- Realtime
-- -----------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.messages, public.conversations, public.notifications;
  end if;
end;
$$;
