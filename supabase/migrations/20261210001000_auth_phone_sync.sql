-- =============================================================================
-- Auth: keep user_private.phone_verified_at in step with Supabase Auth.
--
-- * When Auth confirms a phone (SMS OTP via updateUser({ phone }) + verifyOtp
--   type 'phone_change'), copy it into user_private and stamp phone_verified_at.
--   Clients cannot write phone_verified_at themselves (no column grant).
-- * The existing reset_phone_verification trigger (foundation) still clears the
--   stamp when the user edits their phone; it is replaced so it no longer also
--   clears the stamp the Auth sync sets in the same statement.
-- Only Pakistani mobiles (+923XXXXXXXXX) are mirrored; anything else is left
-- alone so an unusual Auth value can never break the Auth update itself.
-- =============================================================================

create function private.sync_confirmed_phone()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_phone text := '+' || ltrim(coalesce(new.phone, ''), '+');
begin
  if new.phone_confirmed_at is not null
     and v_phone ~ '^\+923[0-9]{9}$'
     and (old.phone_confirmed_at is distinct from new.phone_confirmed_at or old.phone is distinct from new.phone) then
    update public.user_private
    set phone = v_phone, phone_verified_at = new.phone_confirmed_at
    where user_id = new.id;
  end if;
  return new;
end;
$$;
revoke all on function private.sync_confirmed_phone() from public, anon, authenticated;

create trigger on_auth_user_phone_confirmed
  after update of phone, phone_confirmed_at on auth.users
  for each row execute function private.sync_confirmed_phone();

-- The foundation migration created this trigger function to clear the stamp on
-- every phone change. Replace it (same trigger, same signature) so the Auth sync
-- above can change the number and set a new stamp in one statement.
create or replace function private.reset_phone_verification()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.phone is distinct from old.phone
     and new.phone_verified_at is not distinct from old.phone_verified_at then
    new.phone_verified_at := null;
  end if;
  return new;
end;
$$;
