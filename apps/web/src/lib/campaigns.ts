import { createBoundSupabase } from './supabase';
import { normaliseCampaignHashtags } from './campaignInput';
import {
  assertMutationSession,
  sessionMutation,
  type MutationSession,
} from './sessionMutation';

export type CampaignStatus =
  | 'draft'
  | 'published'
  | 'archived';

export type CampaignVisibility = 'public' | 'private';

export interface CampaignSummary {
  id: string;
  organisation_id: string;
  name: string;
  hashtag: string | null;
  status: CampaignStatus;
  visibility: CampaignVisibility;
  conceal_provider: boolean;
  accepting_claims: boolean;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface CampaignDetails extends CampaignSummary {
  campaign_reference: string;
  short_reference?: string;
  description: string | null;
  brand_name: string | null;
  brand_identity_id: string | null;
  start_date: string | null;
  end_date: string | null;
  internal_notes: string | null;
  show_dates: boolean;
  show_brand: boolean;
  platforms: string[];
}

export interface CampaignInput {
  name: string;
  description?: string;
  hashtag?: string;
  brandName?: string;
  startDate?: string;
  endDate?: string;
  internalNotes?: string;
  platforms: string[];
  concealProvider: boolean;
}

export interface CampaignUpdate extends CampaignInput {
  showDates: boolean;
  showBrand: boolean;
  visibility: CampaignVisibility;
}

export interface CampaignDirectory {
  items: CampaignSummary[];
  limit: number;
  offset: number;
  total: number;
}

export interface CampaignPlatform {
  code: string;
  name: string;
  default_metric: string;
}

function isRecord(
  value: unknown
): value is Record<string, unknown> {
  return typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value);
}

function isUuid(value: unknown): value is string {
  return typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

function requireUuid(value: string): void {
  if (!isUuid(value)) {
    throw new Error('Invalid campaign or organisation identifier.');
  }
}

function nullableString(
  value: unknown
): value is string | null {
  return value === null || typeof value === 'string';
}

function isVersion(value: unknown): value is number {
  return typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 1;
}

function isCampaignSummary(
  value: unknown
): value is CampaignSummary {
  if (!isRecord(value)) return false;

  return isUuid(value.id) &&
    isUuid(value.organisation_id) &&
    typeof value.name === 'string' &&
    nullableString(value.hashtag) &&
    (
      value.status === 'draft' ||
      value.status === 'published' ||
      value.status === 'archived'
    ) &&
    (
      value.visibility === 'public' ||
      value.visibility === 'private'
    ) &&
    typeof value.conceal_provider === 'boolean' &&
    typeof value.accepting_claims === 'boolean' &&
    isVersion(value.version) &&
    typeof value.created_at === 'string' &&
    typeof value.updated_at === 'string';
}

function isCampaignDetails(
  value: unknown
): value is CampaignDetails {
  if (!isRecord(value)) return false;

  const summary = isCampaignSummary(value);

  return summary &&
    typeof value.campaign_reference === 'string' &&
    /^RC-[A-F0-9]{32}$/.test(value.campaign_reference) &&
    (
      value.short_reference === undefined ||
      (
        typeof value.short_reference === 'string' &&
        /^[A-HJ-NP-Z2-9]{3}-[A-HJ-NP-Z2-9]{3}$/.test(value.short_reference)
      )
    ) &&
    nullableString(value.description) &&
    nullableString(value.brand_name) &&
    (
      value.brand_identity_id === null ||
      isUuid(value.brand_identity_id)
    ) &&
    nullableString(value.start_date) &&
    nullableString(value.end_date) &&
    nullableString(value.internal_notes) &&
    typeof value.show_dates === 'boolean' &&
    typeof value.show_brand === 'boolean' &&
    Array.isArray(value.platforms) &&
    value.platforms.every(
      item => typeof item === 'string'
    );
}

function validateDetails(
  value: unknown,
  organisationId: string,
  campaignId?: string
): CampaignDetails {
  if (
    !isCampaignDetails(value) ||
    value.organisation_id !== organisationId ||
    (campaignId !== undefined && value.id !== campaignId)
  ) {
    throw new Error('Unexpected campaign response.');
  }

  return value;
}

function optional(value?: string): string | null {
  return value?.trim() || null;
}

function campaignParameters(input: CampaignInput) {
  return {
    p_name: input.name.trim(),
    p_description: optional(input.description),
    p_hashtag: normaliseCampaignHashtags(input.hashtag),
    p_brand_name: optional(input.brandName),
    p_start_date: optional(input.startDate),
    p_end_date: optional(input.endDate),
    p_internal_notes: optional(input.internalNotes),
    p_platforms: [...new Set(
      input.platforms.map(
        platform => platform.trim().toLowerCase()
      )
    )],
    p_conceal_provider: input.concealProvider,
  };
}

export async function getCampaignPlatforms(
  session: MutationSession
): Promise<CampaignPlatform[]> {
  await assertMutationSession(session);

  const client = createBoundSupabase(session.access_token);

  const { data, error } =
    await client.rpc('list_external_platforms');

  await assertMutationSession(session);

  if (error) throw new Error(error.message);

  if (
    !Array.isArray(data) ||
    !data.every(
      item => isRecord(item) &&
        typeof item.code === 'string' &&
        typeof item.name === 'string' &&
        typeof item.default_metric === 'string'
    )
  ) {
    throw new Error('Unexpected platform catalogue response.');
  }

  return data as CampaignPlatform[];
}

export async function getOrganisationCampaigns(
  session: MutationSession,
  organisationId: string,
  limit = 20,
  offset = 0
): Promise<CampaignDirectory> {
  requireUuid(organisationId);

  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 50 ||
    !Number.isInteger(offset) ||
    offset < 0 ||
    offset > 10000
  ) {
    throw new Error('Invalid campaign pagination.');
  }

  await assertMutationSession(session);

  const client = createBoundSupabase(session.access_token);

  const { data, error } = await client.rpc(
    'get_organisation_campaigns',
    {
      p_organisation_id: organisationId,
      p_limit: limit,
      p_offset: offset,
    }
  );

  await assertMutationSession(session);

  if (error) throw new Error(error.message);

  if (
    !isRecord(data) ||
    !Array.isArray(data.items) ||
    !data.items.every(
      item => isCampaignSummary(item) &&
        item.organisation_id === organisationId
    ) ||
    data.limit !== limit ||
    data.offset !== offset ||
    typeof data.total !== 'number' ||
    !Number.isSafeInteger(data.total) ||
    data.total < 0 ||
    data.items.length > limit
  ) {
    throw new Error('Unexpected campaign directory response.');
  }

  return {
    items: data.items as CampaignSummary[],
    limit,
    offset,
    total: data.total,
  };
}

export async function getOrganisationCampaign(
  session: MutationSession,
  organisationId: string,
  campaignId: string
): Promise<CampaignDetails> {
  requireUuid(organisationId);
  requireUuid(campaignId);

  await assertMutationSession(session);

  const client = createBoundSupabase(session.access_token);

  const { data, error } = await client.rpc(
    'get_organisation_campaign',
    {
      p_organisation_id: organisationId,
      p_campaign_id: campaignId,
    }
  );

  await assertMutationSession(session);

  if (error) throw new Error(error.message);

  return validateDetails(
    data, organisationId, campaignId
  );
}

export async function createOrganisationCampaign(
  session: MutationSession,
  organisationId: string,
  input: CampaignInput
): Promise<CampaignDetails> {
  requireUuid(organisationId);

  const data = await sessionMutation<unknown>(
    session,
    'create_organisation_campaign',
    {
      p_organisation_id: organisationId,
      ...campaignParameters(input),
    }
  );

  const campaign = validateDetails(data, organisationId);

  if (
    campaign.status !== 'draft' ||
    campaign.visibility !== 'private' ||
    campaign.accepting_claims ||
    campaign.version !== 1
  ) {
    throw new Error('Unexpected campaign creation result.');
  }

  return campaign;
}

export async function updateOrganisationCampaign(
  session: MutationSession,
  organisationId: string,
  campaignId: string,
  expectedVersion: number,
  input: CampaignUpdate
): Promise<CampaignDetails> {
  requireUuid(organisationId);
  requireUuid(campaignId);

  if (!isVersion(expectedVersion)) {
    throw new Error('Invalid campaign version.');
  }

  const data = await sessionMutation<unknown>(
    session,
    'update_organisation_campaign',
    {
      p_organisation_id: organisationId,
      p_campaign_id: campaignId,
      p_expected_version: expectedVersion,
      ...campaignParameters(input),
      p_show_dates: input.showDates,
      p_show_brand: input.showBrand,
      p_visibility: input.visibility,
    }
  );

  const campaign = validateDetails(
    data, organisationId, campaignId
  );

  if (campaign.version !== expectedVersion + 1) {
    throw new Error('Unexpected campaign update version.');
  }

  return campaign;
}

export async function setOrganisationCampaignStatus(
  session: MutationSession,
  organisationId: string,
  campaignId: string,
  expectedVersion: number,
  status: CampaignStatus,
  visibility: CampaignVisibility,
  acceptingClaims: boolean
): Promise<CampaignDetails> {
  requireUuid(organisationId);
  requireUuid(campaignId);

  if (!isVersion(expectedVersion)) {
    throw new Error('Invalid campaign version.');
  }

  const data = await sessionMutation<unknown>(
    session,
    'set_organisation_campaign_status',
    {
      p_organisation_id: organisationId,
      p_campaign_id: campaignId,
      p_expected_version: expectedVersion,
      p_status: status,
      p_visibility: visibility,
      p_accepting_claims: acceptingClaims,
    }
  );

  const campaign = validateDetails(
    data, organisationId, campaignId
  );

  if (
    campaign.version !== expectedVersion + 1 ||
    campaign.status !== status ||
    campaign.visibility !== visibility ||
    campaign.accepting_claims !== acceptingClaims
  ) {
    throw new Error('Unexpected campaign lifecycle result.');
  }

  return campaign;
}
