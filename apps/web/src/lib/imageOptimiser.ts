export type ImagePurpose =
  | 'avatar'
  | 'cover'
  | 'studio'
  | 'portfolio';

export const IMAGE_PROFILES = {
  avatar: { maxEdge: 1024, quality: 0.95 },
  cover: { maxEdge: 1920, quality: 0.92 },
  studio: { maxEdge: 1920, quality: 0.92 },
  portfolio: { maxEdge: 2560, quality: 0.95 },
} as const;

const SUPPORTED_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

const MAX_BYTES = 10 * 1024 * 1024;
const MAX_PIXELS = 40_000_000;
const MAX_DIMENSION = 12000;

export function calculateImageDimensions(
  width: number,
  height: number,
  maxEdge: number,
) {
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    !Number.isSafeInteger(maxEdge) ||
    width < 1 ||
    height < 1 ||
    maxEdge < 1
  ) {
    throw new Error('Invalid image dimensions.');
  }

  const scale = Math.min(
    1,
    maxEdge / Math.max(width, height),
  );

  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export async function isAnimatedImage(
  file: File,
): Promise<boolean> {
  if (
    file.type !== 'image/png' &&
    file.type !== 'image/webp'
  ) {
    return false;
  }

  const bytes = new Uint8Array(
    await file.arrayBuffer(),
  );

  const view = new DataView(
    bytes.buffer,
    bytes.byteOffset,
    bytes.byteLength,
  );

  const tag = (offset: number) =>
    String.fromCharCode(
      ...bytes.subarray(offset, offset + 4),
    );

  if (file.type === 'image/png') {
    const signature = [
      137, 80, 78, 71, 13, 10, 26, 10,
    ];

    if (
      bytes.length < 8 ||
      !signature.every(
        (value, index) => bytes[index] === value,
      )
    ) {
      throw new Error('Invalid PNG header.');
    }

    let offset = 8;

    while (offset + 12 <= bytes.length) {
      const length = view.getUint32(offset);
      const type = tag(offset + 4);
      const end = offset + 12 + length;

      if (end > bytes.length) {
        throw new Error('Invalid PNG chunk.');
      }

      if (type === 'acTL') {
        return true;
      }

      if (type === 'IEND') {
        return false;
      }

      offset = end;
    }

    throw new Error('Incomplete PNG structure.');
  }

  if (
    bytes.length < 12 ||
    tag(0) !== 'RIFF' ||
    tag(8) !== 'WEBP'
  ) {
    throw new Error('Invalid WebP header.');
  }

  const limit = view.getUint32(4, true) + 8;

  if (limit !== bytes.length) {
    throw new Error('Invalid WebP container size.');
  }

  let offset = 12;

  while (offset + 8 <= limit) {
    const type = tag(offset);
    const length = view.getUint32(
      offset + 4,
      true,
    );

    const end =
      offset + 8 + length + (length % 2);

    if (end > limit) {
      throw new Error('Invalid WebP chunk.');
    }

    if (type === 'ANIM' || type === 'ANMF') {
      return true;
    }

    if (
      type === 'VP8X' &&
      length >= 1 &&
      (bytes[offset + 8] & 0x02) !== 0
    ) {
      return true;
    }

    offset = end;
  }

  if (offset !== limit) {
    throw new Error('Incomplete WebP structure.');
  }

  return false;
}

export type OptimisedImage = {
  file: File;
  originalBytes: number;
  outputBytes: number;
  originalWidth: number;
  originalHeight: number;
  width: number;
  height: number;
  optimised: boolean;
};

export async function optimiseImage(
  file: File,
  purpose: ImagePurpose,
): Promise<OptimisedImage> {
  const profile = IMAGE_PROFILES[purpose];

  if (!profile) {
    throw new Error('Invalid image purpose.');
  }

  if (!SUPPORTED_TYPES.has(file.type)) {
    throw new Error('Unsupported image format.');
  }

  if (file.size < 1 || file.size > MAX_BYTES) {
    throw new Error('Invalid image file size.');
  }

  const bitmap = await createImageBitmap(file, {
    imageOrientation: 'from-image',
  });

  try {
    const originalWidth = bitmap.width;
    const originalHeight = bitmap.height;

    if (
      originalWidth < 1 ||
      originalHeight < 1 ||
      originalWidth > MAX_DIMENSION ||
      originalHeight > MAX_DIMENSION ||
      originalWidth * originalHeight > MAX_PIXELS
    ) {
      throw new Error('Image dimensions are too large or invalid.');
    }

    const original: OptimisedImage = {
      file,
      originalBytes: file.size,
      outputBytes: file.size,
      originalWidth,
      originalHeight,
      width: originalWidth,
      height: originalHeight,
      optimised: false,
    };

    // Canvas conversion would flatten animation.
    // Preserve the original animated file.
    if (await isAnimatedImage(file)) {
      return original;
    }

    const dimensions = calculateImageDimensions(
      originalWidth,
      originalHeight,
      profile.maxEdge,
    );

    const requiresResize =
      dimensions.width !== originalWidth ||
      dimensions.height !== originalHeight;

    // Preserve images that already meet our size
    // and resolution requirements.
    if (!requiresResize && file.size <= 512 * 1024) {
      return original;
    }

    // Avoid recompressing existing WebP images
    // unless resizing is necessary.
    if (!requiresResize && file.type === 'image/webp') {
      return original;
    }

    const canvas = document.createElement('canvas');

    try {
      canvas.width = dimensions.width;
      canvas.height = dimensions.height;

      const context = canvas.getContext('2d', {
        alpha: true,
      });

      if (!context) {
        return original;
      }

      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = 'high';

      context.drawImage(
        bitmap,
        0,
        0,
        dimensions.width,
        dimensions.height,
      );

      const blob = await new Promise<Blob | null>(
        (resolve) => {
          canvas.toBlob(
            resolve,
            'image/webp',
            profile.quality,
          );
        },
      );

      // Never mislabel unsupported encoder output.
      if (
        !blob ||
        blob.type !== 'image/webp' ||
        blob.size < 1
      ) {
        return original;
      }

      // Require meaningful savings before accepting
      // a lossy conversion.
      if (
        blob.size > MAX_BYTES ||
        blob.size >= file.size * 0.85
      ) {
        return original;
      }

      const baseName =
        file.name.replace(/\.[^.]+$/, '') || 'image';

      const output = new File(
        [blob],
        `${baseName}.webp`,
        {
          type: 'image/webp',
          lastModified: file.lastModified,
        },
      );

      return {
        file: output,
        originalBytes: file.size,
        outputBytes: output.size,
        originalWidth,
        originalHeight,
        width: dimensions.width,
        height: dimensions.height,
        optimised: true,
      };
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
  } finally {
    bitmap.close();
  }
}