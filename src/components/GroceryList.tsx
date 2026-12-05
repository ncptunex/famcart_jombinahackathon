import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useApp } from '../context/AppContext';
import type { GroceryItem } from '../types/database';
function validateItem(name: string, quantity: number, note: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return 'Please enter an item name.';
  if (trimmed.length > 100) return 'Item name must be 100 characters or fewer.';
  if (!Number.isInteger(quantity) || quantity < 1) return 'Quantity must be a whole number of 1 or more.';
  if (note.length > 200) return 'Note must be 200 characters or fewer.';
  return null;
}

export default function GroceryList() {
  const {
    groceryItems,
    groceryLoading,
    groceryError,
    members,
    session,
    addGroceryItem,
    updateGroceryItem,
    deleteGroceryItem,
    claimItem,
    unclaimItem,
    purchaseItem,
    refreshGroceries,
  } = useApp();

  // Add-form state
  const [name, setName] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Edit state (one item at a time)
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editQuantity, setEditQuantity] = useState('1');
  const [editNote, setEditNote] = useState('');

  // Delete confirmation state — auto-dismisses after 8s if abandoned.
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const dismissTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const requestDeleteConfirm = (id: string) => {
    setEditingId(null);
    setConfirmDeleteId(id);
    if (dismissTimer.current) clearTimeout(dismissTimer.current);
    dismissTimer.current = setTimeout(() => setConfirmDeleteId(null), 8000);
  };

  const cancelDeleteConfirm = () => {
    if (dismissTimer.current) clearTimeout(dismissTimer.current);
    setConfirmDeleteId(null);
  };

  useEffect(() => {
    return () => {
      if (dismissTimer.current) clearTimeout(dismissTimer.current);
    };
  }, []);

  const memberLabel = (userId: string | null): string => {
    if (!userId) return 'Someone';
    if (session?.user.id === userId) return 'You';
    return members?.find((m) => m.user_id === userId)?.email ?? 'A family member';
  };

  const translateCoordinationError = (message: string): string => {
    if (message.includes('just claimed')) {
      return 'Someone else claimed this item moments ago — the list has updated.';
    }
    if (message.includes('only unclaim')) {
      return 'You can only unclaim items you claimed that are not purchased yet.';
    }
    if (message.includes('only mark')) {
      return 'You can only mark items you claimed, and only once.';
    }
    return message;
  };

  async function runCoordination(
    action: 'claim' | 'unclaim' | 'purchase',
    item: GroceryItem,
  ): Promise<void> {
    setActionError(null);
    setBusyId(item.id);
    try {
      if (action === 'claim') await claimItem(item.id);
      if (action === 'unclaim') await unclaimItem(item.id);
      if (action === 'purchase') await purchaseItem(item.id);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : (err as { message?: string }).message;
      setActionError(translateCoordinationError(message ?? 'Something went wrong.'));
      // Refresh anyway: the failure usually means someone else changed the item.
      void refreshGroceries();
    } finally {
      setBusyId(null);
    }
  }

  const parseQuantity = (value: string): number => {
    const parsed = Number.parseInt(value, 10);
    return Number.isNaN(parsed) ? 0 : parsed;
  };

  async function handleAdd(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);
    const qty = parseQuantity(quantity);
    const validation = validateItem(name, qty, note.trim());
    if (validation) {
      setFormError(validation);
      return;
    }
    setSubmitting(true);
    try {
      await addGroceryItem({ name: name.trim(), quantity: qty, note: note.trim() || null });
      setName('');
      setQuantity('1');
      setNote('');
    } catch (err) {
      const message =
        err instanceof Error ? err.message : (err as { message?: string }).message;
      setFormError(message ?? 'Could not add the item. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  function startEdit(item: GroceryItem) {
    setActionError(null);
    setConfirmDeleteId(null);
    setEditingId(item.id);
    setEditName(item.name);
    setEditQuantity(String(item.quantity));
    setEditNote(item.note ?? '');
  }

  async function handleSaveEdit(item: GroceryItem) {
    setActionError(null);
    const qty = parseQuantity(editQuantity);
    const validation = validateItem(editName, qty, editNote.trim());
    if (validation) {
      setActionError(validation);
      return;
    }
    try {
      await updateGroceryItem(item.id, { name: editName.trim(), quantity: qty, note: editNote.trim() || null });
      setEditingId(null);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : (err as { message?: string }).message;
      setActionError(message ?? 'Could not save your changes. Please try again.');
    }
  }

  async function handleDelete(item: GroceryItem) {
    setActionError(null);
    try {
      await deleteGroceryItem(item.id);
      setConfirmDeleteId(null);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : (err as { message?: string }).message;
      setActionError(message ?? 'Could not delete the item. Please try again.');
    }
  }

  return (
    <section className="card">
      <h2 className="text-lg font-semibold text-charcoal">Grocery list</h2>
      <p className="mt-1 text-sm text-charcoal/60">
        Items everyone in the family can see, edit and buy.
      </p>

      {/* Add form */}
      <form onSubmit={handleAdd} className="mt-4 space-y-3" noValidate>
        <div className="flex flex-col gap-3 sm:flex-row">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={100}
            placeholder="Add an item, e.g. Milk"
            aria-label="Item name"
            className="input flex-1"
          />
          <input
            type="number"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            min={1}
            step={1}
            aria-label="Quantity"
            className="input w-full sm:w-24"
          />
          <button
            type="submit"
            disabled={submitting}
            className="btn-primary"
          >
            {submitting ? 'Adding…' : 'Add item'}
          </button>
        </div>
        <input
          type="text"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={200}
          placeholder="Optional note, e.g. low-fat, 1.5L"
          aria-label="Optional note"
          className="input py-2 text-sm"
        />
        {formError && (
          <p role="alert" className="alert">
            {formError}
          </p>
        )}
      </form>

      {/* List states */}
      {groceryError && (
        <div className="alert mt-4" role="alert">
          {groceryError}
        </div>
      )}
      {actionError && (
        <div className="alert mt-4" role="alert">
          {actionError}
        </div>
      )}

      {groceryLoading && groceryItems.length === 0 && (
        <div className="flex items-center justify-center gap-3 py-8 text-charcoal/70">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-sage border-t-transparent" aria-hidden />
          <span className="text-sm">Loading groceries…</span>
        </div>
      )}

      {!groceryLoading && groceryItems.length === 0 && !groceryError && (
        <div className="mt-4 rounded-2xl bg-cream p-6 text-center">
          <p className="text-2xl" aria-hidden>
            🛒
          </p>
          <p className="mt-2 font-medium text-charcoal">The list is empty</p>
          <p className="mt-1 text-sm text-charcoal/60">
            Add your first grocery item above — everyone in the family will see it.
          </p>
        </div>
      )}

      {groceryItems.length > 0 && (
        <ul className="mt-4 divide-y divide-sage-light/60">
          {groceryItems.map((item) =>
            editingId === item.id ? (
              <li key={item.id} className="py-4">
                <div className="space-y-3">
                  <div className="flex flex-col gap-3 sm:flex-row">
                    <input
                      type="text"
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      maxLength={100}
                      aria-label="Edit item name"
                      className="input flex-1"
                    />
                    <input
                      type="number"
                      value={editQuantity}
                      onChange={(e) => setEditQuantity(e.target.value)}
                      min={1}
                      step={1}
                      aria-label="Edit quantity"
                      className="input w-full sm:w-24"
                    />
                  </div>
                  <input
                    type="text"
                    value={editNote}
                    onChange={(e) => setEditNote(e.target.value)}
                    maxLength={200}
                    placeholder="Optional note"
                    aria-label="Edit note"
                    className="input py-2 text-sm"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => void handleSaveEdit(item)}
                      className="btn-primary px-5 py-2 text-sm"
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
                  </div>
                </div>
              </li>
            ) : (
              <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div className="min-w-0 flex-1">
                  <p
                    className={`truncate font-medium ${
                      item.purchased ? 'text-charcoal/40 line-through' : 'text-charcoal'
                    }`}
                  >
                    {item.name}
                    <span className="ml-2 rounded-full bg-sage-light/50 px-2 py-0.5 text-xs text-sage-dark">
                      ×{item.quantity}
                    </span>
                  </p>
                  {item.note && <p className="truncate text-sm text-charcoal/60">{item.note}</p>}

                  {/* Status badge: Needed / Claimed / Purchased */}
                  <p className="mt-1 text-xs">
                    {item.purchased ? (
                      <span className="badge-purchased">
                        ✓ Purchased by {memberLabel(item.purchased_by)}
                      </span>
                    ) : item.claimed_by ? (
                      <span className="badge-claimed">
                        🙋 Claimed by {memberLabel(item.claimed_by)}
                      </span>
                    ) : (
                      <span className="badge-needed">
                        🛒 Needed
                      </span>
                    )}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {confirmDeleteId === item.id ? (
                    <>
                      <span className="text-sm text-charcoal/70">Delete?</span>
                      <button
                        type="button"
                        onClick={() => void handleDelete(item)}
                        className="btn-danger"
                      >
                        Yes, delete
                      </button>
                      <button
                        type="button"
                        onClick={() => cancelDeleteConfirm()}
                        className="btn-outline"
                      >
                        No
                      </button>
                    </>
                  ) : (
                    <>
                      {/* Coordination actions */}
                      {!item.purchased && (
                        <>
                          {!item.claimed_by && (
                            <button
                              type="button"
                              disabled={busyId === item.id}
                              onClick={() => void runCoordination('claim', item)}
                              className="rounded-full bg-sage px-4 py-1.5 text-sm font-medium text-white transition hover:bg-sage-dark disabled:cursor-not-allowed disabled:opacity-60"
                            >
                              {busyId === item.id ? '…' : 'Claim'}
                            </button>
                          )}
                          {item.claimed_by === session?.user.id && (
                            <>
                              <button
                                type="button"
                                disabled={busyId === item.id}
                                onClick={() => void runCoordination('purchase', item)}
                                className="btn-dark"
                              >
                                {busyId === item.id ? '…' : 'Mark purchased'}
                              </button>
                              <button
                                type="button"
                                disabled={busyId === item.id}
                                onClick={() => void runCoordination('unclaim', item)}
                                className="rounded-full border border-sage-light px-4 py-1.5 text-sm text-charcoal/80 transition hover:border-sage disabled:cursor-not-allowed disabled:opacity-60"
                              >
                                Unclaim
                              </button>
                            </>
                          )}
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => startEdit(item)}
                        className="btn-outline"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => requestDeleteConfirm(item.id)}
                        className="btn-danger-outline"
                      >
                        Delete
                      </button>
                    </>
                  )}
                </div>
              </li>
            ),
          )}
        </ul>
      )}
    </section>
  );
}
