import { supabase, createBoundSupabase } from './supabase';

export type MediaBucket =
  | 'identity-media'
  | 'portfolio-media'
  | 'studio-media'
  | 'campaign-media'
  | 'creator-campaign-media';

type CacheEntry = {
  url: string;
  expiresAt: number;
};

const SIGNED_URL_TTL = 300;
const EXPIRY_MARGIN_MS = 30000;
const MAX_CACHE_ENTRIES = 1000;
const BATCH_SIZE = 100;

const cache = new Map<string, CacheEntry>();

const pending = new Map<
  string,
  Promise<string | null>
>();

type PathState = {
  version: number;
  references: number;
};

const activePaths = new Map<string, PathState>();

let generation = 0;

export function clearMediaCache() {
  generation += 1;
  cache.clear();
  pending.clear();
  activePaths.clear();
}

let observedUserId: string | null = null;
let observedAccessToken: string | null = null;

function observeSession(
  userId: string | null,
  accessToken: string | null,
) {
  if (
    observedUserId === userId &&
    observedAccessToken === accessToken
  ) {
    return;
  }

  observedUserId = userId;
  observedAccessToken = accessToken;

  clearMediaCache();
}

supabase.auth.onAuthStateChange((event, session) => {
  if (event === 'SIGNED_OUT') {
    observedUserId = null;
    observedAccessToken = null;
    clearMediaCache();
    return;
  }

  observeSession(
    session?.user.id ?? null,
    session?.access_token ?? null,
  );
});

async function captureSession() {
  const { data, error } =
    await supabase.auth.getSession();

  if (error || !data.session) {
    observeSession(null, null);
    clearMediaCache();
    throw new Error('Media session unavailable.');
  }

  observeSession(
    data.session.user.id,
    data.session.access_token,
  );

  return {
    userId: data.session.user.id,
    accessToken: data.session.access_token,
    generation,
  };
}

type SessionScope = Awaited<
  ReturnType<typeof captureSession>
>;

async function assertSession(scope: SessionScope) {
  const current = await captureSession();

  if (
    current.userId !== scope.userId ||
    current.accessToken !== scope.accessToken ||
    current.generation !== scope.generation
  ) {
    throw new Error(
      'Session changed during media resolution.'
    );
  }
}

function cacheKey(
  scope: SessionScope,
  bucket: MediaBucket,
  path: string,
) {
  return JSON.stringify([
    scope.generation,
    scope.userId,
    bucket,
    path,
  ]);
}

function pruneCache() {
  const now = Date.now();

  for (const [key, entry] of cache) {
    if (
      entry.expiresAt <= now + EXPIRY_MARGIN_MS
    ) {
      cache.delete(key);
    }
  }

  while (cache.size > MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;

    if (oldest === undefined) break;

    cache.delete(oldest);
  }
}

async function resolveAuthorisedPath(
  client: ReturnType<typeof createBoundSupabase>,
  scope: SessionScope,
  bucket: MediaBucket,
  path: string,
  state: PathState,
  version: number,
): Promise<string | null> {
  await assertSession(scope);

  if (state.version !== version) return null;

  const key = cacheKey(scope, bucket, path);
  const existing = cache.get(key);

  if (
    existing &&
    existing.expiresAt >
      Date.now() + EXPIRY_MARGIN_MS
  ) {
    return existing.url;
  }

  cache.delete(key);

  const inFlight = pending.get(key);

  if (inFlight) {
    const url = await inFlight;
    await assertSession(scope);

    return state.version === version ? url : null;
  }

  const request = (async () => {
    const startedAt = Date.now();

    const { data, error } =
      await client.storage
        .from(bucket)
        .createSignedUrl(
          path,
          SIGNED_URL_TTL,
        );

    await assertSession(scope);

    if (
      state.version !== version ||
      error ||
      !data?.signedUrl ||
      startedAt + SIGNED_URL_TTL * 1000 <=
        Date.now() + EXPIRY_MARGIN_MS
    ) {
      return null;
    }

    cache.set(key, {
      url: data.signedUrl,
      expiresAt:
        startedAt + SIGNED_URL_TTL * 1000,
    });

    pruneCache();

    return data.signedUrl;
  })();

  pending.set(key, request);

  try {
    return await request;
  } finally {
    if (pending.get(key) === request) {
      pending.delete(key);
    }
  }
}

export async function resolveMediaUrls(
  bucket: MediaBucket,
  paths: string[],
): Promise<Map<string, string | null>> {
  const uniquePaths = [...new Set(paths)];

  const result = new Map<
    string,
    string | null
  >();

  if (!uniquePaths.length) return result;

  if (
    uniquePaths.some(
      (path) =>
        typeof path !== 'string' ||
        !path.trim(),
    )
  ) {
    throw new Error('Invalid media path.');
  }

  const scope = await captureSession();

  const client = createBoundSupabase(
    scope.accessToken,
  );

  await assertSession(scope);

  const tracked = new Map<
    string,
    {
      key: string;
      state: PathState;
      version: number;
    }
  >();

  for (const path of uniquePaths) {
    const key = cacheKey(scope, bucket, path);

    let state = activePaths.get(key);

    if (!state) {
      state = { version: 0, references: 0 };
      activePaths.set(key, state);
    }

    state.references++;

    tracked.set(path, {
      key,
      state,
      version: state.version,
    });
  }

  try {
    for (
      let offset = 0;
      offset < uniquePaths.length;
      offset += BATCH_SIZE
    ) {
      await assertSession(scope);

      const batch = uniquePaths.slice(
        offset,
        offset + BATCH_SIZE,
      );

      const { data, error } =
        await client.rpc(
          'revalidate_media_access',
          {
            p_bucket: bucket,
            p_paths: batch,
          },
        );

      await assertSession(scope);

      if (error) throw error;

      if (
        !Array.isArray(data) ||
        data.some(
          (path) =>
            typeof path !== 'string' ||
            !batch.includes(path),
        )
      ) {
        throw new Error(
          'Invalid media authorisation response.'
        );
      }

      const authorised = new Set<string>(data);

      for (const path of batch) {
        const entry = tracked.get(path)!;

        if (!authorised.has(path)) {
          entry.state.version++;
          cache.delete(entry.key);
          pending.delete(entry.key);
          result.set(path, null);
        } else if (
          entry.state.version !== entry.version
        ) {
          authorised.delete(path);
          result.set(path, null);
        }
      }

      const resolved = await Promise.all(
        batch
          .filter((path) => authorised.has(path))
          .map(async (path) => ({
            path,
            url: await resolveAuthorisedPath(
              client,
              scope,
              bucket,
              path,
              tracked.get(path)!.state,
              tracked.get(path)!.version,
            ),
          })),
      );

      await assertSession(scope);

      for (const item of resolved) {
        result.set(item.path, item.url);
      }
    }

    await assertSession(scope);

    for (const [path, entry] of tracked) {
      if (entry.state.version !== entry.version) {
        result.set(path, null);
      }
    }

    return result;

  } catch (error) {
    if (generation === scope.generation) {
      clearMediaCache();
    }

    throw error;
  } finally {
    for (const entry of tracked.values()) {
      entry.state.references--;

      if (
        entry.state.references === 0 &&
        activePaths.get(entry.key) === entry.state
      ) {
        activePaths.delete(entry.key);
      }
    }
  }
}

export async function resolveMediaUrl(
  bucket: MediaBucket,
  path: string,
): Promise<string | null> {
  const result = await resolveMediaUrls(
    bucket,
    [path],
  );

  return result.get(path) ?? null;
}
