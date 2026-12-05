-- FamCart M2 migration (revision 2): families, members, profiles, RLS, secure RPCs
--
-- Security changes in this revision:
--   1. Explicit EXECUTE revokes/grants on ALL SECURITY DEFINER functions
--      (default PUBLIC access removed; helpers needed by RLS granted to
--      authenticated only; trigger function granted to supabase_auth_admin).
--   2. Invite codes now use pgcrypto's gen_random_bytes (crypto-secure),
--      extended from 6 to 8 characters. 256 % 32 == 0 so mapping each random
--      byte onto the 32-char alphabet is uniform (no modulo bias).
--      Collision retry logic preserved; unique constraint still enforced.
--   3. create_family() and join_family() now explicitly reject callers
--      without a session (auth.uid() is null).
--   4. Functional index added for the case-insensitive invite-code lookup.
--
-- Run this ONCE in the Supabase SQL Editor (dashboard -> SQL Editor -> New
-- query) on a FRESH project (nothing run before). If you already ran an
-- earlier revision, run the rollback snippet at the bottom first.

-- ============================================================
-- 0. EXTENSION: crypto-secure random bytes
-- ============================================================
-- Supabase ships pgcrypto pre-installed in the "extensions" schema; this
-- line is a safe no-op there and enables it for vanilla Postgres setups.
create extension if not exists pgcrypto with schema extensions;

-- ============================================================
-- 1. TABLES
-- ============================================================

-- A family group that users can create or join.
create table if not exists public.families (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 100),
  invite_code text not null unique,
  created_at timestamptz not null default now()
);

-- Links a user to a family. A user belongs to at most ONE family (MVP).
create table if not exists public.members (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'member')),
  joined_at timestamptz not null default now(),
  unique (user_id),           -- one family per user (MVP)
  unique (family_id, user_id)
);

create index if not exists idx_members_family_id on public.members(family_id);

-- Supports the case-insensitive invite-code lookup in join_family().
create index if not exists idx_families_invite_code_upper
  on public.families ((upper(invite_code)));

-- Public profile data (email label) so co-members can see who is who.
-- Kept separate from auth.users; populated automatically by a trigger.
create table if not exists public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text,
  created_at timestamptz not null default now()
);

-- ============================================================
-- 2. HELPER FUNCTIONS (security definer, used by RLS policies)
-- ============================================================
-- Policies must not query the same table they protect (PostgreSQL treats
-- that as infinite recursion), so membership checks go through these.
-- They run as their owner (postgres), which bypasses RLS by design; they
-- only answer questions about the CALLER's own membership, so exposing
-- them to authenticated users leaks nothing about other families.

create or replace function public.is_family_member(fam uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.members m
    where m.family_id = fam and m.user_id = auth.uid()
  );
$$;

create or replace function public.is_family_owner(fam uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.members m
    where m.family_id = fam and m.user_id = auth.uid() and m.role = 'owner'
  );
$$;

-- ============================================================
-- 3. ROW LEVEL SECURITY
-- ============================================================

alter table public.families enable row level security;
alter table public.members enable row level security;
alter table public.profiles enable row level security;

-- families: visible only to its members.
create policy "families: members can view"
  on public.families for select
  to authenticated
  using (public.is_family_member(families.id));

-- families: only the owner can update details.
create policy "families: owner can update"
  on public.families for update
  to authenticated
  using (public.is_family_owner(families.id))
  with check (public.is_family_owner(families.id));

-- families: only the owner can delete the family.
create policy "families: owner can delete"
  on public.families for delete
  to authenticated
  using (public.is_family_owner(families.id));

-- families: no direct INSERT policy. Family creation goes through
-- create_family() so the owner member row is always written atomically.

-- members: visible only within your own family.
create policy "members: members can view own family"
  on public.members for select
  to authenticated
  using (public.is_family_member(members.family_id));

-- members: no INSERT/UPDATE/DELETE policies. Membership changes only happen
-- through create_family() / join_family(), which enforce the rules:
-- joiners always get role 'member' and only one family per user.

-- profiles: you can always see your own; you can see a co-member's while
-- you share a family with them.
create policy "profiles: read own or co-member"
  on public.profiles for select
  to authenticated
  using (
    profiles.user_id = auth.uid()
    or exists (
      select 1 from public.members me
      join public.members them on me.family_id = them.family_id
      where me.user_id = auth.uid() and them.user_id = profiles.user_id
    )
  );

-- profiles: rows are created by the trigger below, not by clients.
-- No insert/update/delete policies for authenticated users.

-- ============================================================
-- 4. AUTO-CREATE PROFILE ON SIGNUP
-- ============================================================

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (user_id, email)
  values (new.id, new.email)
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ============================================================
-- 5. SECURE RPCs: create_family / join_family
-- ============================================================

-- Crypto-secure 8-char invite code using pgcrypto's gen_random_bytes.
-- Alphabet excludes confusing 0/O/1/I. Each byte maps uniformly onto the
-- 32-char alphabet because 256 % 32 == 0 (no modulo bias).
create or replace function public.generate_invite_code()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  chars text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  bytes bytea;
  code text := '';
  i int;
begin
  bytes := extensions.gen_random_bytes(8);
  for i in 0..7 loop
    code := code || substr(chars, 1 + (get_byte(bytes, i) % 32), 1);
  end loop;
  return code;
end;
$$;

-- Create a family; caller becomes the OWNER. Family row + owner member row
-- are written in one atomic transaction.
create or replace function public.create_family(family_name text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  new_family_id uuid;
  code text;
  i int;
begin
  -- Reject unauthenticated callers (defense in depth: the EXECUTE grant
  -- already limits this function to the authenticated role).
  if auth.uid() is null then
    raise exception 'You must be signed in to create a family.';
  end if;

  -- One family per user (MVP).
  if exists (select 1 from public.members where user_id = auth.uid()) then
    raise exception 'You already belong to a family.';
  end if;

  if family_name is null or btrim(family_name) = '' then
    raise exception 'Family name cannot be empty.';
  end if;
  if char_length(btrim(family_name)) > 100 then
    raise exception 'Family name must be 100 characters or fewer.';
  end if;

  -- Retry a few times in the unlikely case of a code collision.
  for i in 1..5 loop
    code := public.generate_invite_code();
    begin
      insert into public.families (name, invite_code)
      values (btrim(family_name), code)
      returning id into new_family_id;
      exit;
    exception when unique_violation then
      new_family_id := null;
    end;
  end loop;

  if new_family_id is null then
    raise exception 'Could not generate a unique invite code. Please try again.';
  end if;

  -- Role 'owner' is only ever assigned here, to the creator.
  insert into public.members (family_id, user_id, role)
  values (new_family_id, auth.uid(), 'owner');

  return new_family_id;
end;
$$;

-- Join a family by invite code; caller becomes a normal MEMBER, never owner.
create or replace function public.join_family(invite_code_input text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  target_family_id uuid;
begin
  -- Reject unauthenticated callers (defense in depth).
  if auth.uid() is null then
    raise exception 'You must be signed in to join a family.';
  end if;

  -- One family per user (MVP).
  if exists (select 1 from public.members where user_id = auth.uid()) then
    raise exception 'You already belong to a family.';
  end if;

  if invite_code_input is null or btrim(invite_code_input) = '' then
    raise exception 'Please enter an invite code.';
  end if;

  select id into target_family_id
  from public.families
  where upper(invite_code) = upper(btrim(invite_code_input));

  if target_family_id is null then
    raise exception 'Invalid invite code. Please check the code and try again.';
  end if;

  -- Role is hardcoded to 'member'. Joiners can never become owner.
  insert into public.members (family_id, user_id, role)
  values (target_family_id, auth.uid(), 'member');

  return target_family_id;
end;
$$;

-- ============================================================
-- 6. FUNCTION EXECUTION PERMISSIONS
-- ============================================================
-- By default, new functions grant EXECUTE to PUBLIC (which includes anon
-- and every other role). Tighten all SECURITY DEFINER functions explicitly.

-- Helpers called by RLS policies: policies are evaluated with the querying
-- user's privileges, so authenticated users NEED EXECUTE on these for the
-- policies to work. anon is excluded.
revoke execute on function public.is_family_member(uuid) from public, anon;
revoke execute on function public.is_family_owner(uuid) from public, anon;
grant execute on function public.is_family_member(uuid) to authenticated;
grant execute on function public.is_family_owner(uuid) to authenticated;

-- Public-facing RPCs: authenticated users only.
revoke execute on function public.create_family(text) from public, anon;
revoke execute on function public.join_family(text) from public, anon;
grant execute on function public.create_family(text) to authenticated;
grant execute on function public.join_family(text) to authenticated;

-- Internal helper: only needed by create_family(), which runs as its
-- SECURITY DEFINER owner (postgres, the function owner) — the owner always
-- retains EXECUTE. No grant to anyone.
revoke execute on function public.generate_invite_code() from public, anon;

-- Trigger function: fires on inserts to auth.users performed by the
-- Supabase auth service, which connects as supabase_auth_admin. That role
-- must keep EXECUTE or new signups will fail.
revoke execute on function public.handle_new_user() from public, anon;
grant execute on function public.handle_new_user() to supabase_auth_admin;

-- ============================================================
-- ROLLBACK SNIPPET (only if you need a clean slate — deletes all family data)
-- ============================================================
-- drop trigger if exists on_auth_user_created on auth.users;
-- drop function if exists public.handle_new_user();
-- drop function if exists public.generate_invite_code();
-- drop function if exists public.create_family(text);
-- drop function if exists public.join_family(text);
-- drop function if exists public.is_family_member(uuid);
-- drop function if exists public.is_family_owner(uuid);
-- drop table if exists public.members;
-- drop table if exists public.families;
-- drop table if exists public.profiles;
