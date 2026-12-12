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
    '../apps/mobile/src/lib/imageOptimiser.ts',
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

function imageBytes(type, size) {
  const bytes = new Uint8Array(size);

  const signatures = {
    jpeg: [255, 216, 255],
    png: [137, 80, 78, 71, 13, 10, 26, 10],
    webp: [
      82, 73, 70, 70, 0, 0, 0, 0,
      87, 69, 66, 80,
    ],
  };

  if (signatures[type]) {
    bytes.set(signatures[type]);
  }

  return bytes.buffer;
}

function fixture(options = {}) {
  const originalUri = 'file:///original.jpg';
  const outputUri = 'file:///optimised.webp';

  const original = imageBytes(
    options.originalType ?? 'jpeg',
    options.originalSize ?? 2000000
  );

  const output = imageBytes(
    options.outputType ?? 'webp',
    options.outputSize ?? 150000
  );

  const state = {
    manipulations: 0,
    saves: 0,
    contextReleases: 0,
    imageReleases: 0,
    deleted: [],
    reads: [],
    loadOptions: null,
    saveOptions: null,
  };

  class MockFile {
    constructor(uri) {
      this.uri = uri;
    }

    get size() {
      if (this.uri === originalUri) {
        return options.reportedSize ?? original.byteLength;
      }

      return output.byteLength;
    }

    async arrayBuffer() {
      state.reads.push(this.uri);

      return this.uri === originalUri
        ? original
        : output;
    }

    delete() {
      state.deleted.push(this.uri);

      if (options.cleanupFailure) {
        throw new Error('Cleanup failed');
      }
    }
  }

  const manipulator = {
    manipulate(uri, loadOptions) {
      state.manipulations++;
      state.loadOptions = loadOptions;

      return {
        async renderAsync() {
          if (options.renderFailure) {
            throw new Error('Render failed');
          }

          const width =
            options.renderWidth ?? loadOptions.maxWidth;

          const height =
            options.renderHeight ?? loadOptions.maxHeight;

          return {
            width,
            height,

            async saveAsync(saveOptions) {
              state.saves++;
              state.saveOptions = saveOptions;

              if (options.encoderFailure) {
                throw new Error('Encoder failed');
              }

              return {
                uri: options.savedUri ?? outputUri,
                width: options.savedWidth ?? width,
                height: options.savedHeight ?? height,
              };
            },

            release() {
              state.imageReleases++;
            },
          };
        },

        release() {
          state.contextReleases++;
        },
      };
    },
  };

  const exports = {};

  vm.runInNewContext(compiled, {
    exports,
    Uint8Array,
    ArrayBuffer,
    require(name) {
      switch (name) {
        case 'expo-image-manipulator':
          return {
            ImageManipulator: manipulator,
            SaveFormat: {
              WEBP: 'webp',
            },
          };

        case 'expo-file-system':
          return { File: MockFile };

        case 'react-native':
          return {
            Platform: {
              OS: options.platform ?? 'android',
            },
          };

        default:
          throw new Error(`Unexpected dependency: ${name}`);
      }
    },
  });

  const input = {
    uri: options.inputUri ?? originalUri,
    fileName: 'original.jpg',
    width: options.width ?? 4000,
    height: options.height ?? 3000,
  };

  return {
    api: exports,
    state,
    input,
    run(purpose = 'portfolio') {
      return exports.optimiseNativeImage(input, purpose);
    },
  };
}

test('landscape dimensions preserve aspect ratio', () => {
  const { api } = fixture();

  const result = api.calculateImageDimensions(
    4000, 3000, 1920
  );

  assert.equal(result.width, 1920);
  assert.equal(result.height, 1440);
});

test('portrait dimensions preserve aspect ratio', () => {
  const { api } = fixture();

  const result = api.calculateImageDimensions(
    3000, 4000, 1920
  );

  assert.equal(result.width, 1440);
  assert.equal(result.height, 1920);
});

test('small images are never enlarged', () => {
  const { api } = fixture();

  const result = api.calculateImageDimensions(
    400, 300, 1024
  );

  assert.equal(result.width, 400);
  assert.equal(result.height, 300);
});

test('invalid dimensions are rejected', () => {
  const { api } = fixture();

  for (const value of [0, -1, NaN, Infinity, 1.5]) {
    assert.throws(() => {
      api.calculateImageDimensions(value, 100, 1024);
    });
  }
});

for (const [purpose, edge, quality] of [
  ['avatar', 1024, 0.95],
  ['cover', 1920, 0.92],
  ['studio', 1920, 0.92],
  ['portfolio', 2560, 0.95],
]) {
  test(`${purpose} uses approved quality profile`, async () => {
    const f = fixture();
    const result = await f.run(purpose);

    assert.equal(result.optimised, true);
    assert.equal(result.width, edge);
    assert.equal(f.state.loadOptions.maxWidth, edge);
    assert.equal(f.state.saveOptions.compress, quality);
    assert.equal(f.state.saveOptions.format, 'webp');
    assert.equal(f.state.saveOptions.base64, false);
  });
}

test('JPEG is converted to verified WebP', async () => {
  const f = fixture();
  const result = await f.run();

  assert.equal(result.contentType, 'image/webp');
  assert.equal(result.extension, 'webp');
  assert.equal(result.fileName, 'original.webp');
  assert.equal(result.originalBytes, 2000000);
  assert.equal(result.outputBytes, 150000);
  assert.equal(result.bytes.byteLength, 150000);
});

test('iOS follows the native optimisation path', async () => {
  const f = fixture({ platform: 'ios' });

  assert.equal((await f.run()).optimised, true);
});

for (const type of ['png', 'webp']) {
  test(`${type} original is preserved`, async () => {
    const f = fixture({ originalType: type });
    const result = await f.run();

    assert.equal(result.optimised, false);
    assert.equal(result.contentType, `image/${type}`);
    assert.equal(f.state.manipulations, 0);
    assert.equal(result.outputBytes, result.originalBytes);
  });
}

test('small compliant JPEG bypasses encoding', async () => {
  const f = fixture({
    width: 800,
    height: 600,
    originalSize: 200000,
  });

  assert.equal((await f.run()).optimised, false);
  assert.equal(f.state.manipulations, 0);
});

test('insufficient savings preserve original', async () => {
  const f = fixture({ outputSize: 1800000 });

  assert.equal((await f.run()).optimised, false);
});

test('exactly 15 percent savings preserve original', async () => {
  const f = fixture({ outputSize: 1700000 });

  assert.equal((await f.run()).optimised, false);
});

test('greater than 15 percent savings accepted', async () => {
  const f = fixture({ outputSize: 1680000 });

  assert.equal((await f.run()).optimised, true);
});

test('larger encoded output preserves original', async () => {
  const f = fixture({ outputSize: 2500000 });

  assert.equal((await f.run()).optimised, false);
});

test('incorrect encoder MIME preserves original', async () => {
  const f = fixture({ outputType: 'jpeg' });

  assert.equal((await f.run()).optimised, false);
  assert.equal(f.state.deleted.length, 1);
});

test('encoder failure preserves original', async () => {
  const f = fixture({ encoderFailure: true });

  assert.equal((await f.run()).optimised, false);
  assert.equal(f.state.contextReleases, 1);
  assert.equal(f.state.imageReleases, 1);
});

test('render failure releases native context', async () => {
  const f = fixture({ renderFailure: true });

  assert.equal((await f.run()).optimised, false);
  assert.equal(f.state.contextReleases, 1);
  assert.equal(f.state.imageReleases, 0);
});

test('oversized rendered image is rejected', async () => {
  const f = fixture({ renderWidth: 4000 });

  assert.equal((await f.run()).optimised, false);
  assert.equal(f.state.saves, 0);
});

test('inconsistent saved dimensions are rejected', async () => {
  const f = fixture({ savedWidth: 100 });

  assert.equal((await f.run()).optimised, false);
  assert.equal(f.state.deleted.length, 1);
});

test('original file is never deleted', async () => {
  const f = fixture({
    savedUri: 'file:///original.jpg',
  });

  assert.equal((await f.run()).optimised, false);
  assert.equal(f.state.deleted.length, 0);
});

test('successful optimisation releases all resources', async () => {
  const f = fixture();

  assert.equal((await f.run()).optimised, true);
  assert.equal(f.state.contextReleases, 1);
  assert.equal(f.state.imageReleases, 1);
  assert.deepEqual(
    f.state.deleted,
    ['file:///optimised.webp']
  );
});

test('cleanup failure does not discard valid output', async () => {
  const f = fixture({ cleanupFailure: true });

  assert.equal((await f.run()).optimised, true);
});

test('unsupported input format is rejected', async () => {
  const f = fixture({ originalType: 'unknown' });

  await assert.rejects(f.run(), /Only JPEG/);
  assert.equal(f.state.manipulations, 0);
});

test('oversized input rejected before binary allocation', async () => {
  const f = fixture({
    reportedSize: 11 * 1024 * 1024,
  });

  await assert.rejects(f.run(), /10 MiB/);
  assert.equal(f.state.reads.length, 0);
});

test('empty input is rejected', async () => {
  const f = fixture({ reportedSize: 0 });

  await assert.rejects(f.run(), /Invalid image size/);
});

test('inconsistent input size is rejected', async () => {
  const f = fixture({ reportedSize: 100 });

  await assert.rejects(f.run(), /size validation failed/);
});

test('pixel limit enforced before reading file', async () => {
  const f = fixture({
    width: 8000,
    height: 8000,
  });

  await assert.rejects(f.run(), /dimensions exceed/);
  assert.equal(f.state.reads.length, 0);
});

test('remote image URI is rejected', async () => {
  const f = fixture({
    inputUri: 'https://example.com/image.jpg',
  });

  await assert.rejects(f.run(), /local image file/);
});

test('unsupported platform is rejected', async () => {
  const f = fixture({ platform: 'web' });

  await assert.rejects(f.run(), /iOS or Android/);
});

test('invalid image purpose is rejected', async () => {
  const f = fixture();

  await assert.rejects(f.run('invalid'), /Invalid image purpose/);
  await assert.rejects(f.run('toString'), /Invalid image purpose/);
});
