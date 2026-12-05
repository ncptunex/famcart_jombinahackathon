import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import type { Family, GroceryItem, GroceryItemInput, GroceryList, Member, PriceRow, PriceRowInput, Store } from '../types/database';

type AppStatus = 'loading' | 'unauthenticated' | 'onboarding' | 'ready' | 'error';

type AppState = {
  status: AppStatus;
  session: Session | null;
  family: Family | null;
  members: Member[] | null;
  loadError: string | null;
  groceryList: GroceryList | null;
  groceryItems: GroceryItem[];
  groceryLoading: boolean;
  groceryError: string | null;
  refreshGroceries: () => Promise<void>;
  addGroceryItem: (input: GroceryItemInput) => Promise<void>;
  updateGroceryItem: (id: string, input: GroceryItemInput) => Promise<void>;
  deleteGroceryItem: (id: string) => Promise<void>;
  claimItem: (id: string) => Promise<void>;
  unclaimItem: (id: string) => Promise<void>;
  purchaseItem: (id: string) => Promise<void>;
  stores: Store[];
  priceRows: PriceRow[];
  pricesLoading: boolean;
  refreshStores: () => Promise<void>;
  refreshPrices: (itemId: string) => Promise<void>;
  addStore: (name: string) => Promise<void>;
  addPrice: (input: PriceRowInput) => Promise<void>;
  updatePrice: (id: string, price: number, unitLabel: string) => Promise<void>;
  deletePrice: (id: string) => Promise<void>;
  deleteStore: (id: string) => Promise<void>;
  refreshFamily: () => Promise<void>;
  signOut: () => Promise<void>;
};

const AppContext = createContext<AppState | null>(null);

async function loadFamilyData(userId: string): Promise<{ family: Family | null; members: Member[] | null }> {
  const { data: memberRow, error: memberError } = await supabase
    .from('members')
    .select('family_id')
    .eq('user_id', userId)
    .maybeSingle();

  if (memberError) throw memberError;
  if (!memberRow) return { family: null, members: null };

  const familyId = memberRow.family_id;

  const [familyResult, membersResult] = await Promise.all([
    supabase.from('families').select('*').eq('id', familyId).maybeSingle(),
    supabase
      .from('members')
      .select('id, family_id, user_id, role, joined_at')
      .eq('family_id', familyId)
      .order('joined_at', { ascending: true }),
  ]);

  if (familyResult.error) throw familyResult.error;
  if (membersResult.error) throw membersResult.error;

  const members = (membersResult.data ?? []) as Member[];

  // Attach each member's profile email so the dashboard shows readable labels.
  if (members.length > 0) {
    const { data: profileRows, error: profileError } = await supabase
      .from('profiles')
      .select('user_id, email')
      .in('user_id', members.map((m) => m.user_id));
    if (!profileError && profileRows) {
      const emailByUser = new Map(profileRows.map((p: { user_id: string; email: string | null }) => [p.user_id, p.email]));
      for (const m of members) {
        m.email = emailByUser.get(m.user_id) ?? null;
      }
    }
  }

  return { family: (familyResult.data as Family) ?? null, members };
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AppStatus>('loading');
  const [session, setSession] = useState<Session | null>(null);
  const [family, setFamily] = useState<Family | null>(null);
  const [members, setMembers] = useState<Member[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const refreshFamily = useCallback(async () => {
    const current = await supabase.auth.getSession();
    const s = current.data.session;
    setSession(s);
    if (!s) {
      setFamily(null);
      setMembers(null);
      setLoadError(null);
      setStatus('unauthenticated');
      return;
    }
    try {
      const data = await loadFamilyData(s.user.id);
      setFamily(data.family);
      setMembers(data.members);
      setLoadError(null);
      setStatus(data.family ? 'ready' : 'onboarding');
    } catch (err) {
      console.error('Failed to load family data', err);
      // Surface the failure instead of silently falling back to onboarding,
      // which previously made users stuck with no way to recover.
      // Supabase/PostgREST errors carry .message but are not Error instances.
      const message =
        err instanceof Error ? err.message : (err as { message?: string }).message;
      setLoadError(message ?? 'Could not load your family data.');
      setStatus('error');
    }
  }, []);

  // ===== Grocery list state and actions =====

  const [groceryList, setGroceryList] = useState<GroceryList | null>(null);
  const [groceryItems, setGroceryItems] = useState<GroceryItem[]>([]);
  const [groceryLoading, setGroceryLoading] = useState(false);
  const [groceryError, setGroceryError] = useState<string | null>(null);

  const refreshGroceries = useCallback(async () => {
    setGroceryLoading(true);
    setGroceryError(null);
    try {
      // Provisioning RPC: returns the family's default list, creating it on
      // first call (backfills families created before the M3 migration).
      const { data: list, error: listError } = await supabase.rpc('get_or_create_default_list');
      if (listError) throw listError;
      if (!list) throw new Error('No grocery list found for your family.');
      const typedList = (Array.isArray(list) ? list[0] : list) as GroceryList;
      setGroceryList(typedList);

      const { data: items, error: itemsError } = await supabase
        .from('items')
        .select('*')
        .eq('list_id', typedList.id)
        .order('created_at', { ascending: false });
      if (itemsError) throw itemsError;
      setGroceryItems((items ?? []) as GroceryItem[]);
    } catch (err) {
      console.error('Failed to load grocery list', err);
      const message =
        err instanceof Error ? err.message : (err as { message?: string }).message;
      setGroceryError(message ?? 'Could not load the grocery list.');
    } finally {
      setGroceryLoading(false);
    }
  }, []);

  const addGroceryItem = useCallback(
    async (input: GroceryItemInput) => {
      if (!groceryList) throw new Error('The grocery list is not loaded yet.');
      const { error } = await supabase.from('items').insert({
        list_id: groceryList.id,
        name: input.name,
        quantity: input.quantity,
        note: input.note,
      });
      if (error) throw error;
      await refreshGroceries();
    },
    [groceryList, refreshGroceries],
  );

  const updateGroceryItem = useCallback(
    async (id: string, input: GroceryItemInput) => {
      const { error } = await supabase
        .from('items')
        .update({ name: input.name, quantity: input.quantity, note: input.note })
        .eq('id', id);
      if (error) throw error;
      await refreshGroceries();
    },
    [refreshGroceries],
  );

  const deleteGroceryItem = useCallback(
    async (id: string) => {
      const { error } = await supabase.from('items').delete().eq('id', id);
      if (error) throw error;
      await refreshGroceries();
    },
    [refreshGroceries],
  );

  // ===== Coordination actions (claim / unclaim / purchase) =====
  // All three go through security-definer RPCs that enforce family
  // membership, honest attribution, and atomic claiming at the database.

  const claimItem = useCallback(
    async (id: string) => {
      const { error } = await supabase.rpc('claim_item', { item: id });
      if (error) throw error;
      await refreshGroceries();
    },
    [refreshGroceries],
  );

  const unclaimItem = useCallback(
    async (id: string) => {
      const { error } = await supabase.rpc('unclaim_item', { item: id });
      if (error) throw error;
      await refreshGroceries();
    },
    [refreshGroceries],
  );

  const purchaseItem = useCallback(
    async (id: string) => {
      const { error } = await supabase.rpc('purchase_item', { item: id });
      if (error) throw error;
      await refreshGroceries();
    },
    [refreshGroceries],
  );

  // ===== Stores and price comparison (M5) =====

  const [stores, setStores] = useState<Store[]>([]);
  const [priceRows, setPriceRows] = useState<PriceRow[]>([]);
  const [pricesLoading, setPricesLoading] = useState(false);

  const refreshStores = useCallback(async () => {
    const { data, error } = await supabase
      .from('stores')
      .select('*')
      .order('created_at', { ascending: true });
    if (error) throw error;
    setStores((data ?? []) as Store[]);
  }, []);

  const refreshPrices = useCallback(async (itemId: string) => {
    setPricesLoading(true);
    try {
      const { data, error } = await supabase
        .from('item_prices')
        .select('*')
        .eq('item_id', itemId)
        .order('price', { ascending: true });
      if (error) throw error;
      setPriceRows((data ?? []) as PriceRow[]);
    } finally {
      setPricesLoading(false);
    }
  }, []);

  const addStore = useCallback(
    async (name: string) => {
      if (!family) throw new Error('Your family is not loaded yet.');
      const trimmed = name.trim();
      if (!trimmed) throw new Error('Please enter a store name.');
      const { error } = await supabase
        .from('stores')
        .insert({ family_id: family.id, name: trimmed });
      if (error) {
        if (error.code === '23505') {
          throw new Error('That store already exists in your family.');
        }
        throw error;
      }
      await refreshStores();
    },
    [family, refreshStores],
  );

  const addPrice = useCallback(
    async (input: PriceRowInput) => {
      const { error } = await supabase.from('item_prices').insert({
        item_id: input.item_id,
        store_id: input.store_id,
        price: input.price,
        unit_label: input.unit_label.trim(),
      });
      if (error) {
        if (error.code === '23505') {
          throw new Error('This price is already recorded for that store and size — edit it instead.');
        }
        throw error;
      }
      await refreshPrices(input.item_id);
    },
    [refreshPrices],
  );

  const updatePrice = useCallback(
    async (id: string, price: number, unitLabel: string) => {
      const { error } = await supabase
        .from('item_prices')
        .update({ price, unit_label: unitLabel.trim() })
        .eq('id', id);
      if (error) throw error;
      // Item id is already in priceRows; refresh current selection
      const row = priceRows.find((r) => r.id === id);
      if (row) await refreshPrices(row.item_id);
    },
    [priceRows, refreshPrices],
  );

  const deletePrice = useCallback(
    async (id: string) => {
      const { error } = await supabase.from('item_prices').delete().eq('id', id);
      if (error) throw error;
      const row = priceRows.find((r) => r.id === id);
      if (row) await refreshPrices(row.item_id);
    },
    [priceRows, refreshPrices],
  );

  const deleteStore = useCallback(
    async (id: string) => {
      const { error } = await supabase.from('stores').delete().eq('id', id);
      if (error) throw error;
      await refreshStores();
      // Prices for the deleted store are cascade-removed server-side.
      const affected = priceRows.filter((r) => r.store_id === id);
      if (affected.length > 0) {
        await refreshPrices(affected[0].item_id);
      }
    },
    [priceRows, refreshStores, refreshPrices],
  );

  // Load stores when the dashboard becomes active; clear on leave.
  useEffect(() => {
    if (status === 'ready') {
      void refreshStores().catch((err) => console.error('Failed to load stores', err));
    } else {
      setStores([]);
      setPriceRows([]);
    }
  }, [status, refreshStores]);

  // Load groceries whenever the user reaches the dashboard ('ready').
  useEffect(() => {
    if (status === 'ready') {
      void refreshGroceries();
    } else {
      setGroceryList(null);
      setGroceryItems([]);
      setGroceryError(null);
    }
  }, [status, refreshGroceries]);

  // ===== Realtime: broadcast item changes to every family member's screen =====
  useEffect(() => {
    if (status !== 'ready' || !groceryList) return;

    const channel = supabase
      .channel(`grocery-list-${groceryList.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'items', filter: `list_id=eq.${groceryList.id}` },
        () => {
          // Any insert/update/delete in our list: re-sync from the source of
          // truth. Cheap (one SELECT) and always consistent.
          void refreshGroceries();
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'stores' },
        () => {
          void refreshStores().catch(() => undefined);
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [status, groceryList, refreshGroceries, refreshStores]);

  useEffect(() => {
    void refreshFamily();
    const { data: sub } = supabase.auth.onAuthStateChange((_event, newSession) => {
      if (newSession) {
        void refreshFamily();
      } else {
        setSession(null);
        setFamily(null);
        setMembers(null);
        setLoadError(null);
        setStatus('unauthenticated');
      }
    });
    return () => sub.subscription.unsubscribe();
  }, [refreshFamily]);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    setSession(null);
    setFamily(null);
    setMembers(null);
    setLoadError(null);
    setStatus('unauthenticated');
  }, []);

  return (
    <AppContext.Provider
      value={{
        status,
        session,
        family,
        members,
        loadError,
        groceryList,
        groceryItems,
        groceryLoading,
        groceryError,
        refreshGroceries,
        addGroceryItem,
        updateGroceryItem,
        deleteGroceryItem,
        claimItem,
        unclaimItem,
        purchaseItem,
        stores,
        priceRows,
        pricesLoading,
        refreshStores,
        refreshPrices,
        addStore,
        addPrice,
        updatePrice,
        deletePrice,
        deleteStore,
        refreshFamily,
        signOut,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp(): AppState {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
