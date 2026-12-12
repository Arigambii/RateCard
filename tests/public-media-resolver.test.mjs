import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const requireWeb = createRequire(
  new URL('../apps/web/package.json', import.meta.url)
);

const ts = requireWeb('typescript');

function compile(name) {
  const source = readFileSync(
    new URL(
      `../apps/web/src/lib/${name}.ts`,
      import.meta.url
    ),
    'utf8'
  );

  return ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
}

const lifecycleCode = compile('sessionLifecycle');
const resolverCode = compile('publicMediaResolver');

function fixture() {
  const account = {
    user: { id: 'account-a' },
    access_token: 'token-a',
  };

  let session = null;
  let authError = null;
  let signingHook = null;
  let resolverHook = null;
  let active = 0;
  let peak = 0;

  const signing = [];
  const resolutions = [];
  const denied = new Set();

  const supabase = {
    auth: {
      async getSession() {
        return {
          data: { session },
          error: authError,
        };
      },
    },
    storage: {
      from(bucket) {
        return {
          async createSignedUrl(path, expiry) {
            signing.push({ bucket, path, expiry });

            active++;
            peak = Math.max(peak, active);

            try {
              if (signingHook) await signingHook(path);

              if (denied.has(path)) {
                return {
                  data: null,
                  error: new Error('Denied'),
                };
              }

              return {
                data: {
                  signedUrl: `signed:${bucket}:${path}`,
                },
                error: null,
              };
            } finally {
              active--;
            }
          },
        };
      },
    },
  };

  const lifecycle = { exports: {} };

  vm.runInNewContext(lifecycleCode, {
    exports: lifecycle.exports,
    module: lifecycle,
  });

  const resolver = {
    async resolveMediaUrls(bucket, paths) {
      resolutions.push({ bucket, paths: [...paths] });

      if (resolverHook) await resolverHook();

      return new Map(
        paths.map(path => [
          path,
          denied.has(path) ? null : `cached:${path}`,
        ])
      );
    },
  };

  const mod = { exports: {} };

  vm.runInNewContext(resolverCode, {
    exports: mod.exports,
    module: mod,
    require(name) {
      if (name === './supabase') {
        return {
          supabase: {
            auth: supabase.auth,
            storage: {
              from() {
                throw new Error(
                  'Anonymous signing used authenticated client'
                );
              },
            },
          },
          anonymousSupabase: {
            storage: supabase.storage,
          },
        };
      }
      if (name === './mediaResolver') return resolver;
      if (name === './sessionLifecycle') {
        return lifecycle.exports;
      }

      throw new Error(`Unexpected import: ${name}`);
    },
  });

  return {
    ...mod.exports,
    account,
    signing,
    resolutions,
    denied,
    setSession(value) { session = value; },
    setAuthError(value) { authError = value; },
    setSigningHook(value) { signingHook = value; },
    setResolverHook(value) { resolverHook = value; },
    peak() { return peak; },
  };
}

const bucket = 'identity-media';
const path = 'identity-a/avatar/image.webp';

test('public media captures anonymous session', async () => {
  const f = fixture();
  assert.equal(await f.captureMediaSession(), null);
});

test('public media captures authenticated credentials', async () => {
  const f = fixture();
  f.setSession(f.account);

  const captured = await f.captureMediaSession();

  assert.equal(captured.user.id, 'account-a');
  assert.equal(captured.access_token, 'token-a');
  assert.notEqual(captured, f.account);
});

test('authenticated media delegates to central resolver', async () => {
  const f = fixture();
  f.setSession(f.account);

  const result = await f.resolvePublicMediaUrls(
    bucket, [path], f.account
  );

  assert.equal(result.get(path), `cached:${path}`);
  assert.equal(f.resolutions.length, 1);
  assert.equal(f.signing.length, 0);
});

test('anonymous media uses storage signing', async () => {
  const f = fixture();

  const result = await f.resolvePublicMediaUrls(
    bucket, [path], null
  );

  assert.equal(result.get(path), `signed:${bucket}:${path}`);
  assert.equal(f.signing.length, 1);
  assert.equal(f.signing[0].expiry, 300);
  assert.equal(f.resolutions.length, 0);
});

test('anonymous signing deduplicates paths', async () => {
  const f = fixture();

  const result = await f.resolvePublicMediaUrls(
    bucket, [path, path, path], null
  );

  assert.equal(result.size, 1);
  assert.equal(f.signing.length, 1);
});

test('anonymous URLs are not persistently cached', async () => {
  const f = fixture();

  await f.resolvePublicMediaUrls(bucket, [path], null);
  await f.resolvePublicMediaUrls(bucket, [path], null);

  assert.equal(f.signing.length, 2);
});

test('anonymous storage denial returns null', async () => {
  const f = fixture();
  f.denied.add(path);

  const result = await f.resolvePublicMediaUrls(
    bucket, [path], null
  );

  assert.equal(result.get(path), null);
});

test('authenticated denial does not trigger anonymous fallback', async () => {
  const f = fixture();
  f.setSession(f.account);
  f.denied.add(path);

  const result = await f.resolvePublicMediaUrls(
    bucket, [path], f.account
  );

  assert.equal(result.get(path), null);
  assert.equal(f.signing.length, 0);
});

test('authentication error prevents signing', async () => {
  const f = fixture();
  f.setAuthError(new Error('Authentication unavailable'));

  await assert.rejects(
    f.resolvePublicMediaUrls(bucket, [path], null),
    /Authentication unavailable/
  );

  assert.equal(f.signing.length, 0);
  assert.equal(f.resolutions.length, 0);
});

test('authenticated resolver failure never falls back', async () => {
  const f = fixture();
  f.setSession(f.account);

  f.setResolverHook(() => {
    throw new Error('Permission validation failed');
  });

  await assert.rejects(
    f.resolvePublicMediaUrls(bucket, [path], f.account),
    /Permission validation failed/
  );

  assert.equal(f.signing.length, 0);
});

test('sign-in before anonymous signing rejects request', async () => {
  const f = fixture();
  f.setSession(f.account);

  await assert.rejects(
    f.resolvePublicMediaUrls(bucket, [path], null),
    /Session changed/
  );

  assert.equal(f.signing.length, 0);
});

test('sign-in during anonymous signing rejects result', async () => {
  const f = fixture();

  f.setSigningHook(() => {
    f.setSession(f.account);
  });

  await assert.rejects(
    f.resolvePublicMediaUrls(bucket, [path], null),
    /Session changed/
  );
});

test('sign-out during authenticated resolution rejects result', async () => {
  const f = fixture();
  f.setSession(f.account);

  f.setResolverHook(() => {
    f.setSession(null);
  });

  await assert.rejects(
    f.resolvePublicMediaUrls(bucket, [path], f.account),
    /Session changed/
  );

  assert.equal(f.signing.length, 0);
});

test('account switch rejects authenticated result', async () => {
  const f = fixture();
  f.setSession(f.account);

  f.setResolverHook(() => {
    f.setSession({
      user: { id: 'account-b' },
      access_token: 'token-b',
    });
  });

  await assert.rejects(
    f.resolvePublicMediaUrls(bucket, [path], f.account),
    /Session changed/
  );
});

test('token renewal rejects outstanding resolution', async () => {
  const f = fixture();
  f.setSession(f.account);

  f.setResolverHook(() => {
    f.setSession({
      user: { id: 'account-a' },
      access_token: 'renewed-token',
    });
  });

  await assert.rejects(
    f.resolvePublicMediaUrls(bucket, [path], f.account),
    /Session changed/
  );
});

test('anonymous signing concurrency is bounded', async () => {
  const f = fixture();

  const paths = Array.from(
    { length: 25 },
    (_, i) => `identity-a/avatar/${i}.webp`
  );

  f.setSigningHook(
    () => new Promise(resolve => setImmediate(resolve))
  );

  const result = await f.resolvePublicMediaUrls(
    bucket, paths, null
  );

  assert.equal(result.size, 25);
  assert.equal(f.signing.length, 25);
  assert.equal(f.peak(), 10);
});

test('invalid paths prevent signing', async () => {
  const f = fixture();

  await assert.rejects(
    f.resolvePublicMediaUrls(bucket, ['   '], null),
    /Invalid media path/
  );

  assert.equal(f.signing.length, 0);
});

test('empty anonymous batch performs no signing', async () => {
  const f = fixture();

  const result = await f.resolvePublicMediaUrls(
    bucket, [], null
  );

  assert.equal(result.size, 0);
  assert.equal(f.signing.length, 0);
});

test('anonymous network failure propagates without retry', async () => {
  const f = fixture();

  f.setSigningHook(() => {
    throw new Error('Network unavailable');
  });

  await assert.rejects(
    f.resolvePublicMediaUrls(bucket, [path], null),
    /Network unavailable/
  );

  assert.equal(f.signing.length, 1);
});


test('anonymous signing never uses shared authenticated storage', async () => {
  const f = fixture();

  const result = await f.resolvePublicMediaUrls(
    bucket, [path], null
  );

  assert.equal(result.get(path), `signed:${bucket}:${path}`);
  assert.equal(f.signing.length, 1);
});

test('anonymous signing remains isolated during transient sign-in', async () => {
  const f = fixture();

  f.setSigningHook(() => {
    f.setSession(f.account);
    f.setSession(null);
  });

  const result = await f.resolvePublicMediaUrls(
    bucket, [path], null
  );

  assert.equal(result.get(path), `signed:${bucket}:${path}`);
  assert.equal(f.signing.length, 1);
  assert.equal(f.resolutions.length, 0);
});
