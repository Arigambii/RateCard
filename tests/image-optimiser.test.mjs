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
  new URL(
    '../apps/web/src/lib/imageOptimiser.ts',
    import.meta.url,
  ),
  'utf8',
);

const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;

function fixture(options = {}) {
  const state = {
    decoded: 0,
    closed: 0,
    encoded: 0,
    quality: null,
    width: null,
    height: null,
  };

  const exports = {};

  const canvas = {
    width: 0,
    height: 0,

    getContext() {
      return {
        drawImage() {},
      };
    },

    toBlob(callback, type, quality) {
      state.encoded++;
      state.quality = quality;
      state.width = this.width;
      state.height = this.height;

      callback(
        options.encoderFailure
          ? null
          : new Blob(
              [new Uint8Array(
                options.outputBytes ?? 100_000
              )],
              {
                type: options.outputType ?? type,
              },
            ),
      );
    },
  };

  vm.runInNewContext(compiled, {
    exports,
    File,
    Blob,
    Uint8Array,
    DataView,

    createImageBitmap: async () => {
      state.decoded++;

      if (options.decodeFailure) {
        throw new Error('Decode failed.');
      }

      return {
        width: options.width ?? 4000,
        height: options.height ?? 3000,
        close() {
          state.closed++;
        },
      };
    },

    document: {
      createElement() {
        return canvas;
      },
    },
  });

  return {
    ...exports,
    state,
    canvas,
  };
}

function jpeg(size = 2_000_000) {
  return new File(
    [new Uint8Array(size)],
    'photo.jpg',
    { type: 'image/jpeg' },
  );
}

function pngChunk(type, data = Buffer.alloc(0)) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);

  return Buffer.concat([
    length,
    Buffer.from(type),
    data,
    Buffer.alloc(4),
  ]);
}

function png(animated = false) {
  return new File(
    [
      Buffer.from([
        137, 80, 78, 71, 13, 10, 26, 10,
      ]),
      ...(animated
        ? [pngChunk('acTL', Buffer.alloc(8))]
        : []),
      pngChunk('IEND'),
    ],
    'image.png',
    { type: 'image/png' },
  );
}

function webp(animated = false) {
  const chunk = Buffer.alloc(18);

  chunk.write('VP8X', 0);
  chunk.writeUInt32LE(10, 4);
  chunk[8] = animated ? 0x02 : 0;

  const header = Buffer.alloc(12);

  header.write('RIFF', 0);
  header.writeUInt32LE(4 + chunk.length, 4);
  header.write('WEBP', 8);

  return new File(
    [header, chunk],
    'image.webp',
    { type: 'image/webp' },
  );
}

test('landscape aspect ratio preserved', () => {
  const f = fixture();

  const result = f.calculateImageDimensions(
    4000, 3000, 1920,
  );

  assert.equal(result.width, 1920);
  assert.equal(result.height, 1440);
});

test('portrait aspect ratio preserved', () => {
  const f = fixture();

  const result = f.calculateImageDimensions(
    3000, 4000, 1920,
  );

  assert.equal(result.width, 1440);
  assert.equal(result.height, 1920);
});

test('small images never upscale', () => {
  const f = fixture();

  const result = f.calculateImageDimensions(
    320, 240, 1920,
  );

  assert.equal(result.width, 320);
  assert.equal(result.height, 240);
});

test('extreme aspect ratio remains nonzero', () => {
  const f = fixture();

  const result = f.calculateImageDimensions(
    12000, 1, 512,
  );

  assert.equal(result.width, 512);
  assert.equal(result.height, 1);
});

test('invalid dimensions rejected', () => {
  const f = fixture();

  for (const value of [0, -1, NaN, Infinity, 1.5]) {
    assert.throws(() =>
      f.calculateImageDimensions(value, 100, 512),
    );
  }
});

test('avatar uses quality 95 and edge 1024', async () => {
  const f = fixture();

  const result = await f.optimiseImage(
    jpeg(), 'avatar',
  );

  assert.equal(result.width, 1024);
  assert.equal(result.height, 768);
  assert.equal(f.state.quality, 0.95);
  assert.equal(result.optimised, true);
});

test('cover uses quality 92', async () => {
  const f = fixture();

  const result = await f.optimiseImage(
    jpeg(), 'cover',
  );

  assert.equal(result.width, 1920);
  assert.equal(f.state.quality, 0.92);
});

test('studio uses quality 92', async () => {
  const f = fixture();

  const result = await f.optimiseImage(
    jpeg(), 'studio',
  );

  assert.equal(result.width, 1920);
  assert.equal(f.state.quality, 0.92);
});

test('portfolio retains high resolution and quality', async () => {
  const f = fixture();

  const result = await f.optimiseImage(
    jpeg(), 'portfolio',
  );

  assert.equal(result.width, 2560);
  assert.equal(result.height, 1920);
  assert.equal(f.state.quality, 0.95);
});

test('output MIME and extension agree', async () => {
  const f = fixture();

  const result = await f.optimiseImage(
    jpeg(), 'studio',
  );

  assert.equal(result.file.type, 'image/webp');
  assert.equal(result.file.name, 'photo.webp');
  assert.equal(result.outputBytes, result.file.size);
});

test('small compliant JPEG remains original', async () => {
  const f = fixture({
    width: 400,
    height: 300,
  });

  const original = jpeg(100_000);

  const result = await f.optimiseImage(
    original, 'avatar',
  );

  assert.equal(result.file, original);
  assert.equal(f.state.encoded, 0);
});

test('insufficient savings preserve original', async () => {
  const f = fixture({
    outputBytes: 1_800_000,
  });

  const original = jpeg();

  const result = await f.optimiseImage(
    original, 'studio',
  );

  assert.equal(result.file, original);
  assert.equal(result.optimised, false);
});

test('larger encoded output is rejected', async () => {
  const f = fixture({
    outputBytes: 3_000_000,
  });

  const original = jpeg();

  const result = await f.optimiseImage(
    original, 'studio',
  );

  assert.equal(result.file, original);
});

test('encoder failure preserves original', async () => {
  const f = fixture({
    encoderFailure: true,
  });

  const original = jpeg();

  const result = await f.optimiseImage(
    original, 'studio',
  );

  assert.equal(result.file, original);
});

test('unexpected encoder MIME preserves original', async () => {
  const f = fixture({
    outputType: 'image/png',
  });

  const original = jpeg();

  const result = await f.optimiseImage(
    original, 'studio',
  );

  assert.equal(result.file, original);
});

test('animated PNG detected', async () => {
  const f = fixture();

  assert.equal(
    await f.isAnimatedImage(png(true)),
    true,
  );
});

test('static PNG detected', async () => {
  const f = fixture();

  assert.equal(
    await f.isAnimatedImage(png(false)),
    false,
  );
});

test('animated WebP detected', async () => {
  const f = fixture();

  assert.equal(
    await f.isAnimatedImage(webp(true)),
    true,
  );
});

test('static WebP detected', async () => {
  const f = fixture();

  assert.equal(
    await f.isAnimatedImage(webp(false)),
    false,
  );
});

test('animated PNG never flattened', async () => {
  const f = fixture();
  const original = png(true);

  const result = await f.optimiseImage(
    original, 'studio',
  );

  assert.equal(result.file, original);
  assert.equal(f.state.encoded, 0);
});

test('animated WebP never flattened', async () => {
  const f = fixture();
  const original = webp(true);

  const result = await f.optimiseImage(
    original, 'portfolio',
  );

  assert.equal(result.file, original);
  assert.equal(f.state.encoded, 0);
});

test('malformed PNG rejected', async () => {
  const f = fixture();

  const invalid = new File(
    ['invalid'],
    'invalid.png',
    { type: 'image/png' },
  );

  await assert.rejects(
    f.isAnimatedImage(invalid),
    /Invalid PNG header/,
  );
});

test('malformed WebP rejected', async () => {
  const f = fixture();

  const invalid = new File(
    ['invalid'],
    'invalid.webp',
    { type: 'image/webp' },
  );

  await assert.rejects(
    f.isAnimatedImage(invalid),
    /Invalid WebP header/,
  );
});

test('unsupported MIME rejected before decoding', async () => {
  const f = fixture();

  const invalid = new File(
    ['invalid'],
    'invalid.gif',
    { type: 'image/gif' },
  );

  await assert.rejects(
    f.optimiseImage(invalid, 'studio'),
    /Unsupported image format/,
  );

  assert.equal(f.state.decoded, 0);
});

test('oversized input rejected before decoding', async () => {
  const f = fixture();

  await assert.rejects(
    f.optimiseImage(
      jpeg(11 * 1024 * 1024),
      'studio',
    ),
    /Invalid image file size/,
  );

  assert.equal(f.state.decoded, 0);
});

test('excessive pixel count rejected', async () => {
  const f = fixture({
    width: 10000,
    height: 10000,
  });

  await assert.rejects(
    f.optimiseImage(jpeg(), 'studio'),
    /Image dimensions/,
  );

  assert.equal(f.state.closed, 1);
});

test('decode failure propagates', async () => {
  const f = fixture({
    decodeFailure: true,
  });

  await assert.rejects(
    f.optimiseImage(jpeg(), 'studio'),
    /Decode failed/,
  );

  assert.equal(f.state.encoded, 0);
});

test('bitmap and canvas released after processing', async () => {
  const f = fixture();

  await f.optimiseImage(jpeg(), 'studio');

  assert.equal(f.state.closed, 1);
  assert.equal(f.canvas.width, 0);
  assert.equal(f.canvas.height, 0);
});

test('bitmap released when original retained', async () => {
  const f = fixture({
    encoderFailure: true,
  });

  await f.optimiseImage(jpeg(), 'studio');

  assert.equal(f.state.closed, 1);
});


function largePng(animated = false) {
  return new File(
    [
      Buffer.from([
        137, 80, 78, 71, 13, 10, 26, 10,
      ]),
      ...(animated
        ? [pngChunk('acTL', Buffer.alloc(8))]
        : []),
      pngChunk('IDAT', Buffer.alloc(1_800_000)),
      pngChunk('IEND'),
    ],
    'large-image.png',
    { type: 'image/png' },
  );
}

test('large static PNG converts without resizing', async () => {
  const f = fixture({
    width: 2172,
    height: 724,
    outputBytes: 200_000,
  });

  const original = largePng();

  const result = await f.optimiseImage(
    original, 'portfolio',
  );

  assert.equal(result.optimised, true);
  assert.equal(result.width, 2172);
  assert.equal(result.height, 724);
  assert.equal(result.file.type, 'image/webp');
  assert.equal(result.file.name, 'large-image.webp');
  assert.equal(result.outputBytes, 200_000);
  assert.equal(f.state.quality, 0.95);
  assert.equal(f.state.encoded, 1);
});

test('small compliant PNG remains original', async () => {
  const f = fixture({
    width: 800,
    height: 600,
  });

  const original = png(false);

  const result = await f.optimiseImage(
    original, 'portfolio',
  );

  assert.equal(result.file, original);
  assert.equal(result.optimised, false);
  assert.equal(f.state.encoded, 0);
});

test('large PNG with insufficient savings remains original', async () => {
  const original = largePng();

  const f = fixture({
    width: 2172,
    height: 724,
    outputBytes: Math.ceil(original.size * 0.90),
  });

  const result = await f.optimiseImage(
    original, 'portfolio',
  );

  assert.equal(result.file, original);
  assert.equal(result.optimised, false);
  assert.equal(f.state.encoded, 1);
});

test('large PNG with sufficient savings is accepted', async () => {
  const original = largePng();

  const f = fixture({
    width: 2172,
    height: 724,
    outputBytes: Math.floor(original.size * 0.84),
  });

  const result = await f.optimiseImage(
    original, 'portfolio',
  );

  assert.equal(result.optimised, true);
  assert.equal(result.file.type, 'image/webp');
  assert.ok(result.outputBytes < original.size * 0.85);
});

test('large animated PNG remains untouched', async () => {
  const f = fixture({
    width: 2172,
    height: 724,
  });

  const original = largePng(true);

  const result = await f.optimiseImage(
    original, 'portfolio',
  );

  assert.equal(result.file, original);
  assert.equal(result.optimised, false);
  assert.equal(f.state.encoded, 0);
});

test('oversized static PNG retains aspect ratio', async () => {
  const f = fixture({
    width: 4000,
    height: 2000,
    outputBytes: 200_000,
  });

  const result = await f.optimiseImage(
    largePng(), 'portfolio',
  );

  assert.equal(result.optimised, true);
  assert.equal(result.width, 2560);
  assert.equal(result.height, 1280);
  assert.equal(result.file.type, 'image/webp');
  assert.equal(f.state.quality, 0.95);
});
