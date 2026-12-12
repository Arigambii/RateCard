import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

if (!supabaseUrl || !supabaseKey) {
  throw new Error('Missing Supabase environment configuration.');
}

export const supabase = createClient(supabaseUrl, supabaseKey);

// This client must never inherit a signed-in user's credentials.
export const anonymousSupabase = createClient(
  supabaseUrl,
  supabaseKey,
  {
    accessToken: async () => null,
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  },
);

export function createBoundSupabase(accessToken: string) {
  if (!accessToken.trim()) {
    throw new Error('Missing access token.');
  }

  const capturedToken = accessToken;

  return createClient(
    supabaseUrl!,
    supabaseKey!,
    {
      accessToken: async () => capturedToken,
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    },
  );
}
