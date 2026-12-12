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
    '../apps/mobile/src/lib/workspaceLifecycle.ts',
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

const {
  transitionWorkspaceLifecycle: transition,
  invalidateWorkspaceEligibility: invalidate,
  canInteractWithWorkspace: interactive,
} = exports;

const state = (applicationActive, revision = 0) =>
  Object.freeze({ applicationActive, revision });

test('active workspace remains unchanged', () => {
  const previous = state(true, 3);
  assert.equal(transition(previous, true), previous);
});

test('inactive workspace remains unchanged', () => {
  const previous = state(false, 3);
  assert.equal(transition(previous, false), previous);
});

test('background transition conceals workspace', () => {
  const next = transition(state(true, 3), false);
  assert.equal(next.applicationActive, false);
  assert.equal(next.revision, 3);
  assert.equal(interactive(next.applicationActive, true), false);
});

test('foreground transition invalidates eligibility atomically', () => {
  const next = transition(state(false, 3), true);
  assert.equal(next.applicationActive, true);
  assert.equal(next.revision, 4);
});

test('duplicate foreground event does not increment revision', () => {
  const resumed = transition(state(false, 3), true);
  assert.equal(transition(resumed, true), resumed);
});

test('duplicate background event does not increment revision', () => {
  const hidden = transition(state(true, 3), false);
  assert.equal(transition(hidden, false), hidden);
});

test('repeated foreground cycles invalidate each revision', () => {
  let current = state(true, 0);

  for (let i = 0; i < 5; i++) {
    current = transition(current, false);
    current = transition(current, true);
  }

  assert.equal(current.revision, 5);
});

test('manual refresh invalidates active eligibility', () => {
  const next = invalidate(state(true, 3));
  assert.equal(next.applicationActive, true);
  assert.equal(next.revision, 4);
});

test('manual refresh cannot activate hidden workspace', () => {
  const next = invalidate(state(false, 3));
  assert.equal(next.applicationActive, false);
  assert.equal(next.revision, 4);
});

test('active eligible workspace permits interaction', () => {
  assert.equal(interactive(true, true), true);
});

test('active unverified workspace blocks interaction', () => {
  assert.equal(interactive(true, false), false);
});

test('inactive eligible workspace blocks interaction', () => {
  assert.equal(interactive(false, true), false);
});

test('inactive ineligible workspace blocks interaction', () => {
  assert.equal(interactive(false, false), false);
});

test('previous lifecycle state is never mutated', () => {
  const previous = state(false, 7);

  transition(previous, true);
  invalidate(previous);

  assert.equal(previous.applicationActive, false);
  assert.equal(previous.revision, 7);
});

test('old eligibility revision cannot authorise resumed workspace', () => {
  const previous = state(true, 5);
  const verifiedRevision = previous.revision;

  const hidden = transition(previous, false);
  const resumed = transition(hidden, true);

  assert.equal(
    interactive(
      resumed.applicationActive,
      verifiedRevision === resumed.revision
    ),
    false
  );
});

test('fresh eligibility permits resumed workspace interaction', () => {
  const resumed = transition(state(false, 5), true);
  const verifiedRevision = resumed.revision;

  assert.equal(
    interactive(
      resumed.applicationActive,
      verifiedRevision === resumed.revision
    ),
    true
  );
});