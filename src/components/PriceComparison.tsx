import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { supabase } from '../lib/supabase';
import { useApp } from '../context/AppContext';
import type { PriceRow } from '../types/database';

// Comparison groups rows by exact (item_id, unit_label) match — prices with
// different sizes/units are never compared.
type PriceGroup = {
  unitLabel: string;
  rows: PriceRow[];
  cheapest: PriceRow;
};

export default function PriceComparison() {
  const {
    groceryItems,
    stores,
    priceRows,
    pricesLoading,
    refreshPrices,
    addStore,
    addPrice,
    updatePrice,
    deletePrice,
    deleteStore,
    members,
    session,
  } = useApp();

  const [selectedItemId, setSelectedItemId] = useState<string>('');
  const [newStoreName, setNewStoreName] = useState('');
  const [storeFormOpen, setStoreFormOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Add-price form
  const [priceStoreId, setPriceStoreId] = useState('');
  const [priceValue, setPriceValue] = useState('');
  const [unitLabel, setUnitLabel] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editPrice, setEditPrice] = useState('');
  const [editUnit, setEditUnit] = useState('');

  // Delete confirmations
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmDeleteStore, setConfirmDeleteStore] = useState<string | null>(null);

  const selectedItems = groceryItems;
  const selectedItem = selectedItems.find((i) => i.id === selectedItemId) ?? null;

  // Load prices whenever the selected item changes.
  useEffect(() => {
    if (selectedItemId) {
      void refreshPrices(selectedItemId).catch((err) =>
        setFormError(
          err instanceof Error ? err.message : (err as { message?: string }).message ?? 'Could not load prices.',
        ),
      );
    }
  }, [selectedItemId, refreshPrices]);

  // Realtime: subscribe to price changes for the selected item, so edits from
  // other family members appear without a refresh. The channel is per-item:
  // switching items or unmounting tears it down and rebuilds it.
  useEffect(() => {
    if (!selectedItemId) return;

    const channel = supabase
      .channel(`price-comparison-${selectedItemId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'item_prices', filter: `item_id=eq.${selectedItemId}` },
        () => {
          void refreshPrices(selectedItemId).catch(() => undefined);
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [selectedItemId, refreshPrices]);

  // Group prices by exact unit_label; cheapest per group is the first row
  // (refreshPrices orders ascending by price).
  const groups: PriceGroup[] = useMemo(() => {
    if (!selectedItemId) return [];
    const byUnit = new Map<string, PriceRow[]>();
    for (const row of priceRows) {
      const list = byUnit.get(row.unit_label) ?? [];
      list.push(row);
      byUnit.set(row.unit_label, list);
    }
    const result: PriceGroup[] = [];
    for (const [unitLabel, rows] of byUnit) {
      const sorted = [...rows].sort((a, b) => a.price - b.price);
      result.push({ unitLabel, rows: sorted, cheapest: sorted[0] });
    }
    return result.sort((a, b) => b.rows.length - a.rows.length);
  }, [priceRows, selectedItemId]);

  // Recently used unit labels for the datalist.
  const recentUnitLabels = useMemo(() => {
    const seen = new Map<string, number>();
    for (const row of priceRows) {
      seen.set(row.unit_label, (seen.get(row.unit_label) ?? 0) + 1);
    }
    return [...seen.keys()].slice(0, 6);
  }, [priceRows]);

  const storeName = (storeId: string) => stores.find((s) => s.id === storeId)?.name ?? 'A store';
  const memberLabel = (userId: string) => {
    if (session?.user.id === userId) return 'You';
    return members?.find((m) => m.user_id === userId)?.email ?? 'A family member';
  };

  function validatePrice(value: string): number | null {
    const parsed = Number.parseFloat(value);
    if (Number.isNaN(parsed) || parsed <= 0) return null;
    return Math.round(parsed * 100) / 100;
  }

  async function handleAddStore(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);
    const name = newStoreName.trim();
    if (!name) {
      setFormError('Please enter a store name.');
      return;
    }
    try {
      await addStore(name);
      setNewStoreName('');
      setStoreFormOpen(false);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : (err as { message?: string }).message;
      setFormError(message ?? 'Could not add the store.');
    }
  }

  async function handleAddPrice(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);
    if (!selectedItemId) return;
    if (!priceStoreId) {
      setFormError('Please choose a store.');
      return;
    }
    const price = validatePrice(priceValue);
    if (price === null) {
      setFormError('Price must be a number greater than zero.');
      return;
    }
    const unit = unitLabel.trim();
    if (!unit) {
      setFormError('Please enter a size or unit, e.g. 500ml or 1kg.');
      return;
    }
    setSubmitting(true);
    try {
      await addPrice({ item_id: selectedItemId, store_id: priceStoreId, price, unit_label: unit });
      setPriceValue('');
      setUnitLabel('');
    } catch (err) {
      const message =
        err instanceof Error ? err.message : (err as { message?: string }).message;
      setFormError(message ?? 'Could not save the price.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveEdit(row: PriceRow) {
    setFormError(null);
    const price = validatePrice(editPrice);
    if (price === null) {
      setFormError('Price must be a number greater than zero.');
      return;
    }
    const unit = editUnit.trim();
    if (!unit) {
      setFormError('Please enter a size or unit.');
      return;
    }
    try {
      await updatePrice(row.id, price, unit);
      setEditingId(null);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : (err as { message?: string }).message;
      setFormError(message ?? 'Could not save your changes.');
    }
  }

  async function handleDeletePrice(row: PriceRow) {
    setFormError(null);
    try {
      await deletePrice(row.id);
      setConfirmDeleteId(null);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : (err as { message?: string }).message;
      setFormError(message ?? 'Could not delete the price.');
    }
  }

  async function handleDeleteStore(storeId: string) {
    setFormError(null);
    try {
      await deleteStore(storeId);
      setConfirmDeleteStore(null);
      if (priceStoreId === storeId) setPriceStoreId('');
    } catch (err) {
      const message =
        err instanceof Error ? err.message : (err as { message?: string }).message;
      setFormError(message ?? 'Could not delete the store.');
    }
  }

  return (
    <section className="card">
      <h2 className="text-lg font-semibold text-charcoal">Price comparison</h2>
      <p className="mt-1 text-sm text-charcoal/60">
        Record and compare prices across stores — per size, so 500ml never competes with 1L.
      </p>

      {formError && (
        <div role="alert" className="alert mt-4">
          {formError}
        </div>
      )}

      {/* Item picker + store management */}
      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
        <select
          value={selectedItemId}
          onChange={(e) => {
            setSelectedItemId(e.target.value);
            setEditingId(null);
            setConfirmDeleteId(null);
          }}
          aria-label="Choose a grocery item"
          className="input flex-1"
        >
          <option value="">Choose an item to compare…</option>
          {groceryItems.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => setStoreFormOpen((open) => !open)}
          aria-expanded={storeFormOpen}
          className="btn-outline"
        >
          {storeFormOpen ? '▾ Close' : `Stores (${stores.length}) ▸`}
        </button>
      </div>

      {/* Add-store form */}
      {storeFormOpen && (
        <div className="mt-3 rounded-2xl bg-cream p-4">
          <form onSubmit={handleAddStore} className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={newStoreName}
              onChange={(e) => setNewStoreName(e.target.value)}
              maxLength={50}
              placeholder="Store name, e.g. Tesco"
              aria-label="Store name"
              className="input flex-1 bg-white py-2"
            />
            <button
              type="submit"
              className="btn-primary px-5 py-2 text-sm"
            >
              Add store
            </button>
          </form>
          {stores.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {stores.map((store) =>
                confirmDeleteStore === store.id ? (
                  <span key={store.id} className="inline-flex items-center gap-2 rounded-full bg-white px-3 py-1 text-sm">
                    <span className="text-charcoal/70">Delete {store.name}?</span>
                    <button
                      type="button"
                      onClick={() => void handleDeleteStore(store.id)}
                      className="rounded-full bg-red-600 px-3 py-0.5 text-xs font-medium text-white hover:bg-red-700"
                    >
                      Yes
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteStore(null)}
                      className="rounded-full border border-sage-light px-3 py-0.5 text-xs text-charcoal/80 hover:border-sage"
                    >
                      No
                    </button>
                  </span>
                ) : (
                  <span
                    key={store.id}
                    className="chip"
                  >
                    {store.name}
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteStore(store.id)}
                      aria-label={`Delete store ${store.name}`}
                      className="text-xs text-red-700 hover:text-red-900"
                    >
                      ✕
                    </button>
                  </span>
                ),
              )}
            </div>
          )}
          <p className="mt-2 text-xs text-charcoal/50">
            Deleting a store also removes its recorded prices.
          </p>
        </div>
      )}

      {/* Add-price form (once an item is chosen) */}
      {selectedItem && (
        <form onSubmit={handleAddPrice} className="mt-4 space-y-3 rounded-2xl bg-cream p-4" noValidate>
          <div className="grid gap-3 sm:grid-cols-3">
            <select
              value={priceStoreId}
              onChange={(e) => setPriceStoreId(e.target.value)}
              aria-label="Store"
              className="input bg-white"
            >
              <option value="">Store…</option>
              {stores.map((store) => (
                <option key={store.id} value={store.id}>
                  {store.name}
                </option>
              ))}
            </select>
            <input
              type="number"
              value={priceValue}
              onChange={(e) => setPriceValue(e.target.value)}
              min="0.01"
              step="0.01"
              placeholder="Price, e.g. 2.50"
              aria-label="Price"
              className="input bg-white"
            />
            <input
              type="text"
              value={unitLabel}
              onChange={(e) => setUnitLabel(e.target.value)}
              maxLength={50}
              list="recent-unit-labels"
              placeholder="Size, e.g. 500ml"
              aria-label="Size or unit"
              className="input bg-white"
            />
            <datalist id="recent-unit-labels">
              {recentUnitLabels.map((label) => (
                <option key={label} value={label} />
              ))}
            </datalist>
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="btn-primary px-5 py-2 text-sm"
          >
            {submitting ? 'Saving…' : `Add price for ${selectedItem.name}`}
          </button>
        </form>
      )}

      {/* Price groups */}
      {selectedItem && pricesLoading && priceRows.length === 0 && (
        <div className="flex items-center justify-center gap-3 py-6 text-charcoal/70">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-sage border-t-transparent" aria-hidden />
          <span className="text-sm">Loading prices…</span>
        </div>
      )}

      {selectedItem && !pricesLoading && groups.length === 0 && (
        <div className="mt-4 rounded-2xl bg-cream p-6 text-center">
          <p className="text-2xl" aria-hidden>
            🏷️
          </p>
          <p className="mt-2 font-medium text-charcoal">No prices recorded yet</p>
          <p className="mt-1 text-sm text-charcoal/60">
            Add a price above — record the same size at different stores to compare.
          </p>
        </div>
      )}

      {groups.map((group) => (
        <div key={group.unitLabel} className="mt-6">
          <h3 className="text-sm font-semibold text-charcoal">
            {selectedItem?.name} · {group.unitLabel}
          </h3>
          <ul className="mt-2 divide-y divide-sage-light/60">
            {group.rows.map((row) =>
              editingId === row.id ? (
                <li key={row.id} className="flex flex-wrap items-center gap-2 py-2">
                  <input
                    type="number"
                    value={editPrice}
                    onChange={(e) => setEditPrice(e.target.value)}
                    min="0.01"
                    step="0.01"
                    aria-label="Edit price"
                    className="input w-24 px-3 py-1.5"
                  />
                  <input
                    type="text"
                    value={editUnit}
                    onChange={(e) => setEditUnit(e.target.value)}
                    maxLength={50}
                    aria-label="Edit unit"
                    className="input w-28 px-3 py-1.5"
                  />
                  <button
                    type="button"
                    onClick={() => void handleSaveEdit(row)}
                    className="rounded-full bg-sage px-4 py-1.5 text-sm font-medium text-white hover:bg-sage-dark"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingId(null)}
                    className="btn-outline"
                  >
                    Cancel
                  </button>
                </li>
              ) : (
                <li
                  key={row.id}
                  className={`flex flex-wrap items-center justify-between gap-2 py-2 ${
                    row.id === group.cheapest.id
                      ? 'rounded-xl border-l-4 border-sage-dark bg-sage-light/40 px-3'
                      : ''
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <p className={`truncate text-charcoal ${row.id === group.cheapest.id ? 'font-bold' : 'font-medium'}`}>
                      {storeName(row.store_id)} — RM {row.price.toFixed(2)}
                      {row.id === group.cheapest.id && (
                        <span className="ml-2 rounded-full bg-sage px-2.5 py-0.5 text-xs font-medium text-white">
                          Cheapest
                        </span>
                      )}
                      {row.id !== group.cheapest.id && (
                        <span className="ml-2 text-xs text-charcoal/60">
                          +RM {(row.price - group.cheapest.price).toFixed(2)}
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-charcoal/50">
                      {row.unit_label} · recorded by {memberLabel(row.recorded_by)}
                    </p>
                  </div>
                  {confirmDeleteId === row.id ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleDeletePrice(row)}
                        className="btn-danger"
                      >
                        Yes, delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="btn-outline"
                      >
                        No
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(row.id);
                          setEditPrice(String(row.price));
                          setEditUnit(row.unit_label);
                        }}
                        className="btn-outline"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(row.id)}
                        className="btn-danger-outline"
                      >
                        Delete
                      </button>
                    </div>
                  )}
                </li>
              ),
            )}
          </ul>
        </div>
      ))}
    </section>
  );
}
