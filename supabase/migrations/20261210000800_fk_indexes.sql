-- Covering indexes for foreign keys flagged by the Supabase performance advisor.
-- Additive only; no data changes.
create index if not exists bookings_cancelled_by_idx on public.bookings (cancelled_by);
create index if not exists bookings_payment_updated_by_idx on public.bookings (payment_updated_by);
create index if not exists identity_verifications_reviewed_by_idx on public.identity_verifications (reviewed_by);
create index if not exists police_verifications_reviewed_by_idx on public.police_verifications (reviewed_by);
create index if not exists professional_credentials_reviewed_by_idx on public.professional_credentials (reviewed_by);
create index if not exists reports_handled_by_idx on public.reports (handled_by);
create index if not exists user_roles_granted_by_idx on public.user_roles (granted_by);
