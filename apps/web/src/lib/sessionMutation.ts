import { supabase } from './supabase';

import {
  sameSession,
  type SessionIdentity,
} from './sessionLifecycle';

export type MutationSession =
  NonNullable<SessionIdentity>;

export async function assertMutationSession(
  expected: MutationSession,
): Promise<void> {
  const { data, error } =
    await supabase.auth.getSession();

  if (error) throw error;

  if (
    !expected.user.id ||
    !expected.access_token ||
    !sameSession(expected, data.session)
  ) {
    throw new Error(
      'Session changed during operation.'
    );
  }
}

export async function sessionMutation<T>(
  expected: MutationSession,
  name: string,
  args: Record<string, unknown>,
): Promise<T> {
  const session: MutationSession = {
    user: {
      id: expected.user.id,
    },
    access_token: expected.access_token,
  };

  await assertMutationSession(session);

  const url =
    process.env.NEXT_PUBLIC_SUPABASE_URL;

  const key =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (!url || !key) {
    throw new Error(
      'Missing Supabase environment configuration.'
    );
  }

  if (!/^[a-z][a-z0-9_]*$/.test(name)) {
    throw new Error('Invalid mutation name.');
  }

  const endpoint =
    `${url.replace(/\/+$/, '')}/rest/v1/rpc/${name}`;

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      apikey: key,
      Authorization:
        `Bearer ${session.access_token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(args),
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
  });

  const result: unknown =
    await response.json();

  await assertMutationSession(session);

  if (!response.ok) {
    const message =
      result &&
      typeof result === 'object' &&
      'message' in result &&
      typeof result.message === 'string'
        ? result.message
        : 'Unable to complete operation.';

    throw new Error(message);
  }

  return result as T;
}
