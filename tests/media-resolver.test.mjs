import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';

const require = createRequire(
  new URL('../apps/web/package.json', import.meta.url)
);

const ts = require('typescript');

const source = readFileSync(
  new URL(
    '../apps/web/src/lib/mediaResolver.ts',
    import.meta.url
  ),
  'utf8'
);

const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;

function fixture() {
  let session = {
    user: { id: 'account-a' },
    access_token: 'token-a',
  };

  let now = 1000000;
  let signingCount = 0;
  let validationCount = 0;
  let callback;
  let rpcError = null;
  let signingHook = null;
  let authorisationHook = null;

  const allowed = new Set(['avatar.jpg']);
  const requestTokens = [];

  const supabase = {
    auth: {
      async getSession() {
        return {
          data: { session },
          error: null,
        };
      },

      onAuthStateChange(handler) {
        callback = handler;
        handler('INITIAL_SESSION', session);
        return {
          data: {
            subscription: {
              unsubscribe() {},
            },
          },
        };
      },
    },

    async rpc(name, args) {
      assert.equal(name, 'revalidate_media_access');
      validationCount++;

      const response = {
        data: args.p_paths.filter(
          path => allowed.has(path)
        ),
        error: rpcError,
      };

      if (authorisationHook) {
        await authorisationHook(args);
      }

      return response;
    },

    storage: {
      from(bucket) {
        return {
          async createSignedUrl(path, ttl) {
            assert.equal(ttl, 300);

            const count = ++signingCount;

            if (signingHook) {
              await signingHook();
            }

            return {
              data: {
                signedUrl:
                  `https://example.invalid/${bucket}/${path}?v=${count}`,
              },
              error: null,
            };
          },
        };
      },
    },
  };

  const exports = {};

  runInNewContext(compiled, {
    exports,
    require(name) {
      assert.equal(name, './supabase');
      return {
        supabase: {
          auth: supabase.auth,
          rpc() {
            throw new Error('Shared-client RPC is prohibited');
          },
          storage: {
            from() {
              throw new Error('Shared-client signing is prohibited');
            },
          },
        },

        createBoundSupabase(token) {
          assert.equal(typeof token, 'string');
          assert.ok(token.length > 0);

          const capturedToken = token;

          return {
            async rpc(name, args) {
              requestTokens.push({
                operation: 'rpc',
                token: capturedToken,
              });

              return supabase.rpc(name, args);
            },

            storage: {
              from(bucket) {
                return {
                  async createSignedUrl(path, ttl) {
                    requestTokens.push({
                      operation: 'sign',
                      token: capturedToken,
                    });

                    return supabase.storage
                      .from(bucket)
                      .createSignedUrl(path, ttl);
                  },
                };
              },
            },
          };
        },
      };
    },
    Date: { now: () => now },
  });

  return {
    resolve(path = 'avatar.jpg', bucket = 'identity-media') {
      return exports.resolveMediaUrl(bucket, path);
    },

    resolveBatch(paths) {
      return exports.resolveMediaUrls(
        'identity-media',
        paths
      );
    },

    allowed,
    requestTokens,

    signingCount: () => signingCount,
    validationCount: () => validationCount,

    advance(ms) {
      now += ms;
    },

    emit(event, nextSession = session) {
      session = nextSession;
      callback(event, session);
    },

    failAuthorisation() {
      rpcError = new Error('Authorisation unavailable');
    },

    setSigningHook(hook) {
      signingHook = hook;
    },

    setAuthorisationHook(hook) {
      authorisationHook = hook;
    },
  };
}

test('media resolver reuses an authorised URL', async () => {
  const f = fixture();

  const first = await f.resolve();
  const second = await f.resolve();

  assert.equal(first, second);
  assert.equal(f.signingCount(), 1);
  assert.equal(f.validationCount(), 2);
});

test('identical SIGNED_IN preserves cached URLs', async () => {
  const f = fixture();

  const first = await f.resolve();

  f.emit('SIGNED_IN');

  assert.equal(await f.resolve(), first);
  assert.equal(f.signingCount(), 1);
});

test('concurrent requests deduplicate signing', async () => {
  const f = fixture();

  const urls = await Promise.all(
    Array.from({ length: 10 }, () => f.resolve())
  );

  assert.equal(new Set(urls).size, 1);
  assert.equal(f.signingCount(), 1);
});

test('revoked permission rejects cached access', async () => {
  const f = fixture();

  await f.resolve();

  f.allowed.delete('avatar.jpg');

  assert.equal(await f.resolve(), null);

  assert.equal(f.signingCount(), 1);
});

test('restored permission requires a fresh URL', async () => {
  const f = fixture();

  const first = await f.resolve();

  f.allowed.delete('avatar.jpg');
  assert.equal(await f.resolve(), null);

  f.allowed.add('avatar.jpg');

  const second = await f.resolve();

  assert.notEqual(first, second);
  assert.equal(f.signingCount(), 2);
});

test('URL renews at the expiry safety margin', async () => {
  const f = fixture();

  const first = await f.resolve();

  f.advance(269999);
  assert.equal(await f.resolve(), first);

  f.advance(1);
  assert.notEqual(await f.resolve(), first);

  assert.equal(f.signingCount(), 2);
});

test('token renewal invalidates cached URLs', async () => {
  const f = fixture();

  const first = await f.resolve();

  f.emit('TOKEN_REFRESHED', {
    user: { id: 'account-a' },
    access_token: 'token-b',
  });

  assert.notEqual(await f.resolve(), first);
  assert.equal(f.signingCount(), 2);
});

test('account switch prevents cross-account URL reuse', async () => {
  const f = fixture();

  const first = await f.resolve();

  f.emit('SIGNED_IN', {
    user: { id: 'account-b' },
    access_token: 'token-b',
  });

  assert.notEqual(await f.resolve(), first);
  assert.equal(f.signingCount(), 2);
});

test('sign-out prevents cached media access', async () => {
  const f = fixture();

  await f.resolve();

  f.emit('SIGNED_OUT', null);

  await assert.rejects(
    f.resolve(),
    /session unavailable/i
  );
});

test('authorisation failure never falls back to cached URL', async () => {
  const f = fixture();

  await f.resolve();

  f.failAuthorisation();

  await assert.rejects(
    f.resolve(),
    /Authorisation unavailable/
  );

  assert.equal(f.signingCount(), 1);
});

test('sign-out rejects an outstanding signing request', async () => {
  const f = fixture();

  let release;
  let started;

  const gate = new Promise(resolve => {
    release = resolve;
  });

  const entered = new Promise(resolve => {
    started = resolve;
  });

  f.setSigningHook(async () => {
    started();
    await gate;
  });

  const request = f.resolve();
  const rejected = assert.rejects(request);

  await entered;

  f.emit('SIGNED_OUT', null);
  release();

  await rejected;
});

test('permission denial invalidates concurrent signing', async () => {
  const f = fixture();

  let release;
  let started;

  const gate = new Promise(resolve => {
    release = resolve;
  });

  const entered = new Promise(resolve => {
    started = resolve;
  });

  f.setSigningHook(async () => {
    started();
    await gate;
  });

  const request = f.resolve();

  await entered;

  f.allowed.delete('avatar.jpg');

  assert.equal(await f.resolve(), null);

  release();

  assert.equal(await request, null);
});

test('cache entries are isolated by storage bucket', async () => {
  const f = fixture();

  const identity = await f.resolve(
    'avatar.jpg',
    'identity-media'
  );

  const studio = await f.resolve(
    'avatar.jpg',
    'studio-media'
  );

  assert.notEqual(identity, studio);
  assert.equal(f.signingCount(), 2);
});

test('duplicate paths are resolved only once', async () => {
  const f = fixture();

  const result = await f.resolveBatch([
    'avatar.jpg',
    'avatar.jpg',
  ]);

  assert.equal(result.size, 1);
  assert.equal(f.signingCount(), 1);
  assert.equal(f.validationCount(), 1);
});


test('cache capacity evicts older entries', async () => {
  const f = fixture();

  const first = await f.resolve();

  for (let i = 0; i < 1000; i++) {
    const path = `media-${i}.jpg`;
    f.allowed.add(path);
    await f.resolve(path);
  }

  assert.equal(f.signingCount(), 1001);

  const replacement = await f.resolve();

  assert.notEqual(first, replacement);
  assert.equal(f.signingCount(), 1002);
});

test('large media batches are split into bounded requests', async () => {
  const f = fixture();

  const paths = Array.from(
    { length: 205 },
    (_, i) => `media-${i}.jpg`
  );

  for (const path of paths) {
    f.allowed.add(path);
  }

  const result = await f.resolveBatch(paths);

  assert.equal(result.size, 205);
  assert.equal(f.validationCount(), 3);
  assert.equal(f.signingCount(), 205);
});

test('empty media batch performs no network requests', async () => {
  const f = fixture();

  const result = await f.resolveBatch([]);

  assert.equal(result.size, 0);
  assert.equal(f.validationCount(), 0);
  assert.equal(f.signingCount(), 0);
});

test('invalid media path is rejected before network access', async () => {
  const f = fixture();

  await assert.rejects(
    f.resolve('   '),
    /Invalid media path/
  );

  assert.equal(f.validationCount(), 0);
  assert.equal(f.signingCount(), 0);
});


test('partial denial preserves authorised media', async () => {
  const f = fixture();

  const first = await f.resolve();

  const result = await f.resolveBatch([
    'avatar.jpg',
    'denied.jpg',
  ]);

  assert.equal(result.size, 2);
  assert.equal(result.get('avatar.jpg'), first);
  assert.equal(result.get('denied.jpg'), null);
  assert.equal(f.signingCount(), 1);
});

test('all denied media return null without signing', async () => {
  const f = fixture();

  const result = await f.resolveBatch([
    'denied-a.jpg',
    'denied-b.jpg',
  ]);

  assert.equal(result.size, 2);
  assert.equal(result.get('denied-a.jpg'), null);
  assert.equal(result.get('denied-b.jpg'), null);
  assert.equal(f.signingCount(), 0);
});

test('revoking one object preserves unrelated cached URLs', async () => {
  const f = fixture();

  f.allowed.add('cover.jpg');

  await f.resolve();

  const cover = await f.resolve('cover.jpg');

  f.allowed.delete('avatar.jpg');

  assert.equal(await f.resolve(), null);
  assert.equal(await f.resolve('cover.jpg'), cover);
  assert.equal(f.signingCount(), 2);
});

test('unrelated denial does not cancel authorised signing', async () => {
  const f = fixture();

  let release;
  let started;

  const gate = new Promise(resolve => {
    release = resolve;
  });

  const entered = new Promise(resolve => {
    started = resolve;
  });

  f.setSigningHook(async () => {
    started();
    await gate;
  });

  const request = f.resolve();

  await entered;

  assert.equal(await f.resolve('denied.jpg'), null);

  release();

  assert.ok(await request);
  assert.equal(f.signingCount(), 1);
});

test('signing response too close to expiry is discarded', async () => {
  const f = fixture();

  f.setSigningHook(async () => {
    f.advance(270000);
  });

  assert.equal(await f.resolve(), null);
});


test('stale authorisation cannot restore revoked access', async () => {
  const f = fixture();

  await f.resolve();

  let release;
  let started;

  const gate = new Promise(resolve => {
    release = resolve;
  });

  const entered = new Promise(resolve => {
    started = resolve;
  });

  f.setAuthorisationHook(async () => {
    started();
    await gate;
  });

  const staleRequest = f.resolve();

  await entered;

  f.setAuthorisationHook(null);
  f.allowed.delete('avatar.jpg');

  try {
    assert.equal(await f.resolve(), null);
  } finally {
    release();
  }

  assert.equal(await staleRequest, null);
  assert.equal(f.signingCount(), 1);
});

test('account switch rejects stale authorisation response', async () => {
  const f = fixture();

  let release;
  let started;

  const gate = new Promise(resolve => {
    release = resolve;
  });

  const entered = new Promise(resolve => {
    started = resolve;
  });

  f.setAuthorisationHook(async () => {
    started();
    await gate;
  });

  const staleRequest = f.resolve();
  const rejected = assert.rejects(staleRequest);

  await entered;

  f.setAuthorisationHook(null);

  f.emit('SIGNED_IN', {
    user: { id: 'account-b' },
    access_token: 'token-b',
  });

  let currentUrl;

  try {
    currentUrl = await f.resolve();
    assert.ok(currentUrl);
  } finally {
    release();
  }

  await rejected;

  assert.equal(await f.resolve(), currentUrl);
  assert.equal(f.signingCount(), 1);
});

test('token renewal rejects outstanding authorisation', async () => {
  const f = fixture();

  let release;
  let started;

  const gate = new Promise(resolve => {
    release = resolve;
  });

  const entered = new Promise(resolve => {
    started = resolve;
  });

  f.setAuthorisationHook(async () => {
    started();
    await gate;
  });

  const staleRequest = f.resolve();
  const rejected = assert.rejects(staleRequest);

  await entered;

  f.setAuthorisationHook(null);

  f.emit('TOKEN_REFRESHED', {
    user: { id: 'account-a' },
    access_token: 'token-new',
  });

  release();

  await rejected;

  assert.equal(f.signingCount(), 0);
  assert.ok(await f.resolve());
});

test('stale denial cannot expose previously revoked media', async () => {
  const f = fixture();

  f.allowed.delete('avatar.jpg');

  let release;
  let started;

  const gate = new Promise(resolve => {
    release = resolve;
  });

  const entered = new Promise(resolve => {
    started = resolve;
  });

  f.setAuthorisationHook(async () => {
    started();
    await gate;
  });

  const delayedDenial = f.resolve();

  await entered;

  f.setAuthorisationHook(null);
  f.allowed.add('avatar.jpg');

  let restoredUrl;

  try {
    restoredUrl = await f.resolve();
    assert.ok(restoredUrl);
  } finally {
    release();
  }

  assert.equal(await delayedDenial, null);

  const freshUrl = await f.resolve();

  assert.ok(freshUrl);
  assert.notEqual(freshUrl, restoredUrl);
});


test('permission and signing use initiating credentials', async () => {
  const f = fixture();

  assert.ok(await f.resolve());

  assert.equal(f.requestTokens.length, 2);
  assert.equal(f.requestTokens[0].operation, 'rpc');
  assert.equal(f.requestTokens[1].operation, 'sign');

  for (const request of f.requestTokens) {
    assert.equal(request.token, 'token-a');
  }
});

test('renewed session binds new requests to renewed token', async () => {
  const f = fixture();

  await f.resolve();
  f.requestTokens.length = 0;

  f.emit('TOKEN_REFRESHED', {
    user: { id: 'account-a' },
    access_token: 'token-renewed',
  });

  assert.ok(await f.resolve());
  assert.equal(f.requestTokens.length, 2);

  for (const request of f.requestTokens) {
    assert.equal(request.token, 'token-renewed');
  }
});

test('account switch during permission check prevents signing', async () => {
  const f = fixture();

  f.setAuthorisationHook(async () => {
    f.emit('SIGNED_IN', {
      user: { id: 'account-b' },
      access_token: 'token-b',
    });
  });

  await assert.rejects(f.resolve());

  assert.equal(f.requestTokens.length, 1);
  assert.equal(f.requestTokens[0].operation, 'rpc');
  assert.equal(f.requestTokens[0].token, 'token-a');
  assert.equal(f.signingCount(), 0);

  f.setAuthorisationHook(null);
  f.requestTokens.length = 0;

  assert.ok(await f.resolve());
  assert.equal(f.requestTokens.length, 2);

  for (const request of f.requestTokens) {
    assert.equal(request.token, 'token-b');
  }
});

test('account switch during signing rejects old result', async () => {
  const f = fixture();

  f.setSigningHook(async () => {
    f.emit('SIGNED_IN', {
      user: { id: 'account-b' },
      access_token: 'token-b',
    });
  });

  await assert.rejects(f.resolve());

  assert.equal(f.requestTokens.length, 2);

  for (const request of f.requestTokens) {
    assert.equal(request.token, 'token-a');
  }

  f.setSigningHook(null);
  f.requestTokens.length = 0;

  assert.ok(await f.resolve());
  assert.equal(f.requestTokens.length, 2);

  for (const request of f.requestTokens) {
    assert.equal(request.token, 'token-b');
  }
});
