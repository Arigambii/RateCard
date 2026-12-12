import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(
  new URL('../apps/mobile/package.json', import.meta.url)
);

const ts = require('typescript');

const compiled = ts.transpileModule(
  fs.readFileSync(
    new URL(
      '../apps/mobile/src/lib/portfolioMedia.ts',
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

function fixture(options = {}) {
  const originalScope = Object.freeze({
    userId: 'account-a',
    accessToken: 'token-a',
  });

  const state = {
    session: originalScope,
    requests: [],
    uploads: [],
    removals: [],
    assertions: 0,
    captures: 0,
  };

  const path = 'identity-a/project-a/image.webp';

  function changeSession() {
    state.session = {
      userId: 'account-b',
      accessToken: 'token-b',
    };
  }

  async function assertSessionScope(scope) {
    state.assertions++;

    if (
      !state.session ||
      scope.userId !== state.session.userId ||
      scope.accessToken !== state.session.accessToken
    ) {
      throw new Error('Session changed during operation.');
    }
  }

  function createScopedSupabase(scope) {
    const token = scope.accessToken;

    return {
      from(table) {
        let columns = '';
        const filters = {};

        const query = {
          select(value) {
            columns = value;
            return query;
          },

          eq(key, value) {
            filters[key] = value;
            return query;
          },

          async maybeSingle() {
            state.requests.push({
              operation: 'reference-check',
              token,
              table,
              filters,
            });

            if (options.switchDuringReferenceCheck) {
              changeSession();
            }

            return {
              data: options.existingReference ?? null,
              error: options.verificationError ?? null,
            };
          },

          then(resolve, reject) {
            state.requests.push({
              operation: 'list',
              token,
              table,
              columns,
              filters,
            });

            if (options.switchDuringList) {
              changeSession();
            }

            return Promise.resolve({
              data: options.existing ?? [],
              error: options.listError ?? null,
            }).then(resolve, reject);
          },
        };

        return query;
      },

      async rpc(name, args) {
        state.requests.push({
          operation: name,
          token,
          args,
        });

        if (name === 'register_portfolio_media') {
          if (options.switchDuringRegistration) {
            changeSession();
          }

          if (options.registrationThrows) {
            throw new Error('Connection interrupted.');
          }

          return {
            data: options.invalidMediaId
              ? null
              : 'media-a',
            error: options.registrationError ?? null,
          };
        }

        if (name === 'remove_portfolio_media') {
          if (options.switchDuringRemoval) {
            changeSession();
          }

          return {
            data: options.removedPath ?? path,
            error: options.removalError ?? null,
          };
        }

        throw new Error(`Unexpected RPC: ${name}`);
      },
    };
  }

  const media = {
    MAX_PROJECT_IMAGES: 20,

    validateAltText(value) {
      if (value.length > 300) {
        throw new Error('Invalid alternative text.');
      }
    },

    validateCaption(value) {
      if (value.length > 1000) {
        throw new Error('Invalid caption.');
      }
    },

    createPortfolioPath() {
      return path;
    },

    async uploadMedia(scope, bucket, storagePath, image) {
      await assertSessionScope(scope);

      state.uploads.push({
        token: scope.accessToken,
        bucket,
        storagePath,
        image,
      });

      if (options.uploadError) {
        throw options.uploadError;
      }

      if (options.switchDuringUpload) {
        changeSession();
      }

      if (options.signOutDuringUpload) {
        state.session = null;
      }

      if (options.renewDuringUpload) {
        state.session = {
          userId: 'account-a',
          accessToken: 'token-renewed',
        };
      }
    },

    async removeStorageObject(scope, bucket, storagePath) {
      await assertSessionScope(scope);

      state.removals.push({
        token: scope.accessToken,
        bucket,
        storagePath,
      });

      if (options.storageRemovalError) {
        throw options.storageRemovalError;
      }
    },

    getMediaError(error) {
      return error?.message ?? String(error);
    },
  };

  const exports = {};

  vm.runInNewContext(compiled, {
    exports,

    require(name) {
      if (name === './supabase') {
        return {
          supabase: {
            from() {
              throw new Error('Shared client query prohibited.');
            },
            rpc() {
              throw new Error('Shared client mutation prohibited.');
            },
          },
        };
      }

      if (name === './sessionScope') {
        return {
          async captureSessionScope() {
            state.captures++;

            if (!state.session) {
              throw new Error('Authentication required.');
            }

            return Object.freeze({
              ...state.session,
            });
          },

          assertSessionScope,
          createScopedSupabase,
        };
      }

      if (name === './media') {
        return media;
      }

      throw new Error(`Unexpected dependency: ${name}`);
    },
  });

  const image = {
    fileName: 'image.webp',
    extension: 'webp',
    contentType: 'image/webp',
    size: 120000,
    bytes: new ArrayBuffer(120000),
  };

  const item = {
    id: 'media-a',
    identity_id: 'identity-a',
    project_id: 'project-a',
    storage_path: path,
  };

  return {
    state,
    image,
    item,

    add(
      altText = 'Description',
      caption = 'Caption',
      expectedScope
    ) {
      return exports.addPortfolioImage(
        'identity-a',
        'project-a',
        image,
        altText,
        caption,
        expectedScope
      );
    },

    remove(record = item, expectedScope) {
      return exports.removePortfolioImage(
        record,
        expectedScope
      );
    },
  };
}

test('successful upload and registration use initiating token', async () => {
  const f = fixture();

  assert.equal(await f.add(), 'media-a');
  assert.equal(f.state.uploads.length, 1);
  assert.equal(f.state.uploads[0].token, 'token-a');
  assert.equal(f.state.captures, 1);

  assert.ok(
    f.state.requests.every(r => r.token === 'token-a')
  );
});

test('registration receives correct metadata', async () => {
  const f = fixture();

  await f.add(' Description ', ' Caption ');

  const request = f.state.requests.find(
    r => r.operation === 'register_portfolio_media'
  );

  assert.equal(request.args.p_project_id, 'project-a');
  assert.equal(request.args.p_alt_text, 'Description');
  assert.equal(request.args.p_caption, 'Caption');
  assert.equal(request.args.p_sort_order, 0);
  assert.equal(
    request.args.p_storage_path,
    'identity-a/project-a/image.webp'
  );
});

test('existing sort order is preserved', async () => {
  const f = fixture({
    existing: [
      { sort_order: 0 },
      { sort_order: 7 },
    ],
  });

  await f.add();

  const request = f.state.requests.find(
    r => r.operation === 'register_portfolio_media'
  );

  assert.equal(request.args.p_sort_order, 8);
});

test('project image limit prevents upload', async () => {
  const f = fixture({
    existing: Array.from(
      { length: 20 },
      (_, sort_order) => ({ sort_order })
    ),
  });

  await assert.rejects(f.add(), /maximum of 20/);
  assert.equal(f.state.uploads.length, 0);
});

test('invalid caption prevents requests', async () => {
  const f = fixture();

  await assert.rejects(
    f.add('', 'x'.repeat(1001)),
    /Invalid caption/
  );

  assert.equal(f.state.requests.length, 0);
  assert.equal(f.state.uploads.length, 0);
});

test('signed-out user cannot initiate upload', async () => {
  const f = fixture();
  f.state.session = null;

  await assert.rejects(f.add(), /Authentication required/);
  assert.equal(f.state.requests.length, 0);
});

test('account switch during list prevents upload', async () => {
  const f = fixture({ switchDuringList: true });

  await assert.rejects(f.add(), /Session changed/);
  assert.equal(f.state.uploads.length, 0);
});

for (const scenario of [
  'switchDuringUpload',
  'signOutDuringUpload',
  'renewDuringUpload',
]) {
  test(`${scenario} prevents registration and cleanup`, async () => {
    const f = fixture({ [scenario]: true });

    await assert.rejects(f.add(), /Session changed/);

    assert.equal(f.state.uploads.length, 1);
    assert.equal(f.state.removals.length, 0);

    assert.equal(
      f.state.requests.some(
        r => r.operation === 'register_portfolio_media'
      ),
      false
    );
  });
}

test('failed upload prevents registration', async () => {
  const f = fixture({
    uploadError: new Error('Upload failed'),
  });

  await assert.rejects(f.add(), /Upload failed/);

  assert.equal(
    f.state.requests.some(
      r => r.operation === 'register_portfolio_media'
    ),
    false
  );
});

test('registration error retains storage object', async () => {
  const f = fixture({
    registrationError: new Error('Registration failed'),
  });

  await assert.rejects(
    f.add(),
    /storage object was retained/
  );

  assert.equal(f.state.removals.length, 0);
});

test('interrupted registration retains storage object', async () => {
  const f = fixture({ registrationThrows: true });

  await assert.rejects(
    f.add(),
    /Registration could not be confirmed/
  );

  assert.equal(f.state.removals.length, 0);
});

test('invalid registration response retains storage object', async () => {
  const f = fixture({ invalidMediaId: true });

  await assert.rejects(
    f.add(),
    /media ID could not be verified/
  );

  assert.equal(f.state.removals.length, 0);
});

test('account switch during registration suppresses success', async () => {
  const f = fixture({
    switchDuringRegistration: true,
  });

  await assert.rejects(f.add(), /Session changed/);
  assert.equal(f.state.removals.length, 0);
});

test('successful removal uses initiating token', async () => {
  const f = fixture();

  await f.remove();

  assert.equal(f.state.removals.length, 1);
  assert.equal(f.state.removals[0].token, 'token-a');

  assert.ok(
    f.state.requests.every(r => r.token === 'token-a')
  );
});

test('invalid media reference prevents removal RPC', async () => {
  const f = fixture();

  await assert.rejects(
    f.remove({
      ...f.item,
      storage_path: 'other/project/image.webp',
    }),
    /Invalid portfolio media reference/
  );

  assert.equal(f.state.requests.length, 0);
});

test('unexpected returned path prevents storage deletion', async () => {
  const f = fixture({
    removedPath: 'other/project/image.webp',
  });

  await assert.rejects(
    f.remove(),
    /storage path could not be verified/
  );

  assert.equal(f.state.removals.length, 0);
});

test('existing database reference prevents storage deletion', async () => {
  const f = fixture({
    existingReference: { id: 'media-b' },
  });

  await assert.rejects(f.remove(), /still referenced/);
  assert.equal(f.state.removals.length, 0);
});

test('failed reference verification prevents storage deletion', async () => {
  const f = fixture({
    verificationError: new Error('Verification failed'),
  });

  await assert.rejects(f.remove(), /Verification failed/);
  assert.equal(f.state.removals.length, 0);
});

test('account switch during removal prevents storage deletion', async () => {
  const f = fixture({
    switchDuringRemoval: true,
  });

  await assert.rejects(f.remove(), /Session changed/);
  assert.equal(f.state.removals.length, 0);
});

test('account switch during reference check prevents deletion', async () => {
  const f = fixture({
    switchDuringReferenceCheck: true,
  });

  await assert.rejects(f.remove(), /Session changed/);
  assert.equal(f.state.removals.length, 0);
});

test('storage deletion failure reports partial completion', async () => {
  const f = fixture({
    storageRemovalError: new Error('Storage unavailable'),
  });

  await assert.rejects(
    f.remove(),
    /database reference was removed/
  );
});

test('failed removal RPC prevents storage deletion', async () => {
  const f = fixture({
    removalError: new Error('Access denied'),
  });

  await assert.rejects(f.remove(), /Access denied/);
  assert.equal(f.state.removals.length, 0);
});

const explicitScope = Object.freeze({
  userId: 'account-a',
  accessToken: 'token-a',
});

test('explicit scope uses initiating account without recapture', async () => {
  const f = fixture();

  assert.equal(
    await f.add('', '', explicitScope),
    'media-a'
  );

  assert.equal(f.state.captures, 0);
  assert.equal(f.state.uploads.length, 1);

  assert.ok(
    f.state.requests.every(
      request => request.token === 'token-a'
    )
  );
});

test('explicit scope rejects stale account before upload', async () => {
  const f = fixture();

  f.state.session = {
    userId: 'account-b',
    accessToken: 'token-b',
  };

  await assert.rejects(
    f.add('', '', explicitScope),
    /Session changed/
  );

  assert.equal(f.state.captures, 0);
  assert.equal(f.state.requests.length, 0);
  assert.equal(f.state.uploads.length, 0);
});

test('explicit scope rejects renewed token before upload', async () => {
  const f = fixture();

  f.state.session = {
    userId: 'account-a',
    accessToken: 'token-renewed',
  };

  await assert.rejects(
    f.add('', '', explicitScope),
    /Session changed/
  );

  assert.equal(f.state.requests.length, 0);
  assert.equal(f.state.uploads.length, 0);
});

test('explicit scope rejects signed-out upload', async () => {
  const f = fixture();
  f.state.session = null;

  await assert.rejects(
    f.add('', '', explicitScope),
    /Session changed/
  );

  assert.equal(f.state.requests.length, 0);
  assert.equal(f.state.uploads.length, 0);
});

test('explicit removal scope uses initiating token', async () => {
  const f = fixture();

  await f.remove(f.item, explicitScope);

  assert.equal(f.state.captures, 0);
  assert.equal(f.state.removals.length, 1);
  assert.equal(f.state.removals[0].token, 'token-a');

  assert.ok(
    f.state.requests.every(
      request => request.token === 'token-a'
    )
  );
});

test('explicit removal rejects stale account', async () => {
  const f = fixture();

  f.state.session = {
    userId: 'account-b',
    accessToken: 'token-b',
  };

  await assert.rejects(
    f.remove(f.item, explicitScope),
    /Session changed/
  );

  assert.equal(f.state.requests.length, 0);
  assert.equal(f.state.removals.length, 0);
});

test('explicit removal rejects renewed token', async () => {
  const f = fixture();

  f.state.session = {
    userId: 'account-a',
    accessToken: 'token-renewed',
  };

  await assert.rejects(
    f.remove(f.item, explicitScope),
    /Session changed/
  );

  assert.equal(f.state.requests.length, 0);
  assert.equal(f.state.removals.length, 0);
});

test('explicit removal rejects signed-out session', async () => {
  const f = fixture();
  f.state.session = null;

  await assert.rejects(
    f.remove(f.item, explicitScope),
    /Session changed/
  );

  assert.equal(f.state.requests.length, 0);
  assert.equal(f.state.removals.length, 0);
});

test('explicit scope prevents registration after account switch', async () => {
  const f = fixture({
    switchDuringUpload: true,
  });

  await assert.rejects(
    f.add('', '', explicitScope),
    /Session changed/
  );

  assert.equal(f.state.captures, 0);
  assert.equal(f.state.uploads.length, 1);
  assert.equal(f.state.removals.length, 0);

  assert.equal(
    f.state.requests.some(
      request =>
        request.operation === 'register_portfolio_media'
    ),
    false
  );
});

test('explicit scope prevents storage deletion after account switch', async () => {
  const f = fixture({
    switchDuringRemoval: true,
  });

  await assert.rejects(
    f.remove(f.item, explicitScope),
    /Session changed/
  );

  assert.equal(f.state.captures, 0);
  assert.equal(f.state.removals.length, 0);
});
