import { useState, type FormEvent } from 'react';
import { supabase } from '../lib/supabase';
import AuthForm from '../components/AuthForm';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function RegisterPage({ onSwitchToLogin }: { onSwitchToLogin: () => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!EMAIL_REGEX.test(email.trim())) {
      setError('Please enter a valid email address.');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    const { data, error: signUpError } = await supabase.auth.signUp({
      email: email.trim(),
      password,
    });
    setSubmitting(false);

    if (signUpError) {
      setError(translateAuthError(signUpError.message));
      return;
    }

    // If email confirmation is enabled, there is no session yet — tell the
    // user to check their inbox instead of navigating to onboarding.
    if (data.session) {
      setNotice('Account created! Setting things up…');
    } else {
      setNotice(
        'Account created! Please check your email inbox (and spam folder) for a confirmation link, then log in.',
      );
    }
  }

  return (
    <AuthForm
      title="Create your account"
      subtitle="One account per family member. You'll create or join your family next."
      submitLabel="Register"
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
          autoComplete="new-password"
          minLength={8}
          className="input"
          placeholder="At least 8 characters"
        />
      </label>

      <label className="block">
        <span className="mb-1 block text-sm font-medium text-charcoal">Confirm password</span>
        <input
          type="password"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          required
          autoComplete="new-password"
          className="input"
          placeholder="Re-enter your password"
        />
      </label>

      <p className="text-center text-sm text-charcoal/70">
        Already have an account?{' '}
        <button type="button" onClick={onSwitchToLogin} className="font-medium text-sage-dark underline">
          Log in
        </button>
      </p>
    </AuthForm>
  );
}

// Shared helper: turn Supabase auth error messages into friendly text.
export function translateAuthError(message: string): string {
  if (message.toLowerCase().includes('invalid login credentials')) {
    return 'Incorrect email or password. Please try again.';
  }
  if (message.toLowerCase().includes('already registered')) {
    return 'An account with this email already exists. Try logging in instead.';
  }
  if (message.toLowerCase().includes('password should be')) {
    return 'Password must be at least 8 characters long.';
  }
  if (message.toLowerCase().includes('rate limit')) {
    return 'Too many attempts. Please wait a moment and try again.';
  }
  return message;
}
