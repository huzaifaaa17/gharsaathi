-- GharSaathi: make YOUR-EMAIL@example.com an ADMIN-ONLY account.
-- BEFORE RUNNING: replace YOUR-EMAIL@example.com (every place it appears) with the admin's sign-up email.
-- Run once in Dashboard > SQL Editor (one run, all or nothing).
--
-- What it does:
--   1. Grants the admin role.
--   2. Removes the customer role from this account only (one row in user_roles).
--   3. Writes both changes to the admin audit log.
-- What it keeps: the account, profile, display name, phone, addresses, the
-- pending CNIC submission and its private files. Nothing else is touched.
--
-- The SQL Editor may warn about a destructive operation: that is the DELETE of
-- this account's single "customer" role row, which you asked for.

do $$
declare
  v_id uuid;
begin
  select id into v_id from auth.users where email = 'YOUR-EMAIL@example.com';
  if v_id is null then
    raise exception 'Account YOUR-EMAIL@example.com not found';
  end if;

  insert into public.user_roles (user_id, role, granted_by)
  values (v_id, 'admin', null)
  on conflict (user_id, role) do nothing;

  delete from public.user_roles where user_id = v_id and role = 'customer';

  insert into public.admin_audit_logs (admin_id, action, target_table, target_id, before_data, after_data, reason)
  values (v_id, 'role.change', 'user_roles', v_id::text,
          jsonb_build_object('roles', jsonb_build_array('customer')),
          jsonb_build_object('roles', jsonb_build_array('admin')),
          'Initial platform administrator set up by the project owner in the SQL Editor.');
end;
$$;

-- Check: should show exactly one row with role = admin.
select u.email, r.role
from public.user_roles r join auth.users u on u.id = r.user_id
where u.email = 'YOUR-EMAIL@example.com';
