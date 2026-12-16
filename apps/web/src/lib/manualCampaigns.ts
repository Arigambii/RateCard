import { createBoundSupabase } from './supabase';

import {
  assertMutationSession,
  sessionMutation,
  type MutationSession,
} from './sessionMutation';

export type ManualCampaign = {
  id: string;
  creator_identity_id: string;
  name: string;
  description: string | null;
  hashtag: string | null;
  brand_name: string | null;
  creator_role: string | null;
  start_date: string | null;
  end_date: string | null;
  show_dates: boolean;
  visibility: 'private';
  status: 'draft' | 'published' | 'archived';
  version: number;
  created_at: string;
  updated_at: string;
  source: 'manual';
  accreditation_valid: false;
  platforms: string[];
};

export type ManualCampaignInput = {
  name: string;
  description?: string;
  hashtag?: string;
  brandName?: string;
  creatorRole?: string;
  startDate?: string;
  endDate?: string;
  showDates: boolean;
  platforms: string[];
};

export type ManualCampaignPage = {
  items: ManualCampaign[];
  total: number;
  active_total: number;
  limit: number;
  offset: number;
};

export type CampaignPlatform = {
  code: string;
  name: string;
};

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const PLATFORM = /^[a-z0-9_]{1,40}$/;

function isRecord(
  value: unknown,
): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value)
  );
}

function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value);
}

function isNullableString(
  value: unknown,
): value is string | null {
  return value === null || typeof value === 'string';
}

function isCount(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 0
  );
}

function isVersion(value: unknown): value is number {
  return isCount(value) && value > 0;
}

function isDate(value: unknown): value is string {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value)
  ) {
    return false;
  }

  const date = new Date(`${value}T00:00:00.000Z`);

  return (
    Number.isFinite(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
  );
}

function parseCampaign(value: unknown): ManualCampaign {
  if (
    !isRecord(value) ||
    !isUuid(value.id) ||
    !isUuid(value.creator_identity_id) ||
    typeof value.name !== 'string' ||
    !value.name.trim() ||
    !isNullableString(value.description) ||
    !isNullableString(value.hashtag) ||
    !isNullableString(value.brand_name) ||
    !isNullableString(value.creator_role) ||
    !(value.start_date === null || isDate(value.start_date)) ||
    !(value.end_date === null || isDate(value.end_date)) ||
    typeof value.show_dates !== 'boolean' ||
    value.visibility !== 'private' ||
    (
      value.status !== 'draft' &&
      value.status !== 'published' &&
      value.status !== 'archived'
    ) ||
    !isVersion(value.version) ||
    typeof value.created_at !== 'string' ||
    typeof value.updated_at !== 'string' ||
    value.source !== 'manual' ||
    value.accreditation_valid !== false ||
    !Array.isArray(value.platforms) ||
    !value.platforms.every(
      (item: unknown) =>
        typeof item === 'string' && PLATFORM.test(item),
    ) ||
    new Set(value.platforms).size !== value.platforms.length
  ) {
    throw new Error('Invalid manual campaign response.');
  }

  if (
    'campaign_reference' in value ||
    'organisation_id' in value ||
    'reviewed_by' in value
  ) {
    throw new Error('Unexpected accreditation data.');
  }

  return {
    id: value.id,
    creator_identity_id: value.creator_identity_id,
    name: value.name,
    description: value.description,
    hashtag: value.hashtag,
    brand_name: value.brand_name,
    creator_role: value.creator_role,
    start_date: value.start_date,
    end_date: value.end_date,
    show_dates: value.show_dates,
    visibility: value.visibility,
    status: value.status,
    version: value.version,
    created_at: value.created_at,
    updated_at: value.updated_at,
    source: 'manual',
    accreditation_valid: false,
    platforms: [...value.platforms],
  };
}

function optionalText(
  value: string | undefined,
  maximum: number,
): string | null {
  const result = value?.trim() || null;

  if (result && result.length > maximum) {
    throw new Error(
      `A campaign field exceeds ${maximum} characters.`,
    );
  }

  return result;
}

function normaliseInput(input: ManualCampaignInput) {
  const name = input.name.trim();

  if (!name || name.length > 150) {
    throw new Error(
      'Enter a campaign name between 1 and 150 characters.',
    );
  }

  const hashtag = optionalText(input.hashtag, 101);

  if (hashtag && !/^#[\p{L}\p{N}_]{1,100}$/u.test(hashtag)) {
    throw new Error('Enter a valid hashtag beginning with #.');
  }

  const startDate = input.startDate?.trim() || null;
  const endDate = input.endDate?.trim() || null;

  if (
    (startDate !== null && !isDate(startDate)) ||
    (endDate !== null && !isDate(endDate))
  ) {
    throw new Error('Enter valid campaign dates.');
  }

  if (endDate && (!startDate || endDate < startDate)) {
    throw new Error(
      'The end date must not precede the start date.',
    );
  }

  const platforms = Array.from(
    new Set(
      input.platforms.map(
        platform => platform.trim().toLowerCase(),
      ),
    ),
  ).sort();

  if (
    platforms.length > 30 ||
    platforms.some(platform => !PLATFORM.test(platform))
  ) {
    throw new Error('Invalid platform selection.');
  }

  if (typeof input.showDates !== 'boolean') {
    throw new Error('Invalid date visibility setting.');
  }

  return {
    p_name: name,
    p_description: optionalText(input.description, 5000),
    p_hashtag: hashtag,
    p_brand_name: optionalText(input.brandName, 150),
    p_creator_role: optionalText(input.creatorRole, 150),
    p_start_date: startDate,
    p_end_date: endDate,
    p_show_dates: input.showDates,
    p_platforms: platforms,
  };
}

export async function getManualCampaignPlatforms(
  session: MutationSession,
): Promise<CampaignPlatform[]> {
  await assertMutationSession(session);

  const client = createBoundSupabase(session.access_token);

  const { data, error } = await client.rpc(
    'list_external_platforms',
  );

  await assertMutationSession(session);

  if (error) throw error;

  if (!Array.isArray(data)) {
    throw new Error('Invalid platform catalogue.');
  }

  const platforms: CampaignPlatform[] = data.map(
    (item: unknown) => {
      if (
        !isRecord(item) ||
        typeof item.code !== 'string' ||
        !PLATFORM.test(item.code) ||
        typeof item.name !== 'string' ||
        !item.name.trim()
      ) {
        throw new Error('Invalid platform catalogue entry.');
      }

      return {
        code: item.code,
        name: item.name,
      };
    },
  );

  if (
    new Set(platforms.map(item => item.code)).size !==
    platforms.length
  ) {
    throw new Error('Duplicate platform catalogue entries.');
  }

  return platforms;
}

export async function getMyManualCampaigns(
  session: MutationSession,
  limit = 20,
  offset = 0,
  includeArchived = false,
): Promise<ManualCampaignPage> {
  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 50 ||
    !Number.isInteger(offset) ||
    offset < 0 ||
    offset > 10000 ||
    typeof includeArchived !== 'boolean'
  ) {
    throw new Error('Invalid campaign pagination.');
  }

  await assertMutationSession(session);

  const client = createBoundSupabase(session.access_token);

  const { data, error } = await client.rpc(
    'get_my_manual_campaigns',
    {
      p_limit: limit,
      p_offset: offset,
      p_include_archived: includeArchived,
    },
  );

  await assertMutationSession(session);

  if (error) throw error;

  const value: unknown = data;

  if (
    !isRecord(value) ||
    !Array.isArray(value.items) ||
    !isCount(value.total) ||
    !isCount(value.active_total) ||
    value.active_total > value.total ||
    value.limit !== limit ||
    value.offset !== offset ||
    value.items.length > limit ||
    value.items.length > value.total
  ) {
    throw new Error('Invalid campaign directory response.');
  }

  const items = value.items.map(parseCampaign);

  if (
    new Set(items.map(item => item.id)).size !== items.length ||
    (!includeArchived &&
      items.some(item => item.status === 'archived'))
  ) {
    throw new Error('Invalid campaign directory entries.');
  }

  return {
    items,
    total: value.total,
    active_total: value.active_total,
    limit,
    offset,
  };
}

export async function createManualCampaign(
  session: MutationSession,
  input: ManualCampaignInput,
): Promise<ManualCampaign> {
  const result = await sessionMutation<unknown>(
    session,
    'create_manual_campaign',
    normaliseInput(input),
  );

  await assertMutationSession(session);

  const campaign = parseCampaign(result);

  if (
    campaign.version !== 1 ||
    campaign.status !== 'published'
  ) {
    throw new Error('Unexpected campaign creation response.');
  }

  return campaign;
}

export async function updateManualCampaign(
  session: MutationSession,
  campaignId: string,
  expectedVersion: number,
  input: ManualCampaignInput,
): Promise<ManualCampaign> {
  if (!isUuid(campaignId) || !isVersion(expectedVersion)) {
    throw new Error('Invalid campaign edit request.');
  }

  const result = await sessionMutation<unknown>(
    session,
    'update_manual_campaign',
    {
      p_campaign_id: campaignId,
      p_expected_version: expectedVersion,
      ...normaliseInput(input),
    },
  );

  await assertMutationSession(session);

  const campaign = parseCampaign(result);

  if (
    campaign.id !== campaignId ||
    campaign.version !== expectedVersion + 1 ||
    campaign.status === 'archived'
  ) {
    throw new Error('Unexpected campaign update response.');
  }

  return campaign;
}

export async function archiveManualCampaign(
  session: MutationSession,
  campaignId: string,
  expectedVersion: number,
): Promise<ManualCampaign> {
  if (!isUuid(campaignId) || !isVersion(expectedVersion)) {
    throw new Error('Invalid campaign archive request.');
  }

  const result = await sessionMutation<unknown>(
    session,
    'archive_manual_campaign',
    {
      p_campaign_id: campaignId,
      p_expected_version: expectedVersion,
    },
  );

  await assertMutationSession(session);

  const campaign = parseCampaign(result);

  if (
    campaign.id !== campaignId ||
    campaign.status !== 'archived' ||
    (
      campaign.version !== expectedVersion &&
      campaign.version !== expectedVersion + 1
    )
  ) {
    throw new Error('Unexpected campaign archive response.');
  }

  return campaign;
}
