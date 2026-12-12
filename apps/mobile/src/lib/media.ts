import * as ImagePicker from 'expo-image-picker';
import * as Crypto from 'expo-crypto';

import { decode } from 'base64-arraybuffer';
import {
  assertSessionScope,
  createScopedSupabase,
  type SessionScope,
} from './sessionScope';
import { Platform } from 'react-native';
import {
  optimiseNativeImage,
  type ImagePurpose,
} from './imageOptimiser';

export const MAX_FILE_SIZE = 10 * 1024 * 1024;
export const MAX_PROJECT_IMAGES = 20;
export const MAX_ALT_TEXT = 300;
export const MAX_CAPTION = 1000;
export const SIGNED_URL_EXPIRY = 300;

export type MediaBucket =
  | 'portfolio-media'
  | 'identity-media';

export type IdentityMediaType =
  | 'avatar'
  | 'cover';

export type SelectedImage = {
  uri: string;
  fileName: string;
  contentType: string;
  extension: string;
  width: number;
  height: number;
  size: number;
  bytes: ArrayBuffer;
};

const ALLOWED_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export function getMediaError(error: unknown): string {
  if (
    error &&
    typeof error === 'object' &&
    'message' in error
  ) {
    return String(error.message);
  }

  return String(error);
}

function detectImageType(
  buffer: ArrayBuffer
): string | null {
  const bytes = new Uint8Array(buffer);

  // JPEG signature.

  if (
    bytes.length >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    return 'image/jpeg';
  }

  // PNG signature.

  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }

  // WebP signature.

  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }

  return null;
}

export async function selectImage(
  purpose: ImagePurpose = 'portfolio'
): Promise<SelectedImage | null> {
  const native =
    Platform.OS === 'android' ||
    Platform.OS === 'ios';

  const result =
    await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: false,
      allowsEditing: false,
      quality: 1,
      base64: !native,
      exif: false,
    });

  if (result.canceled) {
    return null;
  }

  const asset = result.assets[0];

  if (!asset) {
    throw new Error('Unable to read the selected image.');
  }

  if (native) {
    const image = await optimiseNativeImage(
      {
        uri: asset.uri,
        fileName: asset.fileName || 'image',
        width: asset.width,
        height: asset.height,
      },
      purpose
    );

    return {
      uri: asset.uri,
      fileName: image.fileName,
      contentType: image.contentType,
      extension: image.extension,
      width: image.width,
      height: image.height,
      size: image.outputBytes,
      bytes: image.bytes,
    };
  }

  if (!asset.base64) {
    throw new Error(
      'Unable to read the selected image.'
    );
  }

  if (
    !Number.isFinite(asset.width) ||
    !Number.isFinite(asset.height) ||
    asset.width < 1 ||
    asset.height < 1
  ) {
    throw new Error(
      'The image has invalid dimensions.'
    );
  }

  if (
    asset.width > 12000 ||
    asset.height > 12000 ||
    asset.width * asset.height > 40000000
  ) {
    throw new Error(
      'Image dimensions are too large. Resize the image first.'
    );
  }

  // Check encoded size before binary allocation.

  if (
    asset.base64.length >
      Math.ceil(MAX_FILE_SIZE / 3) * 4
  ) {
    throw new Error(
      'The image exceeds the 10 MiB limit.'
    );
  }

  const bytes = decode(asset.base64);

  if (bytes.byteLength === 0) {
    throw new Error(
      'The selected image is empty.'
    );
  }

  if (bytes.byteLength > MAX_FILE_SIZE) {
    throw new Error(
      'The image exceeds the 10 MiB limit.'
    );
  }

  // Detect the actual encoded image format.

  const contentType = detectImageType(bytes);

  if (!contentType || !ALLOWED_TYPES[contentType]) {
    throw new Error(
      'Only JPEG, PNG and WebP image data is supported.'
    );
  }

  const extension = ALLOWED_TYPES[contentType];

  const originalName =
    asset.fileName || 'image';

  const baseName =
    originalName.replace(/\.[^.]+$/, '');

  return {
    uri: asset.uri,
    fileName: `${baseName}.${extension}`,
    contentType,
    extension,
    width: asset.width,
    height: asset.height,
    size: bytes.byteLength,
    bytes,
  };
}

export function formatFileSize(
  bytes: number
): string {
  if (bytes >= 1024 * 1024) {
    return (
      (bytes / (1024 * 1024)).toFixed(2) +
      ' MiB'
    );
  }

  return (
    Math.max(1, Math.round(bytes / 1024)) +
    ' KiB'
  );
}

export function validateAltText(
  altText: string
): void {
  if (altText.length > MAX_ALT_TEXT) {
    throw new Error(
      'Alternative text cannot exceed 300 characters.'
    );
  }
}

export function validateCaption(
  caption: string
): void {
  if (caption.length > MAX_CAPTION) {
    throw new Error(
      'Caption cannot exceed 1000 characters.'
    );
  }
}

export function createPortfolioPath(
  identityId: string,
  projectId: string,
  image: SelectedImage
): string {
  return (
    `${identityId}/${projectId}/` +
    `${Crypto.randomUUID()}.${image.extension}`
  );
}

export function createIdentityPath(
  identityId: string,
  mediaType: IdentityMediaType,
  image: SelectedImage
): string {
  return (
    `${identityId}/${mediaType}/` +
    `${Crypto.randomUUID()}.${image.extension}`
  );
}

export async function uploadMedia(
  scope: SessionScope,
  bucket: MediaBucket,
  storagePath: string,
  image: SelectedImage
): Promise<void> {

  if (
    image.bytes.byteLength === 0 ||
    image.bytes.byteLength > MAX_FILE_SIZE ||
    image.size !== image.bytes.byteLength
  ) {
    throw new Error('Invalid image size.');
  }

  const detectedType = detectImageType(image.bytes);

  if (
    !detectedType ||
    detectedType !== image.contentType ||
    ALLOWED_TYPES[detectedType] !== image.extension ||
    !storagePath.endsWith(`.${image.extension}`)
  ) {
    throw new Error('Invalid image content type or extension.');
  }

  const client = createScopedSupabase(scope);

  await assertSessionScope(scope);

  const { error } = await client.storage
    .from(bucket)
    .upload(
      storagePath,
      image.bytes,
      {
        contentType: image.contentType,
        cacheControl: '60',
        upsert: false,
      }
    );

  if (error) throw error;
}

export async function createMediaSignedUrl(
  bucket: MediaBucket,
  storagePath: string,
  expectedScope: SessionScope
): Promise<string | null> {

  const scope = Object.freeze({
    userId: expectedScope.userId,
    accessToken: expectedScope.accessToken,
  });

  if (
    !['portfolio-media', 'identity-media'].includes(bucket) ||
    !storagePath.trim()
  ) {
    throw new Error('Invalid media reference.');
  }

  await assertSessionScope(scope);

  const client = createScopedSupabase(scope);

  const { data, error } = await client.storage
    .from(bucket)
    .createSignedUrl(
      storagePath,
      SIGNED_URL_EXPIRY
    );

  await assertSessionScope(scope);

  if (error) {
    return null;
  }

  return data?.signedUrl ?? null;
}

export async function removeStorageObject(
  scope: SessionScope,
  bucket: MediaBucket,
  storagePath: string
): Promise<void> {

  const client = createScopedSupabase(scope);

  await assertSessionScope(scope);

  const { error } = await client.storage
    .from(bucket)
    .remove([storagePath]);

  if (error) throw error;

  await assertSessionScope(scope);
}
