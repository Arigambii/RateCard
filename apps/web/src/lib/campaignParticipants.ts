import { createBoundSupabase } from './supabase';

import {
  assertMutationSession,
  sessionMutation,
  type MutationSession,
} from './sessionMutation';

export type ParticipantStatus =
  | 'pending'
  | 'accredited'
  | 'declined'
  | 'revoked'
  | 'withdrawn';

export type ReviewDecision =
  | 'accredited'
  | 'declined'
  | 'revoked';

export interface CampaignParticipant {
  id: string;
  campaign_id: string;
  creator_identity_id: string;
  creator_name: string | null;
  creator_handle: string | null;
  status: ParticipantStatus;
  creator_role: string | null;
  contribution_description: string | null;
  claimed_at: string;
  reviewed_at: string | null;
  review_reason: string | null;
  version: number;
}

export interface ParticipantDirectory {
  items: CampaignParticipant[];
  limit: number;
  offset: number;
  total: number;
}

function record(
  value: unknown
): value is Record<string, unknown> {
  return typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value);
}

function uuid(value: unknown): value is string {
  return typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

function nullable(
  value: unknown
): value is string | null {
  return value === null || typeof value === 'string';
}

function version(value: unknown): value is number {
  return typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 1;
}

function status(
  value: unknown
): value is ParticipantStatus {
  return value === 'pending' ||
    value === 'accredited' ||
    value === 'declined' ||
    value === 'revoked' ||
    value === 'withdrawn';
}

function participant(
  value: unknown,
  campaignId: string
): value is CampaignParticipant {
  return record(value) &&
    uuid(value.id) &&
    value.campaign_id === campaignId &&
    uuid(value.creator_identity_id) &&
    nullable(value.creator_name) &&
    nullable(value.creator_handle) &&
    status(value.status) &&
    nullable(value.creator_role) &&
    nullable(value.contribution_description) &&
    typeof value.claimed_at === 'string' &&
    nullable(value.reviewed_at) &&
    nullable(value.review_reason) &&
    version(value.version);
}

export async function getCampaignParticipants(
  session: MutationSession,
  organisationId: string,
  campaignId: string,
  filter: ParticipantStatus | null = 'pending',
  limit = 20,
  offset = 0
): Promise<ParticipantDirectory> {
  if (
    !uuid(organisationId) ||
    !uuid(campaignId) ||
    (filter !== null && !status(filter)) ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 50 ||
    !Number.isInteger(offset) ||
    offset < 0 ||
    offset > 10000
  ) {
    throw new Error('Invalid participant directory request.');
  }

  await assertMutationSession(session);

  const client = createBoundSupabase(session.access_token);

  const { data, error } = await client.rpc(
    'get_campaign_participants',
    {
      p_organisation_id: organisationId,
      p_campaign_id: campaignId,
      p_status: filter,
      p_limit: limit,
      p_offset: offset,
    }
  );

  await assertMutationSession(session);

  if (error) throw new Error(error.message);

  if (
    !record(data) ||
    !Array.isArray(data.items) ||
    !data.items.every(
      item => participant(item, campaignId) &&
        (filter === null || item.status === filter)
    ) ||
    data.limit !== limit ||
    data.offset !== offset ||
    typeof data.total !== 'number' ||
    !Number.isSafeInteger(data.total) ||
    data.total < 0 ||
    data.items.length > limit ||
    data.items.length > data.total ||
    new Set(data.items.map(item => item.id)).size !==
      data.items.length
  ) {
    throw new Error('Unexpected participant directory response.');
  }

  return {
    items: data.items as CampaignParticipant[],
    limit,
    offset,
    total: data.total,
  };
}

export async function reviewCampaignClaim(
  session: MutationSession,
  organisationId: string,
  campaignId: string,
  item: CampaignParticipant,
  decision: ReviewDecision,
  reason: string
): Promise<void> {
  const explanation = reason.trim();

  if (
    !uuid(organisationId) ||
    !uuid(campaignId) ||
    !uuid(item.id) ||
    item.campaign_id !== campaignId ||
    !version(item.version)
  ) {
    throw new Error('Invalid participation record.');
  }

  const allowed =
    (
      item.status === 'pending' &&
      (decision === 'accredited' || decision === 'declined')
    ) ||
    (
      item.status === 'accredited' &&
      decision === 'revoked'
    );

  if (!allowed) {
    throw new Error('Invalid accreditation decision.');
  }

  if (
    explanation.length > 1000 ||
    (decision !== 'accredited' && explanation.length < 10)
  ) {
    throw new Error('Provide a reason of 10 to 1000 characters.');
  }

  const data = await sessionMutation<unknown>(
    session,
    'review_campaign_claim',
    {
      p_organisation_id: organisationId,
      p_campaign_id: campaignId,
      p_participation_id: item.id,
      p_expected_version: item.version,
      p_status: decision,
      p_reason: explanation || null,
    }
  );

  await assertMutationSession(session);

  if (
    !record(data) ||
    data.id !== item.id ||
    data.campaign_id !== campaignId ||
    data.status !== decision ||
    data.version !== item.version + 1
  ) {
    throw new Error('Accreditation result could not be confirmed.');
  }
}