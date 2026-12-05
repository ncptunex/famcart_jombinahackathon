import { useState } from 'react';
import { AppProvider, useApp } from './context/AppContext';
import Layout from './components/Layout';
import LoginPage from './pages/LoginPage';
import RegisterPage from './pages/RegisterPage';
import OnboardingPage from './pages/OnboardingPage';
import FamilyDashboardPage from './pages/FamilyDashboardPage';

function Routes() {
  const { status, loadError, refreshFamily } = useApp();
  const [authScreen, setAuthScreen] = useState<'login' | 'register'>('login');
  const [retrying, setRetrying] = useState(false);

  // While the session and family data are being restored, show a neutral
  // loading screen — this prevents protected pages from flashing the wrong UI.
  if (status === 'loading') {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <div className="flex items-center gap-3 text-charcoal/70">
          <span className="h-5 w-5 animate-spin rounded-full border-2 border-sage border-t-transparent" aria-hidden />
          <span>Loading FamCart…</span>
        </div>
      </div>
    );
  }

  // Family data failed to load (e.g. a database permission problem). Show a
  // clear error with a retry instead of pretending the user has no family.
  if (status === 'error') {
    return (
      <div className="mx-auto max-w-md">
        <div className="rounded-3xl bg-white p-8 text-center shadow-sm">
          <h1 className="text-xl font-bold text-charcoal">Something went wrong</h1>
          <p className="mt-2 text-sm text-charcoal/70">
            We couldn&apos;t load your family information. {loadError}
          </p>
          <button
            type="button"
            disabled={retrying}
            onClick={async () => {
              setRetrying(true);
              await refreshFamily();
              setRetrying(false);
            }}
            className="mt-6 rounded-full bg-sage px-6 py-2.5 font-medium text-white transition hover:bg-sage-dark disabled:cursor-not-allowed disabled:opacity-60"
          >
            {retrying ? 'Retrying…' : 'Try again'}
          </button>
        </div>
      </div>
    );
  }

  if (status === 'unauthenticated') {
    return authScreen === 'login' ? (
      <LoginPage onSwitchToRegister={() => setAuthScreen('register')} />
    ) : (
      <RegisterPage onSwitchToLogin={() => setAuthScreen('login')} />
    );
  }

  if (status === 'onboarding') {
    return <OnboardingPage />;
  }

  return <FamilyDashboardPage />;
}

export default function App() {
  return (
    <AppProvider>
      <Layout>
        <Routes />
      </Layout>
    </AppProvider>
  );
}
