import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(
  new URL('../apps/mobile/package.json', import.meta.url)
);

const ts = require('typescript');

const source = fs.readFileSync(
  new URL(
    '../apps/mobile/src/lib/screenOperationGuard.ts',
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
vm.runInNewContext(compiled, { exports });

const { createScreenOperationGuard: createGuard } = exports;

const accountA = Object.freeze({
  userId: 'account-a',
  accessToken: 'token-a',
});

const renewedA = Object.freeze({
  userId: 'account-a',
  accessToken: 'token-a-renewed',
});

const accountB = Object.freeze({
  userId: 'account-b',
  accessToken: 'token-b',
});

function activeGuard(scope = accountA) {
  const guard = createGuard();
  guard.synchronise(scope, true);
  return guard;
}

test('new guard denies operations by default', () => {
  const guard = createGuard();
  assert.equal(guard.capture(), null);
});

test('verified active session permits capture', () => {
  const guard = activeGuard();
  const operation = guard.capture();
  assert.ok(operation);
  assert.equal(guard.isCurrent(operation), true);
});

test('inactive workspace denies capture', () => {
  const guard = createGuard();
  guard.synchronise(accountA, false);
  assert.equal(guard.capture(), null);
});

test('missing session denies capture', () => {
  const guard = createGuard();
  guard.synchronise(null, true);
  assert.equal(guard.capture(), null);
});

test('missing user identity denies capture', () => {
  const guard = activeGuard({
    userId: '',
    accessToken: 'token-a',
  });
  assert.equal(guard.capture(), null);
});

test('missing access token denies capture', () => {
  const guard = activeGuard({
    userId: 'account-a',
    accessToken: '',
  });
  assert.equal(guard.capture(), null);
});

test('unchanged session preserves current operation', () => {
  const guard = activeGuard();
  const operation = guard.capture();

  guard.synchronise({ ...accountA }, true);

  assert.equal(guard.isCurrent(operation), true);
});

test('backgrounding invalidates captured operation', () => {
  const guard = activeGuard();
  const operation = guard.capture();

  guard.synchronise(accountA, false);

  assert.equal(guard.isCurrent(operation), false);
  assert.equal(guard.capture(), null);
});

test('foregrounding cannot revive stale operation', () => {
  const guard = activeGuard();
  const operation = guard.capture();

  guard.synchronise(accountA, false);
  guard.synchronise(accountA, true);

  assert.equal(guard.isCurrent(operation), false);
  assert.equal(guard.isCurrent(guard.capture()), true);
});

test('token renewal invalidates previous operation', () => {
  const guard = activeGuard();
  const operation = guard.capture();

  guard.synchronise(renewedA, true);

  assert.equal(guard.isCurrent(operation), false);
  assert.equal(
    guard.capture().scope.accessToken,
    renewedA.accessToken
  );
});

test('account switch invalidates previous operation', () => {
  const guard = activeGuard();
  const operation = guard.capture();

  guard.synchronise(accountB, true);

  assert.equal(guard.isCurrent(operation), false);
  assert.equal(
    guard.capture().scope.userId,
    accountB.userId
  );
});

test('switching back cannot revive previous operation', () => {
  const guard = activeGuard();
  const operation = guard.capture();

  guard.synchronise(accountB, true);
  guard.synchronise(accountA, true);

  assert.equal(guard.isCurrent(operation), false);
});

test('sign-out invalidates captured operations', () => {
  const guard = activeGuard();
  const operation = guard.capture();

  guard.synchronise(null, false);

  assert.equal(guard.isCurrent(operation), false);
  assert.equal(guard.capture(), null);
});

test('sign-in cannot revive pre-sign-out operation', () => {
  const guard = activeGuard();
  const operation = guard.capture();

  guard.synchronise(null, false);
  guard.synchronise(accountA, true);

  assert.equal(guard.isCurrent(operation), false);
});

test('explicit invalidation denies further operations', () => {
  const guard = activeGuard();
  const operation = guard.capture();

  guard.invalidate();

  assert.equal(guard.isCurrent(operation), false);
  assert.equal(guard.capture(), null);
});

test('explicit invalidation survives resynchronisation', () => {
  const guard = activeGuard();
  const operation = guard.capture();

  guard.invalidate();
  guard.synchronise(accountA, true);

  assert.equal(guard.isCurrent(operation), false);
});

test('fabricated operation is rejected', () => {
  const guard = activeGuard();
  const operation = guard.capture();

  const fabricated = {
    generation: operation.generation,
    scope: operation.scope,
  };

  assert.equal(guard.isCurrent(fabricated), false);
});

test('operation issued by another guard is rejected', () => {
  const first = activeGuard();
  const second = activeGuard();

  assert.equal(
    second.isCurrent(first.capture()),
    false
  );
});

test('operation and session snapshot are immutable', () => {
  const guard = activeGuard();
  const operation = guard.capture();

  assert.equal(Object.isFrozen(operation), true);
  assert.equal(Object.isFrozen(operation.scope), true);
});

test('external session mutation cannot alter captured scope', () => {
  const mutable = { ...accountA };
  const guard = activeGuard(mutable);
  const operation = guard.capture();

  mutable.userId = 'account-b';
  mutable.accessToken = 'token-b';

  assert.equal(operation.scope.userId, 'account-a');
  assert.equal(operation.scope.accessToken, 'token-a');
});

test('assertCurrent accepts authorised operation', () => {
  const guard = activeGuard();

  assert.doesNotThrow(() =>
    guard.assertCurrent(guard.capture())
  );
});

test('assertCurrent rejects invalidated operation', () => {
  const guard = activeGuard();
  const operation = guard.capture();

  guard.invalidate();

  assert.throws(
    () => guard.assertCurrent(operation),
    /no longer authorised/
  );
});

test('assertCurrent rejects null operation', () => {
  const guard = activeGuard();

  assert.throws(
    () => guard.assertCurrent(null),
    /no longer authorised/
  );
});

test('multiple lifecycle cycles never revive old operations', () => {
  const guard = activeGuard();
  const previous = [];

  for (let i = 0; i < 10; i++) {
    previous.push(guard.capture());

    guard.synchronise(accountA, false);
    guard.synchronise(accountA, true);

    for (const operation of previous) {
      assert.equal(guard.isCurrent(operation), false);
    }

    assert.equal(
      guard.isCurrent(guard.capture()),
      true
    );
  }
});

test('eligibility loss invalidates same-session operations', () => {
  const guard = activeGuard();
  const operation = guard.capture();

  guard.synchronise(accountA, false);

  assert.equal(guard.isCurrent(operation), false);

  guard.synchronise(accountA, true);

  assert.equal(guard.isCurrent(operation), false);
});

test('stale native confirmation cannot regain permission', () => {
  const guard = activeGuard();
  const confirmation = guard.capture();

  guard.synchronise(accountA, false);
  guard.synchronise(accountA, true);

  let dispatched = false;

  function confirm() {
    if (!guard.isCurrent(confirmation)) {
      return;
    }

    dispatched = true;
  }

  confirm();

  assert.equal(dispatched, false);
});