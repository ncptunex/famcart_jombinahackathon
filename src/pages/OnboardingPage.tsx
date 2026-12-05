import { useState, type FormEvent } from 'react';
import { supabase } from '../lib/supabase';
import { useApp } from '../context/AppContext';

type Mode = 'choose' | 'create' | 'join';

export default function OnboardingPage() {
  const { refreshFamily, session } = useApp();
  const [mode, setMode] = useState<Mode>('choose');
  const [familyName, setFamilyName] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleCreate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const name = familyName.trim();
    if (!name) {
      setError('Please enter a family name.');
      return;
    }
    if (name.length > 100) {
      setError('Family name must be 100 characters or fewer.');
      return;
    }

    setSubmitting(true);
    const { error: rpcError } = await supabase.rpc('create_family', { family_name: name });
    setSubmitting(false);

    if (rpcError) {
      setError(translateFamilyError(rpcError.message));
      return;
    }
    await refreshFamily(); // app routes to the dashboard automatically
  }

  async function handleJoin(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const code = inviteCode.trim();
    if (!code) {
      setError('Please enter an invite code.');
      return;
    }

    setSubmitting(true);
    const { error: rpcError } = await supabase.rpc('join_family', { invite_code_input: code });
    setSubmitting(false);

    if (rpcError) {
      setError(translateFamilyError(rpcError.message));
      return;
    }
    await refreshFamily();
  }

  return (
    <div className="mx-auto max-w-md">
      <div className="card">
        <h1 className="text-2xl font-bold text-charcoal">
          {mode === 'choose' ? 'Set up your family' : mode === 'create' ? 'Create a family' : 'Join a family'}
        </h1>
        <p className="mt-2 text-sm text-charcoal/70">
          {mode === 'choose'
            ? 'Create a new family group, or join one with an invite code from a family member.'
            : mode === 'create'
              ? 'You will be the family owner and get an invite code to share.'
              : 'Enter the invite code shared by your family member.'}
        </p>

        {mode === 'choose' && (
          <div className="mt-6 space-y-3">
            <button
              type="button"
              onClick={() => setMode('create')}
              className="w-full rounded-2xl border border-sage-light bg-cream/60 px-6 py-4 text-left transition hover:border-sage hover:bg-sage-light/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sage-dark focus-visible:ring-offset-2"
            >
              <span className="block font-semibold text-charcoal">👨‍👩‍👧‍👦 Create a new family</span>
              <span className="mt-1 block text-sm text-charcoal/70">
                Start fresh — you&apos;ll get an invite code to share.
              </span>
            </button>
            <button
              type="button"
              onClick={() => setMode('join')}
              className="w-full rounded-2xl border border-sage-light bg-cream/60 px-6 py-4 text-left transition hover:border-sage hover:bg-sage-light/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sage-dark focus-visible:ring-offset-2"
            >
              <span className="block font-semibold text-charcoal">✉️ Join with an invite code</span>
              <span className="mt-1 block text-sm text-charcoal/70">
                Someone already created your family? Enter their code.
              </span>
            </button>
          </div>
        )}

        {mode === 'create' && (
          <form onSubmit={handleCreate} className="mt-6 space-y-4" noValidate>
            <label className="block">
              <span className="mb-1 block text-sm font-medium text-charcoal">Family name</span>
              <input
                type="text"
                value={familyName}
                onChange={(e) => setFamilyName(e.target.value)}
                required
                maxLength={100}
                className="input"
                placeholder="e.g. The Chan Family"
              />
            </label>

            {error && (
              <div role="alert" className="alert">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="btn-primary w-full"
            >
              {submitting ? 'Creating…' : 'Create family'}
            </button>
            <button
              type="button"
              onClick={() => setMode('choose')}
              className="w-full text-sm text-charcoal/60 underline"
            >
              Back
            </button>
          </form>
        )}

        {mode === 'join' && (
          <form onSubmit={handleJoin} className="mt-6 space-y-4" noValidate>
            <label className="block">
              <span className="mb-1 block text-sm font-medium text-charcoal">Invite code</span>
              <input
                type="text"
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                required
                maxLength={8}
                className="input text-center font-mono text-lg tracking-widest uppercase"
                placeholder="AB23CD45"
              />
            </label>

            {error && (
              <div role="alert" className="alert">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="btn-primary w-full"
            >
              {submitting ? 'Joining…' : 'Join family'}
            </button>
            <button type="button" onClick={() => setMode('choose')} className="w-full text-sm text-charcoal/60 underline">
              Back
            </button>
          </form>
        )}
      </div>
      <p className="mt-4 text-center text-xs text-charcoal/50">
        Signed in as {session?.user.email ?? 'unknown'}.
      </p>
    </div>
  );
}

function translateFamilyError(message: string): string {
  if (message.includes('already belong')) {
    return 'You already belong to a family. Refresh the page to see your family dashboard.';
  }
  if (message.includes('Invalid invite code')) {
    return 'That invite code was not found. Please double-check it with your family member.';
  }
  return message;
}
