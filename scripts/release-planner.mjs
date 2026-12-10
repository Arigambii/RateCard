export function planRelease(paths, options = {}) {
  const {
    mode = 'auto',
    migrationsConfirmed = false
  } = options;

  if (!['plan', 'auto', 'all', 'admin'].includes(mode)) {
    throw new Error('Invalid deployment mode');
  }

  const plan = {
    api: false,
    web: false,
    admin: false,
    mobile: false,
    migrations: false
  };

  const allApplications = () => {
    plan.api = true;
    plan.web = true;
    plan.admin = true;
  };

  for (const path of paths) {
    if (path.startsWith('apps/api/')) {
      allApplications();
    } else if (path.startsWith('apps/web/')) {
      plan.web = true;
    } else if (path.startsWith('apps/admin/')) {
      plan.admin = true;
    } else if (path.startsWith('apps/mobile/')) {
      plan.mobile = true;
    } else if (path.startsWith('supabase/')) {
      plan.migrations = true;
      allApplications();
    } else if (
      path.startsWith('packages/') ||
      [
        'package.json',
        'pnpm-lock.yaml',
        'pnpm-workspace.yaml',
        'tsconfig.json'
      ].includes(path)
    ) {
      allApplications();
      plan.mobile = true;
    } else if (
      path === '.github/workflows/deploy-production.yml'
    ) {
      plan.api = true;
      plan.web = true;
    } else if (
      path === '.github/workflows/deploy-admin-production.yml'
    ) {
      plan.admin = true;
    } else if (
      path.startsWith('docs/') ||
      path.endsWith('.md')
    ) {
      // Documentation does not require deployment.
    } else {
      // Unknown/shared changes fail conservatively.
      allApplications();
    }
  }

  if (mode === 'all') {
    allApplications();
  }

  if (mode === 'admin') {
    if (plan.api || plan.web) {
      throw new Error(
        'Admin-only deployment cannot omit pending application changes'
      );
    }

    plan.admin = true;
  }

  if (
    plan.migrations &&
    mode !== 'plan' &&
    !migrationsConfirmed
  ) {
    throw new Error(
      'Production database migration confirmation required'
    );
  }

  plan.hasApplications =
    plan.api || plan.web || plan.admin;

  return plan;
}

export function validateReleaseVersion(version, baseline) {
  const pattern = /^v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/;

  if (!pattern.test(version) || !pattern.test(baseline)) {
    throw new Error('Invalid release version');
  }

  const parse = value =>
    value.slice(1).split('.').map(BigInt);

  const next = parse(version);
  const previous = parse(baseline);

  for (let i = 0; i < 3; i++) {
    if (next[i] > previous[i]) return;
    if (next[i] < previous[i]) break;
  }

  throw new Error('Release version must increase');
}

export function verifyDeploymentResults(plan, results) {
  for (const [required, result, name] of [
    [plan.api || plan.web, results.consumer, 'Consumer'],
    [plan.admin, results.admin, 'Administration']
  ]) {
    const expected = required ? 'success' : 'skipped';

    if (result !== expected) {
      throw new Error(
        `${name}: expected ${expected}, received ${result}`
      );
    }
  }

  return true;
}

export function validateRecoveryMode(mode, recoveryRequired) {
  if (
    recoveryRequired &&
    mode !== 'plan' &&
    mode !== 'all'
  ) {
    throw new Error(
      'Incomplete production deployment detected. Use all mode.'
    );
  }

  return true;
}
