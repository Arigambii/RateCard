import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';

import {
  planRelease,
  validateReleaseVersion,
  validateRecoveryMode
} from './release-planner.mjs';

const git = (...args) =>
  execFileSync('git', args, {
    encoding: 'utf8'
  }).trim();

const version = process.env.RELEASE_VERSION;
const mode = process.env.RELEASE_MODE;

if (
  mode !== 'plan' &&
  process.env.GITHUB_REF !== 'refs/heads/main'
) {
  throw new Error('Production deployment requires main');
}

if (mode !== 'plan') {
  git('fetch', 'origin', 'main', '--tags');

  if (
    git('rev-parse', 'origin/main') !==
    process.env.GITHUB_SHA
  ) {
    throw new Error('Production source is no longer current');
  }
}

const marker = git(
  'ls-remote',
  '--refs',
  'origin',
  'refs/tags/ratecard-production-in-progress'
);

const recoveryRequired = marker.length > 0;

validateRecoveryMode(mode, recoveryRequired);

const tags = git(
  'tag',
  '--merged',
  'HEAD',
  '--list',
  'v*',
  '--sort=-version:refname'
).split('\n').filter(Boolean);

const baseline = tags.find(tag =>
  /^v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/.test(tag)
);

if (!baseline) {
  throw new Error('No production baseline');
}

validateReleaseVersion(version, baseline);

if (git('tag', '--list', version)) {
  throw new Error('Release tag already exists');
}

const paths = execFileSync(
  'git',
  [
    'diff',
    '--name-only',
    '--no-renames',
    '-z',
    baseline,
    'HEAD'
  ],
  { encoding: 'utf8' }
).split('\0').filter(Boolean);

const plan = planRelease(paths, {
  mode,
  migrationsConfirmed:
    process.env.MIGRATIONS_CONFIRMED === 'true'
});

const report = [
  '## Production release plan',
  `- Release: ${version}`,
  `- Baseline: ${baseline}`,
  `- Source: ${git('rev-parse', 'HEAD')}`,
  `- Mode: ${mode}`,
  `- Full recovery required: ${recoveryRequired}`,
  `- API: ${plan.api}`,
  `- Website: ${plan.web}`,
  `- Administration: ${plan.admin}`,
  `- Database review required: ${plan.migrations}`,
  `- Mobile changes detected: ${plan.mobile}`,
  '- Mobile distribution is not performed by this workflow.'
].join('\n');

console.log(report);

if (process.env.GITHUB_STEP_SUMMARY) {
  appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    report + '\n'
  );
}

if (mode !== 'plan' && !plan.hasApplications) {
  throw new Error(
    'No server applications to deploy; production tag not created'
  );
}

if (process.env.GITHUB_OUTPUT) {
  appendFileSync(
    process.env.GITHUB_OUTPUT,
    [
      `api=${plan.api}`,
      `web=${plan.web}`,
      `admin=${plan.admin}`,
      `mobile=${plan.mobile}`,
      `migrations=${plan.migrations}`
    ].join('\n') + '\n'
  );
}
