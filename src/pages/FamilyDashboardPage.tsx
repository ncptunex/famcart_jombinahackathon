import { useState } from 'react';
import { useApp } from '../context/AppContext';
import GroceryList from '../components/GroceryList';
import PriceComparison from '../components/PriceComparison';

export default function FamilyDashboardPage() {
  const { family, members, session, signOut } = useApp();
  const [copied, setCopied] = useState(false);

  if (!family || !members) {
    return (
      <div className="mx-auto max-w-2xl rounded-3xl bg-white p-8 text-center shadow-sm">
        <p className="text-charcoal/70">Loading your family…</p>
      </div>
    );
  }

  async function copyInviteCode() {
    if (!family) return;
    try {
      await navigator.clipboard.writeText(family.invite_code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Family header card */}
      <section className="card">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-sm text-charcoal/60">Your family</p>
            <h1 className="mt-1 text-2xl font-bold text-charcoal sm:text-3xl">{family.name}</h1>
            <p className="mt-1 text-sm text-charcoal/60">
              {members.length} {members.length === 1 ? 'member' : 'members'} · created{' '}
              {new Date(family.created_at).toLocaleDateString()}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void signOut()}
            className="btn-outline"
          >
            Log out
          </button>
        </div>

        {/* Invite code */}
        <div className="mt-6 rounded-2xl bg-cream p-5">
          <p className="text-sm font-medium text-charcoal">Invite code — share with family members</p>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <span className="select-all rounded-xl border-2 border-sage-dark bg-white px-5 py-2 font-mono text-2xl tracking-widest text-charcoal">
              {family.invite_code}
            </span>
            <button
              type="button"
              onClick={() => void copyInviteCode()}
              aria-live="polite"
              className="btn-primary px-4 py-2 text-sm"
            >
              {copied ? '✓ Copied!' : 'Copy code'}
            </button>
          </div>
        </div>
      </section>

      {/* Member list */}
      <section className="card">
        <h2 className="text-lg font-semibold text-charcoal">Members</h2>
        {members.length === 0 ? (
          <p className="mt-3 text-sm text-charcoal/60">No members found. This shouldn&apos;t happen — try refreshing.</p>
        ) : (
          <ul className="mt-4 divide-y divide-sage-light/60">
            {members.map((member) => (
              <li key={member.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div className="min-w-0">
                  <p className="truncate font-medium text-charcoal">
                    {member.email ?? 'Family member'}
                    {session?.user.id === member.user_id && (
                      <span className="ml-2 rounded-full bg-sage-light/50 px-2 py-0.5 text-xs text-sage-dark">You</span>
                    )}
                  </p>
                  <p className="text-sm text-charcoal/60">
                    Joined {new Date(member.joined_at).toLocaleDateString()}
                  </p>
                </div>
                <span
                  className={
                    member.role === 'owner'
                      ? 'rounded-full bg-sage-light px-3 py-1 text-xs font-medium text-sage-dark'
                      : 'rounded-full bg-cream px-3 py-1 text-xs font-medium text-charcoal/70'
                  }
                >
                  {member.role === 'owner' ? '👑 Owner' : 'Member'}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Shared grocery list */}
      <GroceryList />

      {/* Price comparison */}
      <PriceComparison />
    </div>
  );
}
