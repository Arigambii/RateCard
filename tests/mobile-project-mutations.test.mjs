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

const project = Object.freeze({
  id: 'project-a',
  identity_id: 'identity-a',
  version: 4,
  status: 'published',
});

const form = Object.freeze({
  title: 'Example project',
  description: 'Project description',
  clientName: 'Example client',
  projectUrl: 'https://example.test',
  startDate: '',
  endDate: '',
  featured: false,
  sortOrder: 0,
  status: 'published',
});

const source = fs.readFileSync(
  new URL(
    '../apps/mobile/src/lib/portfolio.ts',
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

function fixture(options = {}) {
  const state = {
    session: scopeA,
    captures: 0,
    requests: [],
    queries: [],
    version: project.version,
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
      async rpc(name, args) {
        state.requests.push({
          name,
          args,
          token,
        });

        transition(name);

        if (options.throwAt === name) {
          throw new Error('Network failure');
        }

        if (options.errorAt === name) {
          return {
            data: null,
            error: new Error('Database rejected mutation'),
          };
        }

        if (name === 'create_portfolio_project') {
          state.version = 1;

          return {
            data: options.invalidProjectId
              ? null
              : 'project-new',
            error: null,
          };
        }

        if (name === 'delete_portfolio_project') {
          return { data: null, error: null };
        }

        state.version++;

        return {
          data: state.version,
          error: null,
        };
      },

      from(table) {
        const query = {
          select(columns, settings) {
            state.queries.push({
              table,
              columns,
              settings,
              token,
            });

            return query;
          },

          async eq(column, value) {
            state.queries.at(-1).column = column;
            state.queries.at(-1).value = value;

            transition('media-count');

            return {
              count: options.mediaCount ?? 0,
              error: options.countError
                ? new Error('Media count failed')
                : null,
            };
          },
        };

        return query;
      },
    };
  }

  const exports = {};

  vm.runInNewContext(compiled, {
    exports,
    URL,
    Object,
    Promise,

    require(name) {
      if (name === './sessionScope') {
        return {
          captureSessionScope,
          assertSessionScope,
          createScopedSupabase,
        };
      }

      if (name === './supabase') {
        return {
          supabase: {
            rpc() {
              throw new Error('Unbound RPC');
            },

            from() {
              throw new Error('Unbound query');
            },
          },
        };
      }

      throw new Error(`Unexpected import: ${name}`);
    },
  });

  return {
    state,
    service: exports,

    save(
      changes = {},
      existing = project,
      scope = scopeA
    ) {
      return exports.saveProject(
        'identity-a',
        { ...form, ...changes },
        existing,
        scope
      );
    },

    status(status = 'archived', scope = scopeA) {
      return exports.changeProjectStatus(
        project,
        status,
        scope
      );
    },

    remove(scope = scopeA) {
      return exports.deleteProject(project, scope);
    },
  };
}

function names(f) {
  return f.state.requests.map(item => item.name);
}

test('project status uses initiating token and version', async () => {
  const f = fixture();
  const version = await f.status();

  assert.equal(version, 5);
  assert.equal(f.state.captures, 0);
  assert.equal(f.state.requests.length, 1);

  const request = f.state.requests[0];

  assert.equal(request.token, 'token-a');
  assert.equal(request.args.p_project_id, 'project-a');
  assert.equal(request.args.p_expected_version, 4);
  assert.equal(request.args.p_status, 'archived');
});

test('existing published project updates without republishing', async () => {
  const f = fixture();
  const id = await f.save();

  assert.equal(id, 'project-a');
  assert.deepEqual(names(f), [
    'update_portfolio_project',
  ]);
});

test('new project is created, updated and published in order', async () => {
  const f = fixture();
  const id = await f.save({}, null);

  assert.equal(id, 'project-new');

  assert.deepEqual(names(f), [
    'create_portfolio_project',
    'update_portfolio_project',
    'set_portfolio_project_status',
  ]);

  assert.equal(
    f.state.requests[1].args.p_expected_version,
    1
  );

  assert.equal(
    f.state.requests[2].args.p_expected_version,
    2
  );

  assert.ok(f.state.requests.every(
    request => request.token === 'token-a'
  ));
});

test('published project is made private before edits', async () => {
  const f = fixture();
  await f.save({ status: 'draft' });

  assert.deepEqual(names(f), [
    'set_portfolio_project_status',
    'update_portfolio_project',
  ]);

  assert.equal(
    f.state.requests[0].args.p_status,
    'draft'
  );

  assert.equal(
    f.state.requests[1].args.p_expected_version,
    5
  );
});

test('archiving occurs before editing published project', async () => {
  const f = fixture();
  await f.save({ status: 'archived' });

  assert.deepEqual(names(f), [
    'set_portfolio_project_status',
    'update_portfolio_project',
  ]);

  assert.equal(
    f.state.requests[0].args.p_status,
    'archived'
  );
});

test('draft project is updated before publishing', async () => {
  const f = fixture();

  await f.save({}, {
    ...project,
    status: 'draft',
  });

  assert.deepEqual(names(f), [
    'update_portfolio_project',
    'set_portfolio_project_status',
  ]);
});

test('invalid project form prevents all mutations', async () => {
  const f = fixture();

  await assert.rejects(
    f.save({ title: '' }),
    /Project title is required/
  );

  assert.equal(f.state.requests.length, 0);
});

test('legacy caller captures one session', async () => {
  const f = fixture();

  await f.service.changeProjectStatus(
    project,
    'archived'
  );

  assert.equal(f.state.captures, 1);
});

for (const [label, session] of [
  ['account switch', scopeB],
  ['token renewal', renewedScope],
  ['sign-out', null],
]) {
  for (const operation of ['save', 'status', 'remove']) {
    test(`stale ${operation} rejected after ${label}`, async () => {
      const f = fixture();
      f.state.session = session;

      await assert.rejects(
        f[operation](),
        /Session changed/
      );

      assert.equal(f.state.requests.length, 0);
      assert.equal(f.state.queries.length, 0);
    });
  }
}

test('account switch after creation prevents further mutations', async () => {
  const f = fixture({
    transitionAt: 'create_portfolio_project',
    nextSession: scopeB,
  });

  await assert.rejects(
    f.save({}, null),
    error =>
      error.name === 'PartialProjectSaveError' &&
      /Some changes were saved/.test(error.message)
  );

  assert.deepEqual(names(f), [
    'create_portfolio_project',
  ]);
});

test('token renewal after update prevents publication', async () => {
  const f = fixture({
    transitionAt: 'update_portfolio_project',
    nextSession: renewedScope,
  });

  await assert.rejects(
    f.save({}, null),
    error => error.name === 'PartialProjectSaveError'
  );

  assert.deepEqual(names(f), [
    'create_portfolio_project',
    'update_portfolio_project',
  ]);
});

test('sign-out after privacy transition prevents editing', async () => {
  const f = fixture({
    transitionAt: 'set_portfolio_project_status',
  });

  await assert.rejects(
    f.save({ status: 'draft' }),
    error => error.name === 'PartialProjectSaveError'
  );

  assert.deepEqual(names(f), [
    'set_portfolio_project_status',
  ]);
});

test('uncertain creation outcome requires reload', async () => {
  const f = fixture({
    throwAt: 'create_portfolio_project',
  });

  await assert.rejects(
    f.save({}, null),
    error =>
      error.name === 'PartialProjectSaveError' &&
      /outcome could not be confirmed/.test(error.message)
  );

  assert.equal(f.state.requests.length, 1);
});

test('invalid returned project ID prevents further requests', async () => {
  const f = fixture({ invalidProjectId: true });

  await assert.rejects(
    f.save({}, null),
    error => error.name === 'PartialProjectSaveError'
  );

  assert.equal(f.state.requests.length, 1);
});

test('failed update after creation reports partial save', async () => {
  const f = fixture({
    errorAt: 'update_portfolio_project',
  });

  await assert.rejects(
    f.save({}, null),
    error =>
      error.name === 'PartialProjectSaveError' &&
      /Some changes were saved/.test(error.message)
  );

  assert.equal(f.state.requests.length, 2);
});

test('failed privacy transition prevents editing', async () => {
  const f = fixture({
    errorAt: 'set_portfolio_project_status',
  });

  await assert.rejects(
    f.save({ status: 'draft' }),
    /Database rejected mutation/
  );

  assert.equal(f.state.requests.length, 1);
});

test('project deletion uses initiating token and version', async () => {
  const f = fixture();
  await f.remove();

  assert.equal(f.state.queries.length, 1);
  assert.equal(f.state.queries[0].token, 'token-a');
  assert.equal(f.state.queries[0].table, 'portfolio_media');
  assert.equal(f.state.queries[0].column, 'project_id');
  assert.equal(f.state.queries[0].value, 'project-a');

  assert.deepEqual(names(f), [
    'delete_portfolio_project',
  ]);

  assert.equal(f.state.requests[0].token, 'token-a');
  assert.equal(
    f.state.requests[0].args.p_expected_version,
    4
  );
});

test('project containing media cannot be deleted', async () => {
  const f = fixture({ mediaCount: 1 });

  await assert.rejects(
    f.remove(),
    /Remove all project images/
  );

  assert.equal(f.state.requests.length, 0);
});

test('failed media count prevents project deletion', async () => {
  const f = fixture({ countError: true });

  await assert.rejects(
    f.remove(),
    /Media count failed/
  );

  assert.equal(f.state.requests.length, 0);
});

test('account switch during media count prevents deletion', async () => {
  const f = fixture({
    transitionAt: 'media-count',
    nextSession: scopeB,
  });

  await assert.rejects(
    f.remove(),
    /Session changed/
  );

  assert.equal(f.state.requests.length, 0);
});

test('account switch during deletion requires verification', async () => {
  const f = fixture({
    transitionAt: 'delete_portfolio_project',
    nextSession: scopeB,
  });

  await assert.rejects(
    f.remove(),
    /verify the deletion outcome/
  );

  assert.equal(f.state.requests.length, 1);
  assert.equal(f.state.requests[0].token, 'token-a');
});

test('uncertain deletion outcome requires verification', async () => {
  const f = fixture({
    throwAt: 'delete_portfolio_project',
  });

  await assert.rejects(
    f.remove(),
    /verify the deletion outcome/
  );
});

test('token renewal during status change rejects result', async () => {
  const f = fixture({
    transitionAt: 'set_portfolio_project_status',
    nextSession: renewedScope,
  });

  await assert.rejects(
    f.status(),
    /Session changed/
  );

  assert.equal(f.state.requests.length, 1);
  assert.equal(f.state.requests[0].token, 'token-a');
});
