-- FamCart M5 migration: stores and manual price comparison
--
-- Design (approved):
--   * stores: per-family named stores (unique per family).
--   * item_prices: one price per (item, store, unit_label). unit_label is
--     NOT NULL, trimmed, non-empty — so the UNIQUE constraint is reliable
--     (NULLs never skip it). Prices use numeric(10,2), CHECK (price > 0).
--   * Comparison key: (item_id, unit_label) exactly. Different sizes/units
--     are never compared.
--   * recorded_by is forced on INSERT (trigger) and immutable on UPDATE
--     (guard trigger) — attribution cannot be forged or reassigned.
--   * All family members may view/add/edit/delete stores and prices for
--     their own family (approved decision 1).
--
-- Run ONCE in the Supabase SQL Editor after 0001-0004. Idempotent.

-- ============================================================
-- 1. TABLES
-- ============================================================

create table if not exists public.stores (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 50),
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (family_id, name)
);

create table if not exists public.item_prices (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.items(id) on delete cascade,
  store_id uuid not null references public.stores(id) on delete cascade,
  price numeric(10,2) not null check (price > 0),
  unit_label text not null check (char_length(btrim(unit_label)) between 1 and 50),
  recorded_by uuid not null references auth.users(id) on delete cascade,
  recorded_at timestamptz not null default now(),
  unique (item_id, store_id, unit_label)
);

create index if not exists idx_item_prices_item on public.item_prices(item_id);
create index if not exists idx_stores_family on public.stores(family_id);

-- ============================================================
-- 2. MEMBERSHIP HELPERS (security definer, used by RLS)
-- ============================================================

-- Caller belongs to the family that owns the store?
create or replace function public.is_store_family_member(store uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.stores s
    join public.members m on m.family_id = s.family_id
    where s.id = store and m.user_id = auth.uid()
  );
$$;

-- Caller belongs to the family that owns the priced item?
create or replace function public.is_price_family_member(price_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.item_prices p
    join public.items i on i.id = p.item_id
    join public.lists l on l.id = i.list_id
    join public.members m on m.family_id = l.family_id
    where p.id = price_id and m.user_id = auth.uid()
  );
$$;

revoke execute on function public.is_store_family_member(uuid) from public, anon;
revoke execute on function public.is_price_family_member(uuid) from public, anon;
grant execute on function public.is_store_family_member(uuid) to authenticated;
grant execute on function public.is_price_family_member(uuid) to authenticated;

-- INSERT-policy helpers: evaluate the NEW row before it exists in the table.
-- Is the caller a member of the family the new store row claims to be for?
create or replace function public.is_store_insert_allowed(fam uuid)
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

-- Is the caller a member of the family owning the NEW price row's item
-- (and is the store in the same family)?
create or replace function public.is_price_insert_allowed(item uuid, store uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.items i
    join public.lists l on l.id = i.list_id
    join public.members m on m.family_id = l.family_id
    where i.id = item and m.user_id = auth.uid()
  )
  and exists (
    select 1
    from public.stores s
    join public.members m on m.family_id = s.family_id
    where s.id = store and m.user_id = auth.uid()
  );
$$;

revoke execute on function public.is_store_insert_allowed(uuid) from public, anon;
grant execute on function public.is_store_insert_allowed(uuid) to authenticated;
revoke execute on function public.is_price_insert_allowed(uuid, uuid) from public, anon;
grant execute on function public.is_price_insert_allowed(uuid, uuid) to authenticated;

-- ============================================================
-- 3. ATTRIBUTION TRIGGERS
-- ============================================================

-- recorded_by forced to the caller on INSERT (cannot be forged).
create or replace function public.set_price_recorder()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.recorded_by := auth.uid();
  new.recorded_at := now();
  -- Normalize the unit label: trimmed, non-empty (CHECK enforces length).
  new.unit_label := btrim(new.unit_label);
  return new;
end;
$$;

-- recorded_by/recorded_at are immutable; unit_label stays normalized on edit.
create or replace function public.guard_price_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.recorded_by is distinct from old.recorded_by
     or new.recorded_at is distinct from old.recorded_at then
    raise exception 'The price recorder cannot be changed.';
  end if;
  new.unit_label := btrim(new.unit_label);
  return new;
end;
$$;

drop trigger if exists prices_force_recorder on public.item_prices;
create trigger prices_force_recorder
  before insert on public.item_prices
  for each row execute function public.set_price_recorder();

drop trigger if exists prices_guard_update on public.item_prices;
create trigger prices_guard_update
  before update on public.item_prices
  for each row execute function public.guard_price_update();

revoke execute on function public.set_price_recorder() from public, anon;
revoke execute on function public.guard_price_update() from public, anon;

-- Stores: force created_by on INSERT (attribution), normalize name.
create or replace function public.set_store_creator()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.created_by := auth.uid();
  new.name := btrim(new.name);
  return new;
end;
$$;

drop trigger if exists stores_force_creator on public.stores;
create trigger stores_force_creator
  before insert on public.stores
  for each row execute function public.set_store_creator();

revoke execute on function public.set_store_creator() from public, anon;

-- ============================================================
-- 4. ROW LEVEL SECURITY
-- ============================================================

alter table public.stores enable row level security;
alter table public.item_prices enable row level security;

-- stores: all four operations for family members (approved decision 1).
create policy "stores: members can view"
  on public.stores for select
  to authenticated
  using (public.is_store_family_member(stores.id));

create policy "stores: members can insert"
  on public.stores for insert
  to authenticated
  with check (public.is_store_insert_allowed(family_id));

create policy "stores: members can update"
  on public.stores for update
  to authenticated
  using (public.is_store_family_member(stores.id))
  with check (public.is_store_family_member(stores.id));

create policy "stores: members can delete"
  on public.stores for delete
  to authenticated
  using (public.is_store_family_member(stores.id));

-- item_prices: all four operations for the family that owns the item.
-- INSERT/UPDATE with-check ensures a price row is only ever attached to an
-- item (and store) belonging to the caller's family.
create policy "item_prices: members can view"
  on public.item_prices for select
  to authenticated
  using (public.is_price_family_member(item_prices.id));

create policy "item_prices: members can insert"
  on public.item_prices for insert
  to authenticated
  with check (public.is_price_insert_allowed(item_id, store_id));

create policy "item_prices: members can update"
  on public.item_prices for update
  to authenticated
  using (public.is_price_family_member(item_prices.id))
  with check (public.is_price_family_member(item_prices.id));

create policy "item_prices: members can delete"
  on public.item_prices for delete
  to authenticated
  using (public.is_price_family_member(item_prices.id));

-- ============================================================
-- 5. REALTIME PUBLICATION
-- ============================================================

do $do$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.item_prices;
    alter publication supabase_realtime add table public.stores;
    raise notice 'item_prices and stores added to supabase_realtime publication.';
  else
    raise notice 'supabase_realtime publication not found; skipping (expected outside Supabase).';
  end if;
end;
$do$;

-- ============================================================
-- 6. TABLE PRIVILEGES
-- ============================================================

grant select, insert, update, delete on public.stores to authenticated;
grant select, insert, update, delete on public.item_prices to authenticated;

notify pgrst, 'reload schema';
