import type { FormEvent, ReactNode } from 'react';

type AuthFormProps = {
  title: string;
  subtitle?: string;
  submitLabel: string;
  onSubmit: (e: FormEvent<HTMLFormElement>) => void;
  submitDisabled?: boolean;
  error?: string | null;
  notice?: string | null;
  children: ReactNode;
};

export default function AuthForm({
  title,
  subtitle,
  submitLabel,
  onSubmit,
  submitDisabled = false,
  error,
  notice,
  children,
}: AuthFormProps) {
  return (
    <div className="mx-auto max-w-md">
      <div className="card">
        <h1 className="text-2xl font-bold text-charcoal">{title}</h1>
        {subtitle && <p className="mt-2 text-sm text-charcoal/70">{subtitle}</p>}

        <form onSubmit={onSubmit} className="mt-6 space-y-4" noValidate>
          {children}

          {error && (
            <div role="alert" className="alert">
              {error}
            </div>
          )}
          {notice && <div className="notice">{notice}</div>}

          <button type="submit" disabled={submitDisabled} className="btn-primary w-full">
            {submitDisabled ? 'Please wait…' : submitLabel}
          </button>
        </form>
      </div>
    </div>
  );
}
