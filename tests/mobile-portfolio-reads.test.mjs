import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(
  new URL('../apps/mobile/package.json', import.meta.url)
);

const ts = require('typescript');

const scopeA = Object.freeze({
  userId: 'account-a',
  accessToken: 'token-a',
});

const scopeB = Object.freeze({
  userId: 'account-b',
  accessToken: 'token-b',
});

const renewedScope = Object.freeze({
  userId: 'account-a',
  accessToken: 'token-renewed',
});

function fixture(options = {}) {
  const state = {
    session: scopeA,
    captures: 0,
    requests: [],
    signing: [],
  };

  const records = {
    users: {
      id: 'user-a',
      status: options.inactive ? 'suspended' : 'active',
    },

    individual_profiles: options.noProfile
      ? null
      : { identity_id: 'identity-a' },

    identities: {
      id: options.wrongIdentity
        ? 'identity-b'
        : 'identity-a',
      handle: 'creator',
      display_name: 'Creator',
      status: 'published',
      audience: 'public',
    },

    portfolio_projects: [{
      id: 'project-a',
      identity_id: options.wrongProject
        ? 'identity-b'
        : 'identity-a',
      title: 'Test project',
    }],

    portfolio_media: options.emptyMedia ? [] : [{
      id: 'media-a',
      identity_id: 'identity-a',
      project_id: 'project-a',
      storage_path: options.invalidPath
        ? 'identity-b/project-a/image.webp'
        : 'identity-a/project-a/image.webp',
    }],
  };

  async function captureSessionScope() {
    state.captures++;

    if (!state.session) {
      throw new Error('Authentication required.');
    }

    return state.session;
  }

  async function assertSessionScope(expected) {
    if (
      !state.session ||
      state.session.userId !== expected.userId ||
      state.session.accessToken !== expected.accessToken
    ) {
      throw new Error('Session changed during operation.');
    }
  }

  function transition(stage) {
    if (options.transitionAt === stage) {
      state.session = options.nextSession ?? null;
    }
  }

  function createScopedSupabase(scope) {
    const token = scope.accessToken;

    return {
      from(table) {
        const filters = {};

        const execute = async () => {
          state.requests.push({
            table,
            token,
            filters: { ...filters },
          });

          transition(table);

          if (options.errorAt === table) {
            return {
              data: null,
              error: new Error('Query failed'),
            };
          }

          return {
            data: records[table],
            error: null,
          };
        };

        const query = {
          select() { return query; },

          eq(column, value) {
            filters[column] = value;
            return query;
          },

          order() { return query; },

          single: execute,
          maybeSingle: execute,

          then(resolve, reject) {
            return execute().then(resolve, reject);
          },
        };

        return query;
      },

      storage: {
        from(bucket) {
          return {
            async createSignedUrl(path, expiry) {
              state.signing.push({
                token,
                bucket,
                path,
                expiry,
              });

              transition('signing');

              if (options.denySigning) {
                return {
                  data: null,
                  error: new Error('Permission denied'),
                };
              }

              return {
                data: {
                  signedUrl: 'https://example.test/image',
                },
                error: null,
              };
            },
          };
        },
      },
    };
  }

  const sharedClient = {
    auth: {
      async getUser(token) {
        state.requests.push({
          table: 'auth',
          token,
        });

        transition('auth');

        return {
          data: {
            user: {
              id: options.wrongAuthUser
                ? 'account-b'
                : 'account-a',
            },
          },
          error: null,
        };
      },
    },

    from() {
      throw new Error('Unexpected shared client query');
    },

    rpc() {
      throw new Error('Unexpected shared client RPC');
    },

    storage: {
      from() {
        throw new Error('Unexpected shared storage call');
      },
    },
  };

  const modules = {
    './supabase': { supabase: sharedClient },

    './sessionScope': {
      captureSessionScope,
      assertSessionScope,
      createScopedSupabase,
    },

    'expo-image-picker': {},
    'expo-crypto': {},
    'base64-arraybuffer': {},
    'react-native': { Platform: { OS: 'android' } },
    './imageOptimiser': {},
  };

  function load(file) {
    const source = fs.readFileSync(
      new URL(
        `../apps/mobile/src/lib/${file}.ts`,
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

    const exports = {};

    vm.runInNewContext(compiled, {
      exports,
      require(name) {
        if (!(name in modules)) {
          throw new Error(`Unexpected import: ${name}`);
        }

        return modules[name];
      },
      URL,
      Object,
      Promise,
    });

    return exports;
  }

  const media = load('media');
  modules['./media'] = media;

  const portfolio = load('portfolio');
  const portfolioMedia = load('portfolioMedia');

  return {
    state,
    portfolio,
    portfolioMedia,
    media,

    loadPortfolio(expected = scopeA) {
      return portfolio.loadPortfolio(expected);
    },

    loadMedia(expected = scopeA) {
      return portfolioMedia.loadPortfolioMedia(
        'identity-a',
        'project-a',
        expected
      );
    },
  };
}

test('portfolio reads use the initiating token', async () => {
  const f = fixture();
  const result = await f.loadPortfolio();

  assert.equal(result.identity.id, 'identity-a');
  assert.equal(result.projects.length, 1);
  assert.equal(f.state.captures, 0);
  assert.equal(f.state.requests.length, 5);

  assert.ok(f.state.requests.every(
    request => request.token === 'token-a'
  ));
});

test('legacy portfolio caller captures one session', async () => {
  const f = fixture();
  await f.portfolio.loadPortfolio();

  assert.equal(f.state.captures, 1);
});

test('stale portfolio scope rejected before network access', async () => {
  const f = fixture();
  f.state.session = scopeB;

  await assert.rejects(
    f.loadPortfolio(),
    /Session changed/
  );

  assert.equal(f.state.requests.length, 0);
});

test('mismatched authenticated user rejected', async () => {
  const f = fixture({ wrongAuthUser: true });

  await assert.rejects(
    f.loadPortfolio(),
    /Please sign in/
  );

  assert.equal(f.state.requests.length, 1);
});

test('inactive account cannot retrieve portfolio', async () => {
  const f = fixture({ inactive: true });

  await assert.rejects(
    f.loadPortfolio(),
    /not active/
  );

  assert.equal(f.state.requests.length, 2);
});

test('missing profile returns empty portfolio', async () => {
  const f = fixture({ noProfile: true });
  const result = await f.loadPortfolio();

  assert.equal(result.identity, null);
  assert.equal(result.projects.length, 0);
});

test('unexpected identity is rejected', async () => {
  const f = fixture({ wrongIdentity: true });

  await assert.rejects(
    f.loadPortfolio(),
    /verify your portfolio identity/
  );
});

test('unexpected project identity is rejected', async () => {
  const f = fixture({ wrongProject: true });

  await assert.rejects(
    f.loadPortfolio(),
    /Invalid portfolio project response/
  );
});

for (const stage of [
  'auth',
  'users',
  'individual_profiles',
  'identities',
  'portfolio_projects',
]) {
  test(`account switch during ${stage} rejects result`, async () => {
    const f = fixture({
      transitionAt: stage,
      nextSession: scopeB,
    });

    await assert.rejects(
      f.loadPortfolio(),
      /Session changed/
    );

    assert.ok(f.state.requests.every(
      request => request.token === 'token-a'
    ));
  });
}

test('portfolio token renewal rejects result', async () => {
  const f = fixture({
    transitionAt: 'portfolio_projects',
    nextSession: renewedScope,
  });

  await assert.rejects(
    f.loadPortfolio(),
    /Session changed/
  );
});

test('portfolio sign-out rejects result', async () => {
  const f = fixture({
    transitionAt: 'portfolio_projects',
  });

  await assert.rejects(
    f.loadPortfolio(),
    /Session changed/
  );
});

test('media metadata and signing share initiating token', async () => {
  const f = fixture();
  const items = await f.loadMedia();

  assert.equal(items.length, 1);
  assert.equal(
    items[0].signedUrl,
    'https://example.test/image'
  );

  assert.equal(f.state.captures, 0);
  assert.equal(f.state.requests[0].token, 'token-a');
  assert.equal(f.state.signing[0].token, 'token-a');
  assert.equal(f.state.signing[0].expiry, 300);

  assert.equal(
    f.state.requests[0].filters.identity_id,
    'identity-a'
  );

  assert.equal(
    f.state.requests[0].filters.project_id,
    'project-a'
  );
});

test('empty media collection does not request signing', async () => {
  const f = fixture({ emptyMedia: true });
  const items = await f.loadMedia();

  assert.equal(items.length, 0);
  assert.equal(f.state.signing.length, 0);
});

test('unexpected media path rejected before signing', async () => {
  const f = fixture({ invalidPath: true });

  await assert.rejects(
    f.loadMedia(),
    /Invalid portfolio media response/
  );

  assert.equal(f.state.signing.length, 0);
});

test('stale media scope rejected before retrieval', async () => {
  const f = fixture();
  f.state.session = scopeB;

  await assert.rejects(
    f.loadMedia(),
    /Session changed/
  );

  assert.equal(f.state.requests.length, 0);
  assert.equal(f.state.signing.length, 0);
});

test('account switch during metadata prevents signing', async () => {
  const f = fixture({
    transitionAt: 'portfolio_media',
    nextSession: scopeB,
  });

  await assert.rejects(
    f.loadMedia(),
    /Session changed/
  );

  assert.equal(f.state.signing.length, 0);
});

for (const [name, nextSession] of [
  ['account switch', scopeB],
  ['token renewal', renewedScope],
  ['sign-out', null],
]) {
  test(`${name} during signing rejects URL`, async () => {
    const f = fixture({
      transitionAt: 'signing',
      nextSession,
    });

    await assert.rejects(
      f.loadMedia(),
      /Session changed/
    );

    assert.equal(f.state.signing.length, 1);
    assert.equal(f.state.signing[0].token, 'token-a');
  });
}

test('storage denial returns no signed URL', async () => {
  const f = fixture({ denySigning: true });
  const items = await f.loadMedia();

  assert.equal(items.length, 1);
  assert.equal(items[0].signedUrl, null);
});

test('metadata query failure prevents signing', async () => {
  const f = fixture({
    errorAt: 'portfolio_media',
  });

  await assert.rejects(
    f.loadMedia(),
    /Query failed/
  );

  assert.equal(f.state.signing.length, 0);
});

test('unsupported storage bucket rejected', async () => {
  const f = fixture();

  await assert.rejects(
    f.media.createMediaSignedUrl(
      'unsupported-bucket',
      'image.webp',
      scopeA
    ),
    /Invalid media reference/
  );

  assert.equal(f.state.signing.length, 0);
});

test('empty storage path rejected', async () => {
  const f = fixture();

  await assert.rejects(
    f.media.createMediaSignedUrl(
      'portfolio-media',
      ' ',
      scopeA
    ),
    /Invalid media reference/
  );

  assert.equal(f.state.signing.length, 0);
});

test('direct signing rejects stale session', async () => {
  const f = fixture();
  f.state.session = scopeB;

  await assert.rejects(
    f.media.createMediaSignedUrl(
      'portfolio-media',
      'identity-a/project-a/image.webp',
      scopeA
    ),
    /Session changed/
  );

  assert.equal(f.state.signing.length, 0);
});
