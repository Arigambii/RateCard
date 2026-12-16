import { createBoundSupabase } from './supabase';
import { optimiseImage } from './imageOptimiser';
import { resolveMediaUrls } from './mediaResolver';

import {
  assertMutationSession,
  sessionMutation,
  type MutationSession,
} from './sessionMutation';

const BUCKET = 'creator-campaign-media';
const MAX_BYTES = 10 * 1024 * 1024;

export const MAX_CREATOR_CAMPAIGN_IMAGES = 5;

export const CREATOR_CAMPAIGN_IMAGE_ACCEPT =
  'image/jpeg,image/png,image/webp';

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const MIME_EXTENSIONS: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

export type CreatorCampaignParent =
  | {
      kind: 'manual';
      id: string;
    }
  | {
      kind: 'linked';
      id: string;
    };

export type CreatorCampaignImage = {
  id: string;
  manual_campaign_id: string | null;
  participation_id: string | null;
  status: 'pending' | 'ready' | 'removed';
  storage_path: string;
  mime_type: string;
  byte_size: number;
  sort_order: number;
  created_at: string;
  ready_at: string | null;
  signedUrl: string | null;
};

function validateId(id: string) {
  if (typeof id !== 'string' || !UUID.test(id)) {
    throw new Error('Invalid campaign or image identifier.');
  }
}

function parentScope(parent: CreatorCampaignParent) {
  validateId(parent.id);

  if (parent.kind !== 'manual' && parent.kind !== 'linked') {
    throw new Error('Invalid campaign type.');
  }

  return {
    p_manual_campaign_id:
      parent.kind === 'manual' ? parent.id : null,

    p_participation_id:
      parent.kind === 'linked' ? parent.id : null,
  };
}

function record(value: unknown): Record<string, unknown> {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value)
  ) {
    throw new Error('Invalid campaign image response.');
  }

  return value as Record<string, unknown>;
}

function validDate(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    Number.isFinite(Date.parse(value))
  );
}

function parseImage(
  value: unknown,
  parent: CreatorCampaignParent,
): CreatorCampaignImage {
  const item = record(value);
  const scope = parentScope(parent);

  const id = item.id;
  const mime = item.mime_type;
  const size = item.byte_size;
  const slot = item.sort_order;
  const status = item.status;

  if (
    typeof id !== 'string' ||
    !UUID.test(id) ||
    item.manual_campaign_id !== scope.p_manual_campaign_id ||
    item.participation_id !== scope.p_participation_id ||
    typeof mime !== 'string' ||
    !Object.hasOwn(MIME_EXTENSIONS, mime) ||
    item.storage_path !== id + MIME_EXTENSIONS[mime] ||
    typeof size !== 'number' ||
    !Number.isSafeInteger(size) ||
    size < 1 ||
    size > MAX_BYTES ||
    typeof slot !== 'number' ||
    !Number.isInteger(slot) ||
    slot < 0 ||
    slot >= MAX_CREATOR_CAMPAIGN_IMAGES ||
    (
      status !== 'pending' &&
      status !== 'ready' &&
      status !== 'removed'
    ) ||
    !validDate(item.created_at) ||
    (
      item.ready_at !== null &&
      !validDate(item.ready_at)
    ) ||
    (
      status === 'ready' &&
      item.ready_at === null
    ) ||
    (
      status === 'pending' &&
      item.ready_at !== null
    )
  ) {
    throw new Error('Invalid campaign image record.');
  }

  return {
    id,
    manual_campaign_id: scope.p_manual_campaign_id,
    participation_id: scope.p_participation_id,
    status,
    storage_path: item.storage_path as string,
    mime_type: mime,
    byte_size: size,
    sort_order: slot,
    created_at: item.created_at,
    ready_at: item.ready_at as string | null,
    signedUrl: null,
  };
}

function parseDirectory(
  value: unknown,
  parent: CreatorCampaignParent,
): CreatorCampaignImage[] {
  if (
    !Array.isArray(value) ||
    value.length > MAX_CREATOR_CAMPAIGN_IMAGES
  ) {
    throw new Error('Invalid campaign image directory.');
  }

  const items = value.map(
    item => parseImage(item, parent)
  );

  if (
    items.some(item => item.status === 'removed') ||
    new Set(items.map(item => item.id)).size !== items.length ||
    new Set(items.map(item => item.sort_order)).size !== items.length
  ) {
    throw new Error('Invalid or duplicate campaign images.');
  }

  return items.sort(
    (a, b) => a.sort_order - b.sort_order
  );
}

export function validateCreatorCampaignImage(file: File) {
  if (
    !Object.hasOwn(MIME_EXTENSIONS, file.type) ||
    file.size < 1 ||
    file.size > MAX_BYTES
  ) {
    throw new Error(
      'Choose a JPEG, PNG or WebP image up to 10 MB.'
    );
  }
}

async function checkOperation(
  session: MutationSession,
  isCurrent: () => boolean,
) {
  await assertMutationSession(session);

  if (!isCurrent()) {
    throw new Error('Campaign image operation interrupted.');
  }
}

export async function getCreatorCampaignImages(
  session: MutationSession,
  parent: CreatorCampaignParent,
): Promise<CreatorCampaignImage[]> {
  const scope = parentScope(parent);

  await assertMutationSession(session);

  const client = createBoundSupabase(
    session.access_token
  );

  const { data, error } = await client.rpc(
    'get_creator_campaign_media',
    scope,
  );

  await assertMutationSession(session);

  if (error) throw error;

  const items = parseDirectory(data, parent);

  const paths = items
    .filter(item => item.status === 'ready')
    .map(item => item.storage_path);

  const urls = await resolveMediaUrls(BUCKET, paths);

  await assertMutationSession(session);

  return items.map(item => ({
    ...item,
    signedUrl:
      item.status === 'ready'
        ? urls.get(item.storage_path) ?? null
        : null,
  }));
}

export async function finalizeCreatorCampaignImage(
  session: MutationSession,
  parent: CreatorCampaignParent,
  mediaId: string,
  isCurrent: () => boolean,
): Promise<CreatorCampaignImage> {
  validateId(mediaId);

  const scope = parentScope(parent);

  await checkOperation(session, isCurrent);

  const result = await sessionMutation<unknown>(
    session,
    'finalize_creator_campaign_media',
    {
      ...scope,
      p_media_id: mediaId,
    },
  );

  const image = parseImage(result, parent);

  if (
    image.id !== mediaId ||
    image.status !== 'ready'
  ) {
    throw new Error('Image finalisation not confirmed.');
  }

  await checkOperation(session, isCurrent);

  return image;
}

export async function uploadCreatorCampaignImage(
  session: MutationSession,
  parent: CreatorCampaignParent,
  file: File,
  isCurrent: () => boolean,
): Promise<CreatorCampaignImage> {
  const scope = parentScope(parent);

  validateCreatorCampaignImage(file);

  await checkOperation(session, isCurrent);

  // Reuse the high-quality portfolio image profile.
  const optimised = await optimiseImage(
    file,
    'portfolio',
  );

  validateCreatorCampaignImage(optimised.file);

  await checkOperation(session, isCurrent);

  const result = await sessionMutation<unknown>(
    session,
    'reserve_creator_campaign_media',
    {
      ...scope,
      p_mime_type: optimised.file.type,
      p_byte_size: optimised.file.size,
    },
  );

  const reservation = parseImage(result, parent);

  if (
    reservation.status !== 'pending' ||
    reservation.mime_type !== optimised.file.type ||
    reservation.byte_size !== optimised.file.size
  ) {
    throw new Error('Invalid campaign image reservation.');
  }

  await checkOperation(session, isCurrent);

  const client = createBoundSupabase(
    session.access_token
  );

  const { error } = await client.storage
    .from(BUCKET)
    .upload(
      reservation.storage_path,
      optimised.file,
      {
        contentType: optimised.file.type,
        cacheControl: '300',
        upsert: false,
      },
    );

  if (error) throw error;

  await checkOperation(session, isCurrent);

  const image = await finalizeCreatorCampaignImage(
    session,
    parent,
    reservation.id,
    isCurrent,
  );

  if (
    image.storage_path !== reservation.storage_path ||
    image.mime_type !== reservation.mime_type ||
    image.byte_size !== reservation.byte_size
  ) {
    throw new Error('Finalised image does not match reservation.');
  }

  return image;
}

export async function removeCreatorCampaignImage(
  session: MutationSession,
  parent: CreatorCampaignParent,
  mediaId: string,
  isCurrent: () => boolean,
): Promise<void> {
  validateId(mediaId);

  const scope = parentScope(parent);

  await checkOperation(session, isCurrent);

  const result = await sessionMutation<unknown>(
    session,
    'remove_creator_campaign_media',
    {
      ...scope,
      p_media_id: mediaId,
    },
  );

  const image = parseImage(result, parent);

  if (
    image.id !== mediaId ||
    image.status !== 'removed'
  ) {
    throw new Error('Image removal not confirmed.');
  }

  await checkOperation(session, isCurrent);
}

export async function reorderCreatorCampaignImages(
  session: MutationSession,
  parent: CreatorCampaignParent,
  expectedOrder: string[],
  newOrder: string[],
  isCurrent: () => boolean,
): Promise<void> {
  const scope = parentScope(parent);

  const previous = [...expectedOrder];
  const next = [...newOrder];

  if (
    previous.length < 1 ||
    previous.length > MAX_CREATOR_CAMPAIGN_IMAGES ||
    next.length !== previous.length ||
    new Set(previous).size !== previous.length ||
    new Set(next).size !== next.length ||
    next.some(id => !previous.includes(id))
  ) {
    throw new Error('Invalid campaign image order.');
  }

  previous.forEach(validateId);
  next.forEach(validateId);

  await checkOperation(session, isCurrent);

  const result = await sessionMutation<unknown>(
    session,
    'reorder_creator_campaign_media',
    {
      ...scope,
      p_expected_order: previous,
      p_new_order: next,
    },
  );

  const items = parseDirectory(result, parent);

  if (
    items.length !== next.length ||
    items.some(
      (item, index) =>
        item.id !== next[index] ||
        item.status !== 'ready' ||
        item.sort_order !== index,
    )
  ) {
    throw new Error('Image reordering not confirmed.');
  }

  await checkOperation(session, isCurrent);
}
