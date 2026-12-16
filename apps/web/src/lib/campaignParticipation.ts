import { createBoundSupabase } from "./supabase";
import {
  assertMutationSession,
  sessionMutation,
  type MutationSession,
} from "./sessionMutation";

export type ParticipationStatus =
  | "pending"
  | "accredited"
  | "declined"
  | "revoked"
  | "withdrawn";

export interface CampaignParticipation {
  id: string;
  campaign_id: string;
  campaign_name: string;
  description: string | null;
  hashtag: string | null;
  brand_name: string | null;
  start_date: string | null;
  end_date: string | null;
  provider_name: string | null;
  conceal_provider: boolean;
  campaign_visibility: "public" | "private";
  campaign_status: "draft" | "published" | "archived";
  status: ParticipationStatus;
  accreditation_valid: boolean;
  creator_role: string | null;
  contribution_description: string | null;
  visibility: "public" | "private";
  claimed_at: string;
  reviewed_at: string | null;
  version: number;
  platforms: string[];
}

export interface ParticipationPage {
  items: CampaignParticipation[];
  total: number;
  limit: number;
  offset: number;
}

export interface ClaimCampaignInput {
  reference: string;
  creatorRole?: string;
  contributionDescription?: string;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const REFERENCE_PATTERN = /^RC-[A-F0-9]{32}$/;

const PARTICIPATION_STATUSES: readonly string[] = [
  "pending",
  "accredited",
  "declined",
  "revoked",
  "withdrawn",
];

function isRecord(
  value: unknown,
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function isUuid(value: unknown): value is string {
  return (
    typeof value === "string" &&
    UUID_PATTERN.test(value)
  );
}

function isNullableString(
  value: unknown,
): value is string | null {
  return value === null || typeof value === "string";
}

function isPositiveInteger(
  value: unknown,
): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 1
  );
}

function isNonNegativeInteger(
  value: unknown,
): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 0
  );
}

function parseParticipation(
  value: unknown,
): CampaignParticipation {
  if (!isRecord(value)) {
    throw new Error("Invalid campaign participation response.");
  }

  if (
    !isUuid(value.id) ||
    !isUuid(value.campaign_id) ||
    typeof value.campaign_name !== "string" ||
    !isNullableString(value.description) ||
    !isNullableString(value.hashtag) ||
    !isNullableString(value.brand_name) ||
    !isNullableString(value.start_date) ||
    !isNullableString(value.end_date) ||
    !isNullableString(value.provider_name) ||
    typeof value.conceal_provider !== "boolean" ||
    (
      value.campaign_visibility !== "public" &&
      value.campaign_visibility !== "private"
    ) ||
    (
      value.campaign_status !== "draft" &&
      value.campaign_status !== "published" &&
      value.campaign_status !== "archived"
    ) ||
    typeof value.status !== "string" ||
    !PARTICIPATION_STATUSES.includes(value.status) ||
    typeof value.accreditation_valid !== "boolean" ||
    !isNullableString(value.creator_role) ||
    !isNullableString(value.contribution_description) ||
    (
      value.visibility !== "public" &&
      value.visibility !== "private"
    ) ||
    typeof value.claimed_at !== "string" ||
    !isNullableString(value.reviewed_at) ||
    !isPositiveInteger(value.version) ||
    !Array.isArray(value.platforms) ||
    !value.platforms.every(
      (platform: unknown) =>
        typeof platform === "string" &&
        /^[a-z0-9_]{1,40}$/.test(platform),
    )
  ) {
    throw new Error("Invalid campaign participation details.");
  }

  // Fail closed if the server returns an inconsistent
  // accreditation state.

  if (
    value.accreditation_valid &&
    value.status !== "accredited"
  ) {
    throw new Error("Invalid accreditation state.");
  }

  // Defence in depth for confidential providers.

  if (
    value.conceal_provider &&
    (
      value.provider_name !== "Confidential organisation" ||
      value.brand_name !== null
    )
  ) {
    throw new Error("Invalid confidential campaign response.");
  }

  const prohibitedFields = [
    "organisation_id",
    "campaign_reference",
    "internal_notes",
    "reviewed_by",
    "review_reason",
    "created_by",
    "brand_identity_id",
  ];

  if (
    prohibitedFields.some(
      (field) =>
        Object.prototype.hasOwnProperty.call(value, field),
    )
  ) {
    throw new Error("Unexpected private campaign information.");
  }

  // Explicit projection prevents unknown server fields
  // from entering the creator-facing application state.

  return {
    id: value.id,
    campaign_id: value.campaign_id,
    campaign_name: value.campaign_name,
    description: value.description,
    hashtag: value.hashtag,
    brand_name: value.brand_name,
    start_date: value.start_date,
    end_date: value.end_date,
    provider_name: value.provider_name,
    conceal_provider: value.conceal_provider,
    campaign_visibility: value.campaign_visibility,
    campaign_status: value.campaign_status,
    status: value.status as ParticipationStatus,
    accreditation_valid: value.accreditation_valid,
    creator_role: value.creator_role,
    contribution_description: value.contribution_description,
    visibility: value.visibility,
    claimed_at: value.claimed_at,
    reviewed_at: value.reviewed_at,
    version: value.version,
    platforms: [...value.platforms] as string[],
  };
}

function parsePage(
  value: unknown,
  expectedLimit: number,
  expectedOffset: number,
): ParticipationPage {
  if (
    !isRecord(value) ||
    !Array.isArray(value.items) ||
    !isNonNegativeInteger(value.total) ||
    value.limit !== expectedLimit ||
    value.offset !== expectedOffset ||
    value.items.length > expectedLimit
  ) {
    throw new Error("Invalid campaign directory response.");
  }

  const items = value.items.map(parseParticipation);

  if (
    new Set(items.map((item) => item.id)).size !== items.length ||
    new Set(items.map((item) => item.campaign_id)).size !== items.length ||
    items.length > value.total
  ) {
    throw new Error("Inconsistent campaign directory response.");
  }

  return {
    items,
    total: value.total,
    limit: expectedLimit,
    offset: expectedOffset,
  };
}

function validatePagination(
  limit: number,
  offset: number,
): void {
  if (
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > 50 ||
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    offset > 10000
  ) {
    throw new Error("Invalid campaign pagination.");
  }
}

function normaliseOptionalText(
  value: string | undefined,
  maximum: number,
): string | null {
  const normalised = value?.trim() ?? "";

  if (normalised.length > maximum) {
    throw new Error(
      `Campaign information must not exceed ${maximum} characters.`,
    );
  }

  return normalised || null;
}

export async function getMyCampaignClaims(
  session: MutationSession,
  limit = 20,
  offset = 0,
): Promise<ParticipationPage> {
  validatePagination(limit, offset);

  const expected = { ...session };

  await assertMutationSession(expected);

  const client = createBoundSupabase(expected.access_token);

  const { data, error } = await client.rpc(
    "get_my_campaign_claims",
    {
      p_limit: limit,
      p_offset: offset,
    },
  );

  await assertMutationSession(expected);

  if (error) {
    throw new Error(error.message);
  }

  return parsePage(data, limit, offset);
}

export async function claimCampaign(
  session: MutationSession,
  input: ClaimCampaignInput,
): Promise<CampaignParticipation> {
  const reference = input.reference.trim().toUpperCase();

  if (!REFERENCE_PATTERN.test(reference)) {
    throw new Error("Enter a valid campaign reference.");
  }

  const expected = { ...session };

  const result = await sessionMutation<unknown>(
    expected,
    "claim_campaign",
    {
      p_campaign_reference: reference,
      p_creator_role: normaliseOptionalText(
        input.creatorRole,
        150,
      ),
      p_contribution_description: normaliseOptionalText(
        input.contributionDescription,
        3000,
      ),
    },
  );

  await assertMutationSession(expected);

  const participation = parseParticipation(result);

  if (
    participation.status !== "pending" ||
    participation.version !== 1 ||
    participation.visibility !== "private" ||
    participation.accreditation_valid
  ) {
    throw new Error("Unexpected campaign claim state.");
  }

  return participation;
}

export async function withdrawCampaignClaim(
  session: MutationSession,
  participationId: string,
  expectedVersion: number,
): Promise<CampaignParticipation> {
  if (
    !isUuid(participationId) ||
    !isPositiveInteger(expectedVersion)
  ) {
    throw new Error("Invalid campaign participation.");
  }

  const expected = { ...session };

  const result = await sessionMutation<unknown>(
    expected,
    "withdraw_campaign_claim",
    {
      p_participation_id: participationId,
      p_expected_version: expectedVersion,
    },
  );

  await assertMutationSession(expected);

  const participation = parseParticipation(result);

  if (
    participation.id !== participationId ||
    participation.status !== "withdrawn" ||
    participation.version !== expectedVersion + 1 ||
    participation.accreditation_valid
  ) {
    throw new Error("Unexpected withdrawal response.");
  }

  return participation;
}
