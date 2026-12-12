import { createClient } from '@supabase/supabase-js';
import { supabase } from './supabase';

export type SessionScope = Readonly<{
  userId: string;
  accessToken: string;
}>;

export async function captureSessionScope():
  Promise<SessionScope> {

  const { data, error } =
    await supabase.auth.getSession();

  if (error) throw error;

  const session = data.session;

  if (
    !session?.user.id ||
    !session.access_token
  ) {
    throw new Error('Authentication required.');
  }

  return Object.freeze({
    userId: session.user.id,
    accessToken: session.access_token,
  });
}

export async function assertSessionScope(
  expected: SessionScope
): Promise<void> {

  const { data, error } =
    await supabase.auth.getSession();

  if (error) throw error;

  const session = data.session;

  if (
    !session ||
    session.user.id !== expected.userId ||
    session.access_token !== expected.accessToken
  ) {
    throw new Error(
      'Session changed during operation. Please try again.'
    );
  }
}

export function createScopedSupabase(
  scope: SessionScope
) {
  const url =
    process.env.EXPO_PUBLIC_SUPABASE_URL;

  const key =
    process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (!url || !key) {
    throw new Error(
      'Missing Supabase configuration.'
    );
  }

  if (
    !scope.userId ||
    !scope.accessToken.trim()
  ) {
    throw new Error('Invalid session scope.');
  }

  const token = scope.accessToken;

  return createClient(url, key, {
    accessToken: async () => token,

    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}
