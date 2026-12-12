import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(
  new URL('../apps/web/package.json', import.meta.url),
);

const ts = require('typescript');

const source = fs.readFileSync(
  new URL('../apps/web/src/lib/studioMedia.ts', import.meta.url),
  'utf8',
);

const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;

const input = {
  body: 'Test Studio post',
  postType: 'general',
  audience: 'public',
};

function makeFile(
  name = 'photo.jpg',
  type = 'image/jpeg',
  size = 2_000_000,
) {
  return new File(
    [new Uint8Array(size)],
    name,
    { type },
  );
}

function fixture(options = {}) {
  const state = {
    events: [],
    requests: [],
    uploads: [],
    optimisations: [],
    tokens: [],
    progress: [],
    session: {
      user: { id: 'account-a' },
      access_token: 'token-a',
    },
    version: options.existing?.version ?? 0,
    mediaCount: 0,
  };

  const exports = {};

  function changeSession() {
    state.session = {
      user: { id: 'account-b' },
      access_token: 'token-b',
    };
  }

  const client = {
    async rpc(name, args) {
      state.events.push(name);
      state.requests.push({ name, args });

      if (options.rpcFailure === name) {
        return {
          data: null,
          error: new Error(`Failed: ${name}`),
        };
      }

      if (options.rpcHook) {
        await options.rpcHook(name, state);
      }

      if (name === 'get_my_studio_media') {
        return {
          data: options.existingMedia ?? [],
          error: null,
        };
      }

      if (name === 'save_studio_post') {
        return {
          data: {
            id: 'post-a',
            status: 'draft',
            version: ++state.version,
          },
          error: null,
        };
      }

      if (name === 'reserve_studio_media') {
        const id = `media-${++state.mediaCount}`;

        return {
          data: {
            media: {
              id,
              storage_path: `identity-a/post-a/${id}`,
            },
            post_version: ++state.version,
          },
          error: null,
        };
      }

      if (name === 'finalize_studio_media') {
        return {
          data: {
            media: { id: args.p_media_id },
            post_version: ++state.version,
          },
          error: null,
        };
      }

      if (name === 'remove_studio_media') {
        return {
          data: {
            post_version: ++state.version,
          },
          error: null,
        };
      }

      if (name === 'set_studio_post_status') {
        return {
          data: {
            id: 'post-a',
            status: args.p_status,
            version: ++state.version,
          },
          error: null,
        };
      }

      throw new Error(`Unexpected RPC: ${name}`);
    },

    storage: {
      from(bucket) {
        assert.equal(bucket, 'studio-media');

        return {
          async upload(path, file, settings) {
            state.events.push('upload');
            state.uploads.push({
              path,
              file,
              settings,
            });

            if (options.switchDuringUpload) {
              changeSession();
            }

            return {
              error: options.uploadFailure
                ? new Error('Upload failed.')
                : null,
            };
          },
        };
      },
    },
  };

  const modules = {
    './supabase': {
      supabase: {
        auth: {
          async getSession() {
            return {
              data: { session: state.session },
              error: null,
            };
          },
        },

        rpc() {
          throw new Error('Shared RPC must not be used.');
        },

        storage: {
          from() {
            throw new Error('Shared storage must not be used.');
          },
        },
      },

      createBoundSupabase(token) {
        state.tokens.push(token);
        return client;
      },
    },

    './imageOptimiser': {
      async optimiseImage(file, purpose) {
        state.events.push('optimise');
        state.optimisations.push({ file, purpose });

        if (options.optimisationFailure) {
          throw new Error('Image decode failed.');
        }

        if (options.switchDuringOptimisation) {
          changeSession();
        }

        if (options.renewDuringOptimisation) {
          state.session = {
            user: { id: 'account-a' },
            access_token: 'token-renewed',
          };
        }

        return {
          file: options.preserveImage
            ? file
            : makeFile(
                file.name.replace(/\.[^.]+$/, '.webp'),
                'image/webp',
                120_000,
              ),
        };
      },
    },

    './publicMediaResolver': {
      async assertMediaSession(expected) {
        if (
          expected?.user.id !== state.session?.user.id ||
          expected?.access_token !== state.session?.access_token
        ) {
          throw new Error('Session changed.');
        }
      },

      async resolvePublicMediaUrls() {
        throw new Error('Unexpected media signing.');
      },
    },
  };

  vm.runInNewContext(compiled, {
    exports,
    File,
    Blob,
    require(name) {
      if (!(name in modules)) {
        throw new Error(`Unexpected module: ${name}`);
      }

      return modules[name];
    },
  });

  function save(
    attachments = [{ file: makeFile() }],
    publish = true,
    postInput = input,
  ) {
    return exports.saveMediaPost(
      postInput,
      attachments,
      publish,
      progress => state.progress.push(progress),
      options.existing,
    );
  }

  function requests(name) {
    return state.requests.filter(
      request => request.name === name,
    );
  }

  return {
    ...exports,
    state,
    save,
    requests,
  };
}

test('all images are optimised before draft creation', async () => {
  const f = fixture();

  await f.save([
    { file: makeFile('one.jpg') },
    { file: makeFile('two.png', 'image/png') },
  ]);

  assert.deepEqual(
    f.state.events.slice(0, 3),
    ['optimise', 'optimise', 'save_studio_post'],
  );

  assert.equal(f.state.optimisations.length, 2);

  for (const item of f.state.optimisations) {
    assert.equal(item.purpose, 'studio');
  }
});

test('reservation uses optimised filename MIME and bytes', async () => {
  const f = fixture();
  await f.save();

  const { args } = f.requests('reserve_studio_media')[0];

  assert.equal(args.p_filename, 'photo.webp');
  assert.equal(args.p_mime_type, 'image/webp');
  assert.equal(args.p_byte_size, 120_000);
});

test('uploaded file matches reserved metadata', async () => {
  const f = fixture();
  await f.save();

  const { args } = f.requests('reserve_studio_media')[0];
  const upload = f.state.uploads[0];

  assert.equal(upload.file.name, args.p_filename);
  assert.equal(upload.file.type, args.p_mime_type);
  assert.equal(upload.file.size, args.p_byte_size);
  assert.equal(upload.settings.contentType, args.p_mime_type);
  assert.equal(upload.settings.upsert, false);
});

test('audio passes through without image optimisation', async () => {
  const f = fixture();
  const file = makeFile('voice.mp3', 'audio/mpeg');

  await f.save([{ file }]);

  assert.equal(f.state.optimisations.length, 0);
  assert.equal(f.state.uploads[0].file, file);
});

test('video passes through without image optimisation', async () => {
  const f = fixture();
  const file = makeFile('video.mp4', 'video/mp4');

  await f.save([{ file }]);

  assert.equal(f.state.optimisations.length, 0);
  assert.equal(f.state.uploads[0].file, file);
});

test('optimiser fallback preserves original file', async () => {
  const f = fixture({ preserveImage: true });
  const file = makeFile();

  await f.save([{ file }]);

  assert.equal(f.state.uploads[0].file, file);

  const { args } = f.requests('reserve_studio_media')[0];

  assert.equal(args.p_filename, file.name);
  assert.equal(args.p_mime_type, file.type);
  assert.equal(args.p_byte_size, file.size);
});

test('mixed attachment ordering and alt text are preserved', async () => {
  const f = fixture();

  await f.save([
    { file: makeFile('first.jpg'), altText: 'First image' },
    { file: makeFile('voice.mp3', 'audio/mpeg') },
    { file: makeFile('last.png', 'image/png'), altText: 'Last image' },
  ]);

  const reservations = f.requests('reserve_studio_media');

  assert.deepEqual(
    reservations.map(r => r.args.p_sort_order),
    [0, 1, 2],
  );

  assert.deepEqual(
    reservations.map(r => r.args.p_alt_text),
    ['First image', null, 'Last image'],
  );

  assert.deepEqual(
    reservations.map(r => r.args.p_filename),
    ['first.webp', 'voice.mp3', 'last.webp'],
  );
});

test('existing draft attachment order is preserved', async () => {
  const f = fixture({
    existing: {
      id: 'post-a',
      status: 'draft',
      version: 7,
    },
    existingMedia: [
      { sort_order: 0 },
      { sort_order: 4 },
    ],
  });

  await f.save(undefined, false);

  const save = f.requests('save_studio_post')[0].args;
  const reserve = f.requests('reserve_studio_media')[0].args;

  assert.equal(save.p_post_id, 'post-a');
  assert.equal(save.p_expected_version, 7);
  assert.equal(reserve.p_sort_order, 5);
});

test('all upload operations use the initiating bound client', async () => {
  const f = fixture();
  await f.save();

  assert.deepEqual(f.state.tokens, ['token-a']);
  assert.equal(f.state.uploads.length, 1);
  assert.equal(f.requests('set_studio_post_status').length, 1);
});

test('optimisation failure causes no database mutations', async () => {
  const f = fixture({ optimisationFailure: true });

  await assert.rejects(f.save(), /Image decode failed/);

  assert.equal(f.state.requests.length, 0);
  assert.equal(f.state.uploads.length, 0);
});

test('account switch during optimisation prevents mutations', async () => {
  const f = fixture({ switchDuringOptimisation: true });

  await assert.rejects(f.save(), /Session changed/);

  assert.equal(f.state.requests.length, 0);
  assert.equal(f.state.uploads.length, 0);
});

test('token renewal during optimisation prevents mutations', async () => {
  const f = fixture({ renewDuringOptimisation: true });

  await assert.rejects(f.save(), /Session changed/);

  assert.equal(f.state.requests.length, 0);
});

test('account switch during upload prevents finalisation and cleanup', async () => {
  const f = fixture({ switchDuringUpload: true });

  await assert.rejects(f.save(), error => {
    assert.equal(error.name, 'StudioUploadError');
    assert.equal(error.draft.id, 'post-a');
    return /Session changed/.test(error.message);
  });

  assert.equal(f.requests('finalize_studio_media').length, 0);
  assert.equal(f.requests('remove_studio_media').length, 0);
  assert.equal(f.requests('set_studio_post_status').length, 0);
});

test('failed upload triggers logical removal and draft recovery', async () => {
  const f = fixture({ uploadFailure: true });

  await assert.rejects(f.save(), error => {
    assert.equal(error.name, 'StudioUploadError');
    assert.equal(error.draft.status, 'draft');
    return /Upload failed/.test(error.message);
  });

  assert.equal(f.requests('remove_studio_media').length, 1);
  assert.equal(f.requests('finalize_studio_media').length, 0);
  assert.equal(f.requests('set_studio_post_status').length, 0);
});

test('failed finalisation prevents publication', async () => {
  const f = fixture({
    rpcFailure: 'finalize_studio_media',
  });

  await assert.rejects(f.save(), /Failed: finalize_studio_media/);

  assert.equal(f.requests('remove_studio_media').length, 1);
  assert.equal(f.requests('set_studio_post_status').length, 0);
});

test('publication occurs only after all attachments finalise', async () => {
  const f = fixture();

  const post = await f.save([
    { file: makeFile('one.jpg') },
    { file: makeFile('two.jpg') },
  ]);

  assert.equal(post.status, 'published');
  assert.equal(f.requests('finalize_studio_media').length, 2);

  assert.ok(
    f.state.events.indexOf('set_studio_post_status') >
    f.state.events.lastIndexOf('finalize_studio_media'),
  );
});

test('draft-only save never publishes', async () => {
  const f = fixture();
  const post = await f.save(undefined, false);

  assert.equal(post.status, 'draft');
  assert.equal(f.requests('set_studio_post_status').length, 0);
  assert.equal(f.requests('finalize_studio_media').length, 1);
});

test('draft version is propagated through every mutation', async () => {
  const f = fixture();
  await f.save();

  assert.equal(
    f.requests('reserve_studio_media')[0].args.p_expected_version,
    1,
  );

  assert.equal(
    f.requests('finalize_studio_media')[0].args.p_expected_version,
    2,
  );

  assert.equal(
    f.requests('set_studio_post_status')[0].args.p_expected_version,
    3,
  );
});

test('invalid attachment is rejected before optimisation', async () => {
  const f = fixture();

  await assert.rejects(
    f.save([{ file: makeFile('invalid.exe', 'application/octet-stream') }]),
    /Unsupported format/,
  );

  assert.equal(f.state.optimisations.length, 0);
  assert.equal(f.state.requests.length, 0);
});

test('progress reports optimisation upload finalisation and publication', async () => {
  const f = fixture();
  await f.save();

  assert.deepEqual(
    f.state.progress.map(item => item.stage),
    [
      'optimising',
      'reserving',
      'uploading',
      'finalizing',
      'complete',
      'publishing',
    ],
  );
});