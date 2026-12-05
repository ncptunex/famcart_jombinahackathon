import { useState, type FormEvent } from 'react';
import { supabase } from '../lib/supabase';
import AuthForm from '../components/AuthForm';
import { translateAuthError } from './RegisterPage';

export default function LoginPage({ onSwitchToRegister }: { onSwitchToRegister: () => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!email.trim() || !password) {
      setError('Please enter your email and password.');
      return;
    }

    setSubmitting(true);
    const { data, error: signInError } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    setSubmitting(false);

    if (signInError) {
      setError(translateAuthError(signInError.message));
      return;
    }

    if (!data.session) {
      // Should not normally happen with password login, but just in case.
      setNotice('Email confirmation required. Please check your inbox, then log in again.');
    }
    // On success the auth state listener in AppContext updates the app automatically.
  }

  return (
    <AuthForm
      title="Welcome back"
      subtitle="Log in to your FamCart account."
      submitLabel="Log in"
      onSubmit={handleSubmit}
      submitDisabled={submitting}
      error={error}
      notice={notice}
    >
      <label className="block">
        <span className="mb-1 block text-sm font-medium text-charcoal">Email</span>
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
          autoComplete="email"
          className="input"
          placeholder="you@example.com"
        />
      </label>

      <label className="block">
        <span className="mb-1 block text-sm font-medium text-charcoal">Password</span>
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          autoComplete="current-password"
          className="input"
          placeholder="Your password"
        />
      </label>

      <p className="text-center text-sm text-charcoal/70">
        New to FamCart?{' '}
        <button type="button" onClick={onSwitchToRegister} className="font-medium text-sage-dark underline">
          Create an account
        </button>
      </p>
    </AuthForm>
  );
}
