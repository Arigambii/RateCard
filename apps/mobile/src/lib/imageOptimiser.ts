import {
  ImageManipulator,
  SaveFormat,
} from 'expo-image-manipulator';

import { File } from 'expo-file-system';
import { Platform } from 'react-native';

export type ImagePurpose =
  | 'avatar'
  | 'cover'
  | 'studio'
  | 'portfolio';

export const IMAGE_PROFILES = {
  avatar: {
    maxEdge: 1024,
    quality: 0.95,
  },
  cover: {
    maxEdge: 1920,
    quality: 0.92,
  },
  studio: {
    maxEdge: 1920,
    quality: 0.92,
  },
  portfolio: {
    maxEdge: 2560,
    quality: 0.95,
  },
} as const;

const MAX_BYTES = 10 * 1024 * 1024;
const MAX_PIXELS = 40000000;
const MAX_DIMENSION = 12000;
const SMALL_IMAGE_BYTES = 512 * 1024;
const MAX_OUTPUT_RATIO = 0.85;

export type NativeImageInput = {
  uri: string;
  fileName: string;
  width: number;
  height: number;
};

export type NativeImageResult = {
  fileName: string;
  contentType: string;
  extension: string;
  bytes: ArrayBuffer;
  originalBytes: number;
  outputBytes: number;
  originalWidth: number;
  originalHeight: number;
  width: number;
  height: number;
  optimised: boolean;
};

export function calculateImageDimensions(
  width: number,
  height: number,
  maxEdge: number
): { width: number; height: number } {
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
    maxEdge / Math.max(width, height)
  );

  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export function detectNativeImageType(
  buffer: ArrayBuffer
): string | null {
  const b = new Uint8Array(buffer);

  if (
    b.length >= 3 &&
    b[0] === 0xff &&
    b[1] === 0xd8 &&
    b[2] === 0xff
  ) {
    return 'image/jpeg';
  }

  if (
    b.length >= 8 &&
    b[0] === 0x89 &&
    b[1] === 0x50 &&
    b[2] === 0x4e &&
    b[3] === 0x47 &&
    b[4] === 0x0d &&
    b[5] === 0x0a &&
    b[6] === 0x1a &&
    b[7] === 0x0a
  ) {
    return 'image/png';
  }

  if (
    b.length >= 12 &&
    b[0] === 0x52 &&
    b[1] === 0x49 &&
    b[2] === 0x46 &&
    b[3] === 0x46 &&
    b[8] === 0x57 &&
    b[9] === 0x45 &&
    b[10] === 0x42 &&
    b[11] === 0x50
  ) {
    return 'image/webp';
  }

  return null;
}

function extensionForType(type: string): string {
  switch (type) {
    case 'image/jpeg':
      return 'jpg';
    case 'image/png':
      return 'png';
    case 'image/webp':
      return 'webp';
    default:
      throw new Error('Unsupported image format.');
  }
}

async function readImage(
  uri: string
): Promise<ArrayBuffer> {
  const file = new File(uri);
  const size = file.size;

  if (
    !Number.isSafeInteger(size) ||
    size < 1 ||
    size > MAX_BYTES
  ) {
    throw new Error('Invalid image size or image exceeds 10 MiB.');
  }

  const bytes = await file.arrayBuffer();

  if (
    bytes.byteLength < 1 ||
    bytes.byteLength > MAX_BYTES ||
    bytes.byteLength !== size
  ) {
    throw new Error('Image size validation failed.');
  }

  return bytes;
}

export async function optimiseNativeImage(
  input: NativeImageInput,
  purpose: ImagePurpose
): Promise<NativeImageResult> {
  if (
    Platform.OS !== 'android' &&
    Platform.OS !== 'ios'
  ) {
    throw new Error('Native image optimiser requires iOS or Android.');
  }

  if (
    !Object.prototype.hasOwnProperty.call(
      IMAGE_PROFILES,
      purpose
    )
  ) {
    throw new Error('Invalid image purpose.');
  }

  if (!input.uri.startsWith('file://')) {
    throw new Error('A local image file is required.');
  }

  const profile = IMAGE_PROFILES[purpose];

  const dimensions = calculateImageDimensions(
    input.width,
    input.height,
    profile.maxEdge
  );

  if (
    input.width > MAX_DIMENSION ||
    input.height > MAX_DIMENSION ||
    input.width * input.height > MAX_PIXELS
  ) {
    throw new Error('Image dimensions exceed the supported limit.');
  }

  const original = await readImage(input.uri);
  const contentType = detectNativeImageType(original);

  if (!contentType) {
    throw new Error('Only JPEG, PNG and WebP are supported.');
  }

  const extension = extensionForType(contentType);

  const baseName =
    input.fileName.replace(/\.[^.]+$/, '') || 'image';

  const unchanged: NativeImageResult = {
    fileName: `${baseName}.${extension}`,
    contentType,
    extension,
    bytes: original,
    originalBytes: original.byteLength,
    outputBytes: original.byteLength,
    originalWidth: input.width,
    originalHeight: input.height,
    width: input.width,
    height: input.height,
    optimised: false,
  };

  // Preserve PNG and WebP until native transparency
  // and animation behaviour has been verified.
  if (contentType !== 'image/jpeg') {
    return unchanged;
  }

  const needsResize =
    dimensions.width !== input.width ||
    dimensions.height !== input.height;

  if (
    !needsResize &&
    original.byteLength <= SMALL_IMAGE_BYTES
  ) {
    return unchanged;
  }

  let temporaryUri: string | null = null;

  let context:
    | ReturnType<typeof ImageManipulator.manipulate>
    | undefined;

  let rendered:
    | Awaited<
        ReturnType<
          ReturnType<typeof ImageManipulator.manipulate>['renderAsync']
        >
      >
    | undefined;

  try {
    // Downsample during decoding to reduce native
    // bitmap memory consumption.
    context = ImageManipulator.manipulate(
      input.uri,
      {
        maxWidth: dimensions.width,
        maxHeight: dimensions.height,
      }
    );

    rendered = await context.renderAsync();

    if (
      !Number.isSafeInteger(rendered.width) ||
      !Number.isSafeInteger(rendered.height) ||
      rendered.width < 1 ||
      rendered.height < 1 ||
      Math.max(rendered.width, rendered.height) >
        profile.maxEdge
    ) {
      return unchanged;
    }

    const saved = await rendered.saveAsync({
      format: SaveFormat.WEBP,
      compress: profile.quality,
      base64: false,
    });

    if (
      !saved.uri.startsWith('file://') ||
      saved.uri === input.uri
    ) {
      return unchanged;
    }

    temporaryUri = saved.uri;

    const output = await readImage(saved.uri);
    const outputType = detectNativeImageType(output);

    // Never trust the requested encoder format alone.
    if (outputType !== 'image/webp') {
      return unchanged;
    }

    if (
      saved.width !== rendered.width ||
      saved.height !== rendered.height ||
      output.byteLength >=
        original.byteLength * MAX_OUTPUT_RATIO
    ) {
      return unchanged;
    }

    return {
      ...unchanged,
      fileName: `${baseName}.webp`,
      contentType: 'image/webp',
      extension: 'webp',
      bytes: output,
      outputBytes: output.byteLength,
      width: saved.width,
      height: saved.height,
      optimised: true,
    };

  } catch {
    // Preserve the validated original if the native
    // encoder cannot produce a suitable result.
    return unchanged;

  } finally {
    try {
      rendered?.release();
    } catch {
      // Best-effort native resource cleanup.
    }

    try {
      context?.release();
    } catch {
      // Best-effort native resource cleanup.
    }

    if (temporaryUri) {
      try {
        new File(temporaryUri).delete();
      } catch {
        // The OS cache can reclaim an undeleted file.
      }
    }
  }
}
