import { validateRecoveryMode } from '../scripts/release-planner.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  planRelease,
  validateReleaseVersion,
  verifyDeploymentResults
} from '../scripts/release-planner.mjs';

test('website-only change', () => {
  const plan = planRelease(['apps/web/src/app/page.tsx']);

  assert.equal(plan.web, true);
  assert.equal(plan.api, false);
  assert.equal(plan.admin, false);
});

test('administration-only change', () => {
  const plan = planRelease(['apps/admin/src/app/page.tsx']);

  assert.equal(plan.admin, true);
  assert.equal(plan.api, false);
  assert.equal(plan.web, false);
});

test('API change deploys dependent applications', () => {
  const plan = planRelease(['apps/api/src/index.ts']);

  assert.equal(plan.api, true);
  assert.equal(plan.web, true);
  assert.equal(plan.admin, true);
});

test('mobile-only change does not deploy web applications', () => {
  const plan = planRelease(['apps/mobile/App.tsx']);

  assert.equal(plan.mobile, true);
  assert.equal(plan.hasApplications, false);
});

test('documentation does not deploy applications', () => {
  const plan = planRelease(['docs/architecture.md']);

  assert.equal(plan.hasApplications, false);
});

test('empty changes do not deploy applications', () => {
  assert.equal(planRelease([]).hasApplications, false);
});

test('shared dependencies deploy all applications', () => {
  const plan = planRelease(['pnpm-lock.yaml']);

  assert.equal(plan.api, true);
  assert.equal(plan.web, true);
  assert.equal(plan.admin, true);
  assert.equal(plan.mobile, true);
});

test('unknown changes are handled conservatively', () => {
  const plan = planRelease(['shared/config.ts']);

  assert.equal(plan.api, true);
  assert.equal(plan.web, true);
  assert.equal(plan.admin, true);
});

test('database changes block unconfirmed deployments', () => {
  assert.throws(
    () => planRelease(['supabase/migrations/new.sql']),
    /migration confirmation required/
  );
});

test('database changes are permitted in planning mode', () => {
  const plan = planRelease(
    ['supabase/migrations/new.sql'],
    { mode: 'plan' }
  );

  assert.equal(plan.migrations, true);
});

test('confirmed migrations deploy all applications', () => {
  const plan = planRelease(
    ['supabase/migrations/new.sql'],
    { migrationsConfirmed: true }
  );

  assert.equal(plan.api, true);
  assert.equal(plan.web, true);
  assert.equal(plan.admin, true);
});

test('full deployment mode', () => {
  const plan = planRelease([], { mode: 'all' });

  assert.equal(plan.api, true);
  assert.equal(plan.web, true);
  assert.equal(plan.admin, true);
});

test('full deployment retains migration protection', () => {
  assert.throws(
    () => planRelease(
      ['supabase/migrations/new.sql'],
      { mode: 'all' }
    )
  );
});

test('admin-only mode permits administration changes', () => {
  const plan = planRelease(
    ['apps/admin/src/app/page.tsx'],
    { mode: 'admin' }
  );

  assert.equal(plan.admin, true);
  assert.equal(plan.web, false);
});

test('admin-only mode cannot omit website changes', () => {
  assert.throws(
    () => planRelease(
      ['apps/web/src/app/page.tsx'],
      { mode: 'admin' }
    )
  );
});

test('invalid deployment mode is rejected', () => {
  assert.throws(
    () => planRelease([], { mode: 'invalid' })
  );
});

test('release version increases', () => {
  assert.doesNotThrow(
    () => validateReleaseVersion('v0.3.0', 'v0.2.0')
  );
});

test('duplicate release version is rejected', () => {
  assert.throws(
    () => validateReleaseVersion('v0.2.0', 'v0.2.0')
  );
});

test('older release version is rejected', () => {
  assert.throws(
    () => validateReleaseVersion('v0.1.0', 'v0.2.0')
  );
});

test('invalid release version is rejected', () => {
  assert.throws(
    () => validateReleaseVersion('latest', 'v0.2.0')
  );
});

test('numeric version ordering is correct', () => {
  assert.doesNotThrow(
    () => validateReleaseVersion('v0.10.0', 'v0.9.0')
  );
});

test('successful selective deployment is accepted', () => {
  const plan = planRelease(['apps/web/page.tsx']);

  assert.equal(
    verifyDeploymentResults(plan, {
      consumer: 'success',
      admin: 'skipped'
    }),
    true
  );
});

test('failed consumer deployment blocks release', () => {
  const plan = planRelease(['apps/web/page.tsx']);

  assert.throws(
    () => verifyDeploymentResults(plan, {
      consumer: 'failure',
      admin: 'skipped'
    })
  );
});

test('skipped required deployment blocks release', () => {
  const plan = planRelease(['apps/admin/page.tsx']);

  assert.throws(
    () => verifyDeploymentResults(plan, {
      consumer: 'skipped',
      admin: 'skipped'
    })
  );
});

test('partially failed deployment blocks release', () => {
  const plan = planRelease([], { mode: 'all' });

  assert.throws(
    () => verifyDeploymentResults(plan, {
      consumer: 'success',
      admin: 'failure'
    })
  );
});

test('cancelled deployment blocks release', () => {
  const plan = planRelease([], { mode: 'all' });

  assert.throws(
    () => verifyDeploymentResults(plan, {
      consumer: 'cancelled',
      admin: 'skipped'
    })
  );
});

test('normal deployment permits automatic mode', () => {
  assert.equal(validateRecoveryMode('auto', false), true);
});

test('incomplete deployment blocks selective automatic mode', () => {
  assert.throws(
    () => validateRecoveryMode('auto', true),
    /Incomplete production deployment/
  );
});

test('incomplete deployment blocks admin-only mode', () => {
  assert.throws(
    () => validateRecoveryMode('admin', true),
    /Incomplete production deployment/
  );
});

test('incomplete deployment permits full recovery', () => {
  assert.equal(validateRecoveryMode('all', true), true);
});

test('incomplete deployment permits read-only planning', () => {
  assert.equal(validateRecoveryMode('plan', true), true);
});
