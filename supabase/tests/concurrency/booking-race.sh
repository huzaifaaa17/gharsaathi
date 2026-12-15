#!/usr/bin/env bash
# Concurrency test for the booking engine (LOCAL Supabase stack only).
#
# Each round creates two overlapping PENDING requests for one provider and then
# confirms both AT THE SAME TIME from two separate database sessions:
#   * round type "rpc": two provider sessions call respond_to_booking()
#   * round type "raw": two privileged sessions UPDATE status = 'confirmed'
# Exactly one confirmation may win in every round; the loser must fail with
# 55000 (already auto-rejected), GS004 (calendar guard) or 23P01 (exclusion
# constraint). Any round with two confirmed bookings fails.
#
# Deadlocks: the app path (respond_to_booking) takes the provider calendar lock
# BEFORE any row lock, so a deadlock there fails the test. A raw superuser
# UPDATE locks the row before any trigger can run, so two of them can
# occasionally deadlock; Postgres then aborts one (40P01) and the other wins,
# which is still exactly one confirmation. Users cannot run raw UPDATEs
# (bookings has no UPDATE grant for authenticated), so in raw rounds 40P01
# counts as a refusal.
#
# All fixtures are dummy accounts with random ids; they are removed at the end.
# Usage: bash supabase/tests/concurrency/booking-race.sh [rounds]
set -uo pipefail

CONTAINER="${GHARSATHI_DB_CONTAINER:-supabase_db_gharsathi}"
ROUNDS="${1:-10}"
PSQL=(docker exec -i "$CONTAINER" psql -U postgres -d postgres -X -q -t -A -v ON_ERROR_STOP=1)

if ! docker inspect "$CONTAINER" >/dev/null 2>&1; then
  echo "Local database container '$CONTAINER' is not running (npx supabase start)." >&2
  exit 2
fi

read -r PROVIDER CUST1 CUST2 < <("${PSQL[@]}" -c "select gen_random_uuid(), gen_random_uuid(), gen_random_uuid()" | tr '|' ' ')
RUN="${PROVIDER:0:8}"
if [[ -z "$("${PSQL[@]}" -c "select id from public.cities limit 1")" ]]; then
  echo "No cities found: run 'npx supabase db reset --local' (with seed) first." >&2
  exit 2
fi

cleanup() {
  "${PSQL[@]}" >/dev/null <<SQL
delete from public.notifications where user_id in ('$PROVIDER', '$CUST1', '$CUST2');
delete from public.bookings where provider_id = '$PROVIDER';
delete from public.provider_calendar_signals where provider_id = '$PROVIDER';
delete from public.provider_services where provider_id = '$PROVIDER';
delete from public.availability where provider_id = '$PROVIDER';
update public.provider_profiles set is_listed = false where user_id = '$PROVIDER';
delete from public.identity_verifications where user_id in ('$PROVIDER', '$CUST1', '$CUST2');
delete from public.addresses where user_id in ('$PROVIDER', '$CUST1', '$CUST2');
delete from auth.users where id in ('$PROVIDER', '$CUST1', '$CUST2');
SQL
}
trap cleanup EXIT

echo "Setting up dummy fixtures (run $RUN)..."
"${PSQL[@]}" >/dev/null <<SQL || { echo "fixture setup failed" >&2; exit 1; }
insert into auth.users (id, email, raw_user_meta_data, aud, role) values
  ('$PROVIDER', 'race-p-$RUN@test.local', '{"display_name":"Race Provider","signup_role":"house_helper"}', 'authenticated', 'authenticated'),
  ('$CUST1',    'race-a-$RUN@test.local', '{"display_name":"Race Customer A"}', 'authenticated', 'authenticated'),
  ('$CUST2',    'race-b-$RUN@test.local', '{"display_name":"Race Customer B"}', 'authenticated', 'authenticated');
with c as (select id from public.cities order by id limit 1),
     a as (
  insert into public.addresses (user_id, address_line, city_id, area_name, is_primary)
  select u, 'Dummy house, race street', (select id from c), 'Race Town', true
  from unnest(array['$PROVIDER', '$CUST1', '$CUST2']::uuid[]) u
  returning id, user_id)
insert into public.identity_verifications (user_id, full_legal_name, cnic_masked, cnic_front_path, cnic_back_path,
  photo_path, residential_address_id, consent_given_at, consent_version, status)
select user_id, 'Dummy Person', '00000-*******-0', user_id || '/f.jpg', user_id || '/b.jpg', user_id || '/p.jpg', id, now(), 'test', 'verified'
from a;
update public.provider_profiles set is_listed = true where user_id = '$PROVIDER';
insert into public.availability (provider_id, weekday, start_time, end_time)
  select '$PROVIDER', d, '00:00', '23:59' from generate_series(0, 6) d;
insert into public.provider_services (provider_id, category_id, title, pricing_unit, price_pkr)
  values ('$PROVIDER', (select id from public.service_categories where slug = 'cooking'), 'Race cooking', 'hourly', 1000);
SQL

# Creates two overlapping pending requests on day N; prints "id1 id2".
make_pair() {
  "${PSQL[@]}" <<SQL | tr '\n' ' '
with s as (select id, category_id from public.provider_services where provider_id = '$PROVIDER'),
     t as (select ((now() at time zone 'Asia/Karachi')::date + $1 + time '10:00') at time zone 'Asia/Karachi' as st)
insert into public.bookings (customer_id, provider_id, service_id, category_id, engagement_type, pricing_unit, unit_price_pkr,
                             quantity, total_price_pkr, starts_at, ends_at, address_id)
select c.cust, '$PROVIDER', s.id, s.category_id, 'one_time', 'hourly', 1000, 2, 2000,
       t.st + c.shift, t.st + c.shift + interval '2 hours',
       (select id from public.addresses where user_id = c.cust)
from s, t, (values ('$CUST1'::uuid, interval '0'), ('$CUST2'::uuid, interval '1 hour')) c(cust, shift)
returning id;
SQL
}

rpc_session() {
  "${PSQL[@]}" 2>&1 <<SQL
\set VERBOSITY verbose
begin;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"$PROVIDER","role":"authenticated"}', true) \g /dev/null
select public.respond_to_booking('$1', true);
select pg_sleep(0.2) \g /dev/null
commit;
SQL
}

raw_session() {
  "${PSQL[@]}" 2>&1 <<SQL
\set VERBOSITY verbose
begin;
update public.bookings set status = 'confirmed', responded_at = now() where id = '$1' returning 'confirmed';
select pg_sleep(0.2) \g /dev/null
commit;
SQL
}

classify() {
  # $2 = round kind. Raw superuser UPDATEs may legitimately deadlock (see top).
  if grep -q "40P01" <<<"$1"; then
    if [[ "$2" == raw ]]; then echo "refused(40P01)"; else echo "DEADLOCK"; fi
  elif grep -qE "ERROR:  +(55000|GS004|23P01)" <<<"$1"; then echo "refused($(grep -oE 'ERROR:  +[0-9A-Z]{5}' <<<"$1" | awk '{print $2}' | head -1))"
  elif grep -q "ERROR" <<<"$1"; then echo "UNEXPECTED: $(grep ERROR <<<"$1" | head -1)"
  elif grep -q "confirmed" <<<"$1"; then echo "confirmed"
  else echo "UNEXPECTED: $1"; fi
}

failures=0
for ((i = 1; i <= ROUNDS; i++)); do
  read -r B1 B2 < <(make_pair $((i + 2)))
  if ((i % 2)); then kind=rpc; else kind=raw; fi
  out1="$(mktemp)"; out2="$(mktemp)"
  ${kind}_session "$B1" >"$out1" &
  p1=$!
  ${kind}_session "$B2" >"$out2" &
  p2=$!
  wait "$p1" "$p2"
  r1="$(classify "$(cat "$out1")" "$kind")"; r2="$(classify "$(cat "$out2")" "$kind")"
  rm -f "$out1" "$out2"
  confirmed="$("${PSQL[@]}" -c "select count(*) from public.bookings where id in ('$B1', '$B2') and status = 'confirmed'")"
  status="ok"
  if [[ "$confirmed" != "1" || "$r1$r2" == *DEADLOCK* || "$r1$r2" == *UNEXPECTED* ]]; then
    status="FAIL"; failures=$((failures + 1))
  fi
  printf 'round %2d [%s]  session1=%-16s session2=%-16s confirmed=%s  %s\n' "$i" "$kind" "$r1" "$r2" "$confirmed" "$status"
done

if ((failures)); then
  echo "FAILED: $failures of $ROUNDS rounds double-booked, deadlocked or errored unexpectedly."
  exit 1
fi
echo "PASSED: in all $ROUNDS concurrent rounds exactly one overlapping confirmation won."
