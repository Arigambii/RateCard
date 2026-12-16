import {
  anonymousSupabase,
  createBoundSupabase,
} from './supabase';

import { assertMediaSession } from './publicMediaResolver';
import type { SessionIdentity } from './sessionLifecycle';

export type PublicCampaign = {
  id: string;
  name: string;
  description: string | null;
  hashtag: string | null;
  brand_name: string | null;
  provider_name: string | null;
  creator_role: string | null;
  start_date: string | null;
  end_date: string | null;
  contribution: string | null;
  accredited: boolean;
  platforms: string[];
  images: string[];
};

function isItem(value: unknown): value is PublicCampaign {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }

  const v = value as Record<string, unknown>;

  return typeof v.id === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v.id) &&
    typeof v.name === 'string' &&
    typeof v.accredited === 'boolean' &&
    [
      'description','hashtag','brand_name','provider_name',
      'creator_role','start_date','end_date','contribution',
    ].every(key => v[key] === null || typeof v[key] === 'string') &&
    Array.isArray(v.platforms) &&
    v.platforms.every(x => typeof x === 'string') &&
    Array.isArray(v.images) &&
    v.images.length <= 5 &&
    v.images.every(x =>
      typeof x === 'string' &&
      /^[0-9a-f-]{36}\.(jpg|png|webp)$/i.test(x)
    );
}

export async function getPublicCreatorCampaigns(
  handle: string,
  limit: number,
  offset: number,
  session: SessionIdentity,
): Promise<{items: PublicCampaign[]; total: number}> {
  await assertMediaSession(session);

  const client = session
    ? createBoundSupabase(session.access_token)
    : anonymousSupabase;

  const {data, error} = await client.rpc(
    'get_public_creator_campaigns',
    {
      p_handle: handle,
      p_limit: limit,
      p_offset: offset,
    }
  );

  await assertMediaSession(session);

  if (error) throw new Error('Unable to load campaigns.');

  if (
    !data ||
    !Array.isArray(data.items) ||
    !data.items.every(isItem) ||
    !Number.isSafeInteger(data.total) ||
    data.total < 0 ||
    data.items.length > limit ||
    data.items.length > data.total
  ) {
    throw new Error('Invalid campaign response.');
  }

  return {
    items: data.items,
    total: data.total,
  };
}