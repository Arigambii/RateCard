import { createBoundSupabase } from './supabase';
import { optimiseImage } from './imageOptimiser';
import { resolveMediaUrls } from './mediaResolver';

import {
  assertMutationSession,
  sessionMutation,
  type MutationSession,
} from './sessionMutation';

const BUCKET = 'campaign-media';
const MAX_BYTES = 10 * 1024 * 1024;

export const CAMPAIGN_IMAGE_ACCEPT =
  'image/jpeg,image/png,image/webp';

const MIME_EXTENSIONS: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

export type CampaignMedia = {
  id: string;
  kind: 'cover' | 'gallery';
  status: 'pending' | 'ready';
  storage_path: string;
  mime_type: string;
  byte_size: number;
  sort_order: number;
  signedUrl: string | null;
};

type MediaDirectory = {
  campaignId: string;
  version: number;
  items: CampaignMedia[];
};

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function record(value: unknown): Record<string, unknown> {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value)
  ) {
    throw new Error('Invalid campaign media response.');
  }

  return value as Record<string, unknown>;
}

function versionOf(value: unknown): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < 1
  ) {
    throw new Error('Invalid campaign version.');
  }

  return value;
}

function parseMedia(value: unknown): CampaignMedia {
  const item = record(value);

  const id = item.id;
  const mime = item.mime_type;
  const slot = item.sort_order;
  const size = item.byte_size;

  if (
    typeof id !== 'string' ||
    !UUID.test(id) ||
    typeof mime !== 'string' ||
    !Object.hasOwn(MIME_EXTENSIONS, mime) ||
    item.storage_path !== id + MIME_EXTENSIONS[mime] ||
    typeof slot !== 'number' ||
    !Number.isInteger(slot) ||
    slot < 0 ||
    slot > 9 ||
    item.kind !== (slot === 0 ? 'cover' : 'gallery') ||
    (item.status !== 'pending' && item.status !== 'ready') ||
    typeof size !== 'number' ||
    !Number.isSafeInteger(size) ||
    size < 1 ||
    size > MAX_BYTES
  ) {
    throw new Error('Invalid campaign image record.');
  }

  return {
    id,
    kind: item.kind as CampaignMedia['kind'],
    status: item.status,
    storage_path: item.storage_path as string,
    mime_type: mime,
    byte_size: size,
    sort_order: slot,
    signedUrl: null,
  };
}

export function validateCampaignImage(file: File) {
  if (
    !Object.hasOwn(MIME_EXTENSIONS, file.type) ||
    file.size < 1 ||
    file.size > MAX_BYTES
  ) {
    throw new Error(
      'Choose a JPEG, PNG or WebP image under 10 MB.'
    );
  }
}

export async function getCampaignArtwork(
  session: MutationSession,
  organisationId: string,
  campaignId: string
): Promise<MediaDirectory> {
  await assertMutationSession(session);

  const client = createBoundSupabase(
    session.access_token
  );

  const { data, error } = await client.rpc(
    'get_campaign_media',
    {
      p_organisation_id: organisationId,
      p_campaign_id: campaignId,
    }
  );

  await assertMutationSession(session);

  if (error) throw error;

  const result = record(data);

  if (
    result.campaign_id !== campaignId ||
    !Array.isArray(result.items) ||
    result.items.length > 10
  ) {
    throw new Error('Invalid campaign artwork listing.');
  }

  const version = versionOf(result.campaign_version);
  const items = result.items.map(parseMedia);

  if (
    new Set(items.map(item => item.id)).size !== items.length ||
    new Set(items.map(item => item.sort_order)).size !== items.length
  ) {
    throw new Error('Duplicate campaign image records.');
  }

  const paths = items
    .filter(item => item.status === 'ready')
    .map(item => item.storage_path);

  await assertMutationSession(session);

  const urls = await resolveMediaUrls(BUCKET, paths);

  await assertMutationSession(session);

  return {
    campaignId,
    version,
    items: items.map(item => ({
      ...item,
      signedUrl: item.status === 'ready'
        ? urls.get(item.storage_path) ?? null
        : null,
    })),
  };
}

export async function uploadCampaignImage(
  session: MutationSession,
  organisationId: string,
  campaignId: string,
  version: number,
  slot: number,
  file: File,
  isCurrent: () => boolean
): Promise<number> {
  const scope = {
    p_organisation_id: organisationId,
    p_campaign_id: campaignId,
  };

  async function check() {
    await assertMutationSession(session);

    if (!isCurrent()) {
      throw new Error('Campaign operation interrupted.');
    }
  }

  validateCampaignImage(file);

  if (!Number.isInteger(slot) || slot < 0 || slot > 9) {
    throw new Error('Invalid campaign image slot.');
  }

  await check();

  const optimised = await optimiseImage(
    file,
    slot === 0 ? 'cover' : 'studio'
  );

  validateCampaignImage(optimised.file);

  await check();

  const reservation = record(
    await sessionMutation<unknown>(
      session,
      'reserve_campaign_media',
      {
        ...scope,
        p_expected_version: version,
        p_kind: slot === 0 ? 'cover' : 'gallery',
        p_sort_order: slot,
        p_mime_type: optimised.file.type,
        p_byte_size: optimised.file.size,
      }
    )
  );

  const media = parseMedia(reservation.media);
  const reservedVersion = versionOf(
    reservation.campaign_version
  );

  if (
    media.status !== 'pending' ||
    media.sort_order !== slot ||
    media.mime_type !== optimised.file.type ||
    media.byte_size !== optimised.file.size ||
    reservedVersion !== version + 1
  ) {
    throw new Error('Invalid image reservation.');
  }

  await check();

  const client = createBoundSupabase(
    session.access_token
  );

  const { error } = await client.storage
    .from(BUCKET)
    .upload(
      media.storage_path,
      optimised.file,
      {
        contentType: optimised.file.type,
        cacheControl: '300',
        upsert: false,
      }
    );

  if (error) throw error;

  await check();

  const finalised = record(
    await sessionMutation<unknown>(
      session,
      'finalize_campaign_media',
      {
        ...scope,
        p_expected_version: reservedVersion,
        p_media_id: media.id,
      }
    )
  );

  const ready = parseMedia(finalised.media);
  const finalVersion = versionOf(
    finalised.campaign_version
  );

  if (
    ready.id !== media.id ||
    ready.storage_path !== media.storage_path ||
    ready.status !== 'ready' ||
    ready.byte_size !== media.byte_size ||
    ready.mime_type !== media.mime_type ||
    ready.sort_order !== media.sort_order ||
    finalVersion !== reservedVersion + 1
  ) {
    throw new Error('Image finalisation not confirmed.');
  }

  await check();

  return finalVersion;
}

export async function removeCampaignImage(
  session: MutationSession,
  organisationId: string,
  campaignId: string,
  version: number,
  mediaId: string
): Promise<number> {
  if (!UUID.test(mediaId)) {
    throw new Error('Invalid image identifier.');
  }

  await assertMutationSession(session);

  const result = record(
    await sessionMutation<unknown>(
      session,
      'remove_campaign_media',
      {
        p_organisation_id: organisationId,
        p_campaign_id: campaignId,
        p_expected_version: version,
        p_media_id: mediaId,
      }
    )
  );

  const nextVersion = versionOf(
    result.campaign_version
  );

  if (
    result.media_id !== mediaId ||
    result.status !== 'removed' ||
    nextVersion !== version + 1
  ) {
    throw new Error('Image removal not confirmed.');
  }

  return nextVersion;
}
