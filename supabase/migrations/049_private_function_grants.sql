-- ============================================================
-- 049_private_function_grants.sql
-- Idempotent: safe to re-run. Changes no rows.
--
-- seed_default_categories() and purge_deleted_users() were created in public
-- and moved to private by 007, and kept the grants Supabase gives every new
-- public function. The API doesn't expose the private schema, so this is
-- tidying: they now match the other private functions. The signup trigger and
-- the daily job run as the owner and need no grant.
--
-- The app works the same before and after this runs.
-- Undo: not needed.
-- ============================================================

REVOKE ALL ON FUNCTION private.seed_default_categories(uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION private.purge_deleted_users()         FROM PUBLIC, anon, authenticated, service_role;
