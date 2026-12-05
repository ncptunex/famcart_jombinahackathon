-- FamCart M3 migration: shared grocery lists and items
--
-- Design:
--   * lists: one default grocery list per family (unique constraint for the
--     MVP; the table shape supports multiple lists later).
--   * items: grocery rows belonging to a list. Claim/purchase columns are
--     deliberately NOT here yet (M4 scope).
--   * A trigger provisions the default list for every new family; a
--     get_or_create_default_list() RPC backfills existing families.
--
-- Security:
--   * RLS on both tables; every policy checks family membership through the
--     is_list_member() / is_list_owner() security-definer helpers (policies
--     must not self-reference the protected table).
--   * items.created_by is forced to auth.uid() by a BEFORE INSERT trigger,
--     so attribution cannot be forged.
--   * GRANTs for the authenticated API role are included here (the 0002
--     lesson: SQL-Editor-created tables need explicit grants).
--
-- Run ONCE in the Supabase SQL Editor, after 0001 and 0002.
-- Idempotent: safe to re-run.

-- ============================================================
-- 1. TABLES
-- ============================================================

create table if not exists public.lists (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  name text not null default 'Groceries'
    check (char_length(btrim(name)) between 1 and 100),
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (family_id)   -- one list per family for the MVP
);

create table if not exists public.items (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references public.lists(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 100),
  quantity int not null default 1 check (quantity >= 1),
  note text check (note is null or char_length(note) <= 200),
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_items_list_id on public.items(list_id);
create index if not exists idx_items_list_updated on public.items(list_id, created_at desc);

-- ============================================================
-- 2. MEMBERSHIP HELPERS (security definer, used by RLS)
-- ============================================================
-- is_list_member: does the caller belong to the family that owns this list?
create or replace function public.is_list_member(list uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.lists l
    join public.members m on m.family_id = l.family_id
    where l.id = list and m.user_id = auth.uid()
  );
$$;

-- is_list_owner: is the caller the OWNER of the family that owns this list?
-- (used for list rename/delete only; item CRUD is for all members.)
create or replace function public.is_list_owner(list uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.lists l
    join public.members m on m.family_id = l.family_id
    where l.id = list and m.user_id = auth.uid() and m.role = 'owner'
  );
$$;

revoke execute on function public.is_list_member(uuid) from public, anon;
revoke execute on function public.is_list_owner(uuid) from public, anon;
grant execute on function public.is_list_member(uuid) to authenticated;
grant execute on function public.is_list_owner(uuid) to authenticated;

-- ============================================================
-- 3. ATTRIBUTION: force items.created_by / updated_at
-- ============================================================

create or replace function public.set_item_creator()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- The creator is always the authenticated caller; cannot be forged.
  new.created_by := auth.uid();
  new.updated_at := now();
  return new;
end;
$$;

create or replace function public.touch_item_updated()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists items_force_creator on public.items;
create trigger items_force_creator
  before insert on public.items
  for each row execute function public.set_item_creator();

drop trigger if exists items_touch_updated on public.items;
create trigger items_touch_updated
  before update on public.items
  for each row execute function public.touch_item_updated();

revoke execute on function public.set_item_creator() from public, anon;
revoke execute on function public.touch_item_updated() from public, anon;

-- ============================================================
-- 4. DEFAULT LIST PROVISIONING
-- ============================================================

-- Every new family automatically gets its default 'Groceries' list.
-- Attribution comes from family_creator (recorded at family creation time).
create or replace function public.provision_default_list()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.lists (family_id, name, created_by)
  values (new.id, 'Groceries', auth.uid())
  on conflict (family_id) do nothing;
  return new;
end;
$$;

-- families.created_by is set by create_family(); keep it honest with a
-- lightweight reference so the trigger can attribute the default list.
create table if not exists public.family_creator (
  family_id uuid primary key references public.families(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade
);

create or replace function public.record_family_creator()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Called AFTER INSERT on families by the aai_family_creator trigger.
  -- new.created_by does not exist on families; the creator is auth.uid()
  -- at creation time (create_family always runs with a session).
  insert into public.family_creator (family_id, user_id)
  values (new.id, auth.uid())
  on conflict (family_id) do nothing;
  return new;
end;
$$;

drop trigger if exists aai_family_creator on public.families;
create trigger aai_family_creator
  after insert on public.families
  for each row execute function public.record_family_creator();

drop trigger if exists families_default_list on public.families;
create trigger families_default_list
  after insert on public.families
  for each row execute function public.provision_default_list();

revoke execute on function public.provision_default_list() from public, anon;
revoke execute on function public.record_family_creator() from public, anon;

-- Backfill RPC: returns the family's default list, creating it if missing.
-- Safe to call repeatedly; used by the dashboard on load.
create or replace function public.get_or_create_default_list()
returns public.lists
language plpgsql
security definer
set search_path = public
as $$
declare
  fam uuid;
  existing public.lists;
  creator uuid;
begin
  if auth.uid() is null then
    raise exception 'You must be signed in.';
  end if;

  select family_id into fam from public.members where user_id = auth.uid();
  if fam is null then
    raise exception 'You do not belong to a family yet.';
  end if;

  select * into existing from public.lists where family_id = fam;
  if existing.id is not null then
    return existing;
  end if;

  -- Backfill path for families created before this migration.
  select user_id into creator from public.family_creator where family_id = fam;
  if creator is null then
    creator := auth.uid();
  end if;

  insert into public.lists (family_id, name, created_by)
  values (fam, 'Groceries', creator)
  on conflict (family_id) do nothing
  returning * into existing;

  if existing.id is null then
    -- Lost a race with a concurrent call; fetch the winner's row.
    select * into existing from public.lists where family_id = fam;
  end if;
  return existing;
end;
$$;

revoke execute on function public.get_or_create_default_list() from public, anon;
grant execute on function public.get_or_create_default_list() to authenticated;

-- RLS for the internal family_creator table: readable by family members only.
alter table public.family_creator enable row level security;
create policy "family_creator: members can view"
  on public.family_creator for select
  to authenticated
  using (public.is_family_member(family_creator.family_id));

-- ============================================================
-- 5. ROW LEVEL SECURITY
-- ============================================================

alter table public.lists enable row level security;
alter table public.items enable row level security;

-- lists: visible to family members.
create policy "lists: members can view"
  on public.lists for select
  to authenticated
  using (public.is_list_member(lists.id));

-- lists: renamed/deleted by the family owner only. No INSERT policy:
-- lists are provisioned by triggers/RPC, not by direct client inserts.
create policy "lists: owner can update"
  on public.lists for update
  to authenticated
  using (public.is_list_owner(lists.id))
  with check (public.is_list_owner(lists.id));

create policy "lists: owner can delete"
  on public.lists for delete
  to authenticated
  using (public.is_list_owner(lists.id));

-- items: full CRUD for family members. The WITH CHECK clauses stop a member
-- from moving an item into (or creating it directly in) another family's list.
create policy "items: members can view"
  on public.items for select
  to authenticated
  using (public.is_list_member(items.list_id));

create policy "items: members can insert"
  on public.items for insert
  to authenticated
  with check (public.is_list_member(list_id));

create policy "items: members can update"
  on public.items for update
  to authenticated
  using (public.is_list_member(items.list_id))
  with check (public.is_list_member(items.list_id));

create policy "items: members can delete"
  on public.items for delete
  to authenticated
  using (public.is_list_member(items.list_id));

-- ============================================================
-- 6. TABLE PRIVILEGES (the 0002 lesson, built in this time)
-- ============================================================

grant select on public.lists to authenticated;
grant select, insert, update, delete on public.items to authenticated;
-- lists UPDATE/DELETE are granted too: RLS restricts them to the owner.
grant update, delete on public.lists to authenticated;
-- family_creator is read-only for clients.
grant select on public.family_creator to authenticated;

notify pgrst, 'reload schema';
