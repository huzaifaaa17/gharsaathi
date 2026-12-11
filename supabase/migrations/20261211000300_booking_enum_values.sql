-- =============================================================================
-- 13. New enum values (own migration: a value added with ALTER TYPE cannot be
-- used in the same transaction).
--   * pricing_unit 'package'   : a fixed price for N sessions (e.g. physiotherapy
--                                rehabilitation programmes)
--   * report_reason 'employment_terms' : a dispute about agreed employment terms
-- =============================================================================
alter type public.pricing_unit add value if not exists 'package';
alter type public.report_reason add value if not exists 'employment_terms';
