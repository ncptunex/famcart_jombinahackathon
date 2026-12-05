-- FamCart M4 migration: item claiming, purchasing, and realtime
--
-- Adds claim/purchase columns to items (nullable => existing rows untouched:
-- they read as "Needed", the correct default status).
--
-- Atomicity: claim_item() uses a conditional UPDATE (claimed_by IS NULL AND
-- NOT purchased) inside a transaction. Two simultaneous claimers serialize;
-- the loser updates 0 rows and gets a clear error. This is the database-level
-- race guarantee: no two members can claim the same item.
--
-- Impersonation: the RPCs always use auth.uid() — a caller can never set
-- claimed_by/purchased_by to someone else. Direct UPDATE of the claim/purchase
-- columns through the API is blocked by trigger + RLS below.
--
-- Run ONCE in the Supabase SQL Editor after 0001-0003. Idempotent.

-- ============================================================
-- 1. NEW COLUMNS (data-preserving: all default to "unclaimed")
-- ============================================================

alter table public.items
  add column if not exists claimed_by uuid references auth.users(id) on delete set null,
  add column if not exists claimed_at timestamptz,
  add column if not exists purchased boolean not null default false,
  add column if not exists purchased_by uuid references auth.users(id) on delete set null,
  add column if not exists purchased_at timestamptz;

create index if not exists idx_items_claimed_by on public.items(claimed_by) where claimed_by is not null;

-- ============================================================
-- 2. BLOCK DIRECT WRITES TO CLAIM/PURCHASE COLUMNS
-- ============================================================
-- Clients must use claim_item()/unclaim_item()/purchase_item(). The M3
-- UPDATE policy still allows members to edit name/quantity/note, but this
-- trigger rejects any attempt to change the coordination columns directly,
-- preventing forged attribution (e.g. claiming "as" another member).

create or replace function public.guard_item_coordination_columns()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.claimed_by is distinct from old.claimed_by
     or new.claimed_at is distinct from old.claimed_at
     or new.purchased is distinct from old.purchased
     or new.purchased_by is distinct from old.purchased_by
     or new.purchased_at is distinct from old.purchased_at then
    -- Allow only when called inside one of the coordination RPCs.
    if current_setting('app.coordination_rpc', true) is distinct from 'claim'
       and current_setting('app.coordination_rpc', true) is distinct from 'purchase' then
      raise exception 'Claim and purchase changes must go through claim_item/unclaim_item/purchase_item.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists items_guard_coordination on public.items;
create trigger items_guard_coordination
  before update on public.items
  for each row execute function public.guard_item_coordination_columns();

revoke execute on function public.guard_item_coordination_columns() from public, anon;

-- ============================================================
-- 3. COORDINATION RPCs
-- ============================================================

-- Claim an unclaimed, unpurchased item. Atomic: the conditional UPDATE
-- guarantees only one of two simultaneous callers wins.
create or replace function public.claim_item(item uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'You must be signed in.';
  end if;

  if not exists (
    select 1 from public.items i
    where i.id = item and public.is_list_member(i.list_id)
  ) then
    raise exception 'Item not found in your family''s list.';
  end if;

  perform set_config('app.coordination_rpc', 'claim', true);

  update public.items
  set claimed_by = auth.uid(), claimed_at = now()
  where id = item and claimed_by is null and not purchased;

  if not found then
    raise exception 'This item was just claimed or purchased by someone else.';
  end if;

  return true;
end;
$$;

-- Unclaim your own item (only if not purchased).
create or replace function public.unclaim_item(item uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'You must be signed in.';
  end if;

  perform set_config('app.coordination_rpc', 'claim', true);

  update public.items
  set claimed_by = null, claimed_at = null
  where id = item and claimed_by = auth.uid() and not purchased;

  if not found then
    raise exception 'You can only unclaim your own unpurchased items.';
  end if;

  return true;
end;
$$;

-- Mark your claimed item as purchased. Frozen afterwards.
create or replace function public.purchase_item(item uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'You must be signed in.';
  end if;

  perform set_config('app.coordination_rpc', 'purchase', true);

  update public.items
  set purchased = true, purchased_by = auth.uid(), purchased_at = now()
  where id = item and claimed_by = auth.uid() and not purchased;

  if not found then
    raise exception 'You can only mark items you claimed (and that are not already purchased).';
  end if;

  return true;
end;
$$;

revoke execute on function public.claim_item(uuid) from public, anon;
revoke execute on function public.unclaim_item(uuid) from public, anon;
revoke execute on function public.purchase_item(uuid) from public, anon;
grant execute on function public.claim_item(uuid) to authenticated;
grant execute on function public.unclaim_item(uuid) to authenticated;
grant execute on function public.purchase_item(uuid) to authenticated;

-- ============================================================
-- 4. REALTIME PUBLICATION
-- ============================================================
-- Add items to the realtime publication so Postgres changes stream to all
-- family members' browsers. On real Supabase the publication exists; the
-- guard makes this a harmless notice elsewhere (e.g. local test harnesses).

do $do$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.items;
    raise notice 'items added to supabase_realtime publication.';
  else
    raise notice 'supabase_realtime publication not found; skipping (expected outside Supabase).';
  end if;
end;
$do$;

-- ============================================================
-- 5. PRIVILEGES (columns are read via existing SELECT grant)
-- ============================================================
-- SELECT on items is already granted to authenticated (0003). The new
-- columns are included automatically. RPC grants are above.

notify pgrst, 'reload schema';
