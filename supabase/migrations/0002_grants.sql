-- FamCart fix migration: table privileges for API roles
--
-- ROOT CAUSE FIX for the "stuck on onboarding" bug:
-- Tables created via the Supabase SQL Editor (as postgres) do NOT receive
-- the default SELECT/UPDATE/DELETE grants that the Dashboard Table Editor
-- would add. The app's authenticated users therefore got
-- "permission denied for table members" on every membership query, which
-- the frontend swallowed and misread as "no family yet".
--
-- Run this ONCE in the Supabase SQL Editor. Safe to re-run (idempotent).

-- Read access for logged-in users (RLS policies still filter rows per family).
grant select on public.families to authenticated;
grant select on public.members to authenticated;
grant select on public.profiles to authenticated;

-- Write access for family owners (the owner-only RLS policies on families
-- still enforce WHO can update or delete).
grant update, delete on public.families to authenticated;

-- members and profiles need no client-side write grants:
-- membership changes go through the create_family()/join_family() RPCs and
-- profiles are populated by the signup trigger.

-- Refresh PostgREST's schema/privilege cache so the grants take effect
-- immediately for API requests.
notify pgrst, 'reload schema';
