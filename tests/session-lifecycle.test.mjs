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
    '../apps/web/src/lib/sessionLifecycle.ts',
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

runInNewContext(compiled, { exports });

const {
  classifySessionTransition,
  sameSession,
} = exports;

function session(id = 'account-a', token = 'token-a') {
  return {
    user: { id },
    access_token: token,
  };
}

test('initial authenticated session is classified correctly', () => {
  assert.equal(
    classifySessionTransition(null, session(), 'INITIAL_SESSION'),
    'initial'
  );
});

test('initial anonymous session is classified correctly', () => {
  assert.equal(
    classifySessionTransition(null, null, 'INITIAL_SESSION'),
    'initial'
  );
});

test('identical SIGNED_IN does not reset the session', () => {
  assert.equal(
    classifySessionTransition(session(), session(), 'SIGNED_IN'),
    'unchanged'
  );
});

test('token renewal preserves account identity', () => {
  assert.equal(
    classifySessionTransition(
      session(),
      session('account-a', 'token-b'),
      'TOKEN_REFRESHED'
    ),
    'renewed'
  );
});

test('account switch requires a hard reset', () => {
  assert.equal(
    classifySessionTransition(
      session(),
      session('account-b', 'token-b'),
      'SIGNED_IN'
    ),
    'account-changed'
  );
});

test('account switch is detected even with identical tokens', () => {
  assert.equal(
    classifySessionTransition(
      session(),
      session('account-b'),
      'SIGNED_IN'
    ),
    'account-changed'
  );
});

test('anonymous sign-in requires a hard reset', () => {
  assert.equal(
    classifySessionTransition(null, session(), 'SIGNED_IN'),
    'account-changed'
  );
});

test('explicit sign-out invalidates the session', () => {
  assert.equal(
    classifySessionTransition(session(), null, 'SIGNED_OUT'),
    'signed-out'
  );
});

test('explicit sign-out takes precedence over session payload', () => {
  assert.equal(
    classifySessionTransition(session(), session(), 'SIGNED_OUT'),
    'signed-out'
  );
});

test('unexpected session disappearance invalidates access', () => {
  assert.equal(
    classifySessionTransition(session(), null, 'TOKEN_REFRESHED'),
    'signed-out'
  );
});

test('anonymous session remains unchanged', () => {
  assert.equal(
    classifySessionTransition(null, null, 'SIGNED_IN'),
    'unchanged'
  );
});

test('changed token is detected regardless of event name', () => {
  assert.equal(
    classifySessionTransition(
      session(),
      session('account-a', 'token-b'),
      'SIGNED_IN'
    ),
    'renewed'
  );
});

test('sameSession accepts equivalent session snapshots', () => {
  assert.equal(sameSession(session(), session()), true);
});

test('sameSession rejects renewed tokens', () => {
  assert.equal(
    sameSession(session(), session('account-a', 'token-b')),
    false
  );
});

test('sameSession rejects different accounts', () => {
  assert.equal(
    sameSession(session(), session('account-b')),
    false
  );
});

test('sameSession accepts two anonymous snapshots', () => {
  assert.equal(sameSession(null, null), true);
});

test('sameSession rejects authenticated to anonymous transitions', () => {
  assert.equal(sameSession(session(), null), false);
});

test('sameSession rejects anonymous to authenticated transitions', () => {
  assert.equal(sameSession(null, session()), false);
});