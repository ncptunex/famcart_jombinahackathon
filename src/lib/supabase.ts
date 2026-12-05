import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabasePublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

if (!supabaseUrl || !supabasePublishableKey) {
  throw new Error(
    'Missing VITE_SUPABASE_URL or VITE_SUPABASE_PUBLISHABLE_KEY. ' +
      'Copy .env.example to .env.local and fill in your project values.',
  );
}

// Single reusable client for the whole app. Uses only the publishable
// (anon) key — the secret/service-role key must never reach frontend code.
export const supabase = createClient(supabaseUrl, supabasePublishableKey, {
  auth: {
    persistSession: true, // stays logged in across reloads (default, kept explicit)
    autoRefreshToken: true,
    detectSessionInUrl: false, // we handle email-confirmation links ourselves
  },
});
