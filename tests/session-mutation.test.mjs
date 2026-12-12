import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';

const require = createRequire(
  new URL('../apps/web/package.json', import.meta.url)
);

const ts = require('typescript');

function compile(name) {
  return ts.transpileModule(
    readFileSync(
      new URL(
        `../apps/web/src/lib/${name}.ts`,
        import.meta.url
      ),
      'utf8'
    ),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }
  ).outputText;
}

const lifecycleExports = {};

runInNewContext(
  compile('sessionLifecycle'),
  { exports: lifecycleExports }
);

const compiled = compile('sessionMutation');

function session(id = 'account-a', token = 'token-a') {
  return {
    user: { id },
    access_token: token,
  };
}

function fixture() {
  let current = session();
  let authError = null;
  let fetchHook = null;
  let responseStatus = 200;
  let responseBody = { saved: true };

  const requests = [];

  const env = {
    NEXT_PUBLIC_SUPABASE_URL:
      'https://example.supabase.co',
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:
      'test-publishable-key',
  };

  const supabase = {
    auth: {
      async getSession() {
        return {
          data: { session: current },
          error: authError,
        };
      },
    },
  };

  const exports = {};

  runInNewContext(compiled, {
    exports,
    process: { env },

    require(name) {
      if (name === './supabase') {
        return { supabase };
      }

      if (name === './sessionLifecycle') {
        return lifecycleExports;
      }

      throw new Error(`Unexpected import: ${name}`);
    },

    async fetch(url, options) {
      requests.push({ url, options });

      if (fetchHook) {
        await fetchHook();
      }

      return {
        ok:
          responseStatus >= 200 &&
          responseStatus < 300,

        status: responseStatus,

        async json() {
          return responseBody;
        },
      };
    },
  });

  return {
    requests,
    env,

    setSession(value) {
      current = value;
    },

    setAuthError(value) {
      authError = value;
    },

    setFetchHook(value) {
      fetchHook = value;
    },

    setResponse(status, body) {
      responseStatus = status;
      responseBody = body;
    },

    mutate(
      expected = session(),
      name = 'set_studio_bookmark',
      args = { p_post_id: 'post-a', p_saved: true }
    ) {
      return exports.sessionMutation(
        expected,
        name,
        args
      );
    },
  };
}

test('mutation returns successful response', async () => {
  const f = fixture();

  const result = await f.mutate();

  assert.equal(result.saved, true);
  assert.equal(f.requests.length, 1);
});

test('request is bound to initiating access token', async () => {
  const f = fixture();

  await f.mutate();

  const { url, options } = f.requests[0];

  assert.equal(
    url,
    'https://example.supabase.co/rest/v1/rpc/set_studio_bookmark'
  );

  assert.equal(options.method, 'POST');
  assert.equal(
    options.headers.Authorization,
    'Bearer token-a'
  );

  assert.equal(
    options.headers.apikey,
    'test-publishable-key'
  );

  assert.equal(options.cache, 'no-store');
  assert.equal(options.credentials, 'omit');
  assert.equal(options.redirect, 'error');

  assert.deepEqual(
    JSON.parse(options.body),
    { p_post_id: 'post-a', p_saved: true }
  );
});

test('account switch before dispatch blocks mutation', async () => {
  const f = fixture();

  f.setSession(session('account-b', 'token-b'));

  await assert.rejects(
    f.mutate(),
    /Session changed/
  );

  assert.equal(f.requests.length, 0);
});

test('token renewal before dispatch blocks mutation', async () => {
  const f = fixture();

  f.setSession(session('account-a', 'token-new'));

  await assert.rejects(
    f.mutate(),
    /Session changed/
  );

  assert.equal(f.requests.length, 0);
});

test('sign-out before dispatch blocks mutation', async () => {
  const f = fixture();

  f.setSession(null);

  await assert.rejects(
    f.mutate(),
    /Session changed/
  );

  assert.equal(f.requests.length, 0);
});

test('authentication failure prevents dispatch', async () => {
  const f = fixture();

  f.setAuthError(new Error('Authentication unavailable'));

  await assert.rejects(
    f.mutate(),
    /Authentication unavailable/
  );

  assert.equal(f.requests.length, 0);
});

test('account switch during request rejects stale response', async () => {
  const f = fixture();

  f.setFetchHook(() => {
    f.setSession(session('account-b', 'token-b'));
  });

  await assert.rejects(
    f.mutate(),
    /Session changed/
  );

  assert.equal(f.requests.length, 1);

  assert.equal(
    f.requests[0].options.headers.Authorization,
    'Bearer token-a'
  );
});

test('token renewal during request rejects stale response', async () => {
  const f = fixture();

  f.setFetchHook(() => {
    f.setSession(session('account-a', 'token-new'));
  });

  await assert.rejects(
    f.mutate(),
    /Session changed/
  );

  assert.equal(f.requests.length, 1);
});

test('sign-out during request rejects stale response', async () => {
  const f = fixture();

  f.setFetchHook(() => {
    f.setSession(null);
  });

  await assert.rejects(
    f.mutate(),
    /Session changed/
  );

  assert.equal(f.requests.length, 1);
});

test('database denial is returned without retry', async () => {
  const f = fixture();

  f.setResponse(403, {
    message: 'Post unavailable.',
  });

  await assert.rejects(
    f.mutate(),
    /Post unavailable/
  );

  assert.equal(f.requests.length, 1);
});

test('network failure does not retry mutation', async () => {
  const f = fixture();

  f.setFetchHook(() => {
    throw new Error('Network unavailable');
  });

  await assert.rejects(
    f.mutate(),
    /Network unavailable/
  );

  assert.equal(f.requests.length, 1);
});

test('invalid RPC name prevents network access', async () => {
  const f = fixture();

  await assert.rejects(
    f.mutate(session(), '../invalid'),
    /Invalid mutation name/
  );

  assert.equal(f.requests.length, 0);
});

test('missing environment configuration prevents dispatch', async () => {
  const f = fixture();

  delete f.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  await assert.rejects(
    f.mutate(),
    /Missing Supabase environment/
  );

  assert.equal(f.requests.length, 0);
});

test('empty access token prevents dispatch', async () => {
  const f = fixture();

  f.setSession(session('account-a', ''));

  await assert.rejects(
    f.mutate(session('account-a', '')),
    /Session changed/
  );

  assert.equal(f.requests.length, 0);
});

test('initiating credentials are copied before asynchronous work', async () => {
  const f = fixture();

  const expected = session();

  const operation = f.mutate(expected);

  expected.user.id = 'account-b';
  expected.access_token = 'token-b';

  await operation;

  assert.equal(
    f.requests[0].options.headers.Authorization,
    'Bearer token-a'
  );
});
