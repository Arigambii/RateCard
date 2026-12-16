import { supabase, anonymousSupabase } from './supabase';
import { resolveMediaUrls } from './mediaResolver';
import { sameSession, type SessionIdentity } from './sessionLifecycle';

type MediaBucket =
  | 'identity-media'
  | 'portfolio-media'
  | 'studio-media'
  | 'creator-campaign-media';

export async function captureMediaSession():
  Promise<SessionIdentity> {
  const { data, error } = await supabase.auth.getSession();

  if (error) throw error;

  const session = data.session;

  return session
    ? {
        user: { id: session.user.id },
        access_token: session.access_token,
      }
    : null;
}

export async function assertMediaSession(
  expected: SessionIdentity,
): Promise<void> {
  const current = await captureMediaSession();

  if (!sameSession(expected, current)) {
    throw new Error('Session changed during media loading.');
  }
}

export async function resolvePublicMediaUrls(
  bucket: MediaBucket,
  paths: string[],
  expectedSession: SessionIdentity,
): Promise<Map<string, string | null>> {
  const expected = expectedSession
    ? {
        user: { id: expectedSession.user.id },
        access_token: expectedSession.access_token,
      }
    : null;

  const unique = [...new Set(paths)];

  if (
    unique.some(
      path => typeof path !== 'string' || !path.trim()
    )
  ) {
    throw new Error('Invalid media path.');
  }

  await assertMediaSession(expected);

  if (expected) {
    const urls = await resolveMediaUrls(bucket, unique);

    await assertMediaSession(expected);

    return urls;
  }

  const urls = new Map<string, string | null>();

  const batchSize = 10;

  for (let i = 0; i < unique.length; i += batchSize) {
    await assertMediaSession(expected);

    const batch = unique.slice(i, i + batchSize);

    await Promise.all(
      batch.map(async path => {
        await assertMediaSession(expected);

        const { data, error } = await anonymousSupabase.storage
          .from(bucket)
          .createSignedUrl(path, 300);

        await assertMediaSession(expected);

        urls.set(
          path,
          error ? null : data?.signedUrl ?? null,
        );
      })
    );
  }

  await assertMediaSession(expected);

  return urls;
}