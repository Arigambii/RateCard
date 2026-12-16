import { supabase, createBoundSupabase } from './supabase';

import {
  assertMutationSession,
  sessionMutation,
  type MutationSession,
} from './sessionMutation';

export type OrganisationRole =
  | 'owner'
  | 'admin'
  | 'member';

export type OrganisationStatus =
  | 'draft'
  | 'published'
  | 'archived';

export type OrganisationVerificationTier =
  | 'none'
  | 'blue'
  | 'gold'
  | 'platinum';

export type OrganisationSummary = {
  identity_id: string;
  handle: string;
  display_name: string;
  status: OrganisationStatus;
  membership_role: OrganisationRole;
  verification_tier: OrganisationVerificationTier;
  commercially_eligible: boolean;
  campaign_management_allowed: boolean;
};

export type OrganisationDetails =
  OrganisationSummary & {
    legal_name: string;
    website: string | null;
    country_code: string;
    description: string | null;
    audience: string;
    version: number;
    business_email: string | null;
    registration_number: string | null;
    restricted: boolean;
    show_campaign_count: boolean;
  };

export type OrganisationRegistration = {
  handle: string;
  displayName: string;
  legalName: string;
  businessEmail: string;
  countryCode: string;
  registrationNumber?: string;
  website?: string;
  description?: string;
};

function isUuid(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
  );
}

function isRecord(
  value: unknown,
): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value)
  );
}

function isNullableString(value: unknown): boolean {
  return value === null || typeof value === 'string';
}

function isOrganisationSummary(
  value: unknown,
): value is OrganisationSummary {
  if (!isRecord(value)) return false;

  return (
    isUuid(value.identity_id) &&
    typeof value.handle === 'string' &&
    typeof value.display_name === 'string' &&
    ['draft', 'published', 'archived'].includes(
      String(value.status)
    ) &&
    ['owner', 'admin', 'member'].includes(
      String(value.membership_role)
    ) &&
    ['none', 'blue', 'gold', 'platinum'].includes(
      String(value.verification_tier)
    ) &&
    typeof value.commercially_eligible === 'boolean' &&
    typeof value.campaign_management_allowed === 'boolean'
  );
}

function isOrganisationDetails(
  value: unknown,
): value is OrganisationDetails {
  if (!isRecord(value)) return false;
  if (!isOrganisationSummary(value)) return false;

  const record = value as unknown as Record<string, unknown>;

  return (
    typeof record.legal_name === 'string' &&
    isNullableString(record.website) &&
    typeof record.country_code === 'string' &&
    isNullableString(record.description) &&
    typeof record.audience === 'string' &&
    typeof record.version === 'number' &&
    Number.isInteger(record.version) &&
    record.version >= 1 &&
    isNullableString(record.business_email) &&
    isNullableString(record.registration_number) &&
    typeof record.restricted === 'boolean' &&
    typeof record.show_campaign_count === 'boolean'
  );
}

export async function captureOrganisationSession():
  Promise<MutationSession> {

  const { data, error } =
    await supabase.auth.getSession();

  if (error || !data.session) {
    throw new Error('Please sign in again.');
  }

  const session: MutationSession = {
    user: { id: data.session.user.id },
    access_token: data.session.access_token,
  };

  await assertMutationSession(session);

  return session;
}

export async function getMyOrganisations(
  session: MutationSession,
): Promise<OrganisationSummary[]> {

  await assertMutationSession(session);

  const client = createBoundSupabase(
    session.access_token
  );

  const { data, error } = await client.rpc(
    'get_my_organisations'
  );

  await assertMutationSession(session);

  if (error) throw error;

  if (
    !Array.isArray(data) ||
    !data.every(isOrganisationSummary)
  ) {
    throw new Error(
      'Invalid organisation directory response.'
    );
  }

  return data;
}

export async function getMyOrganisation(
  session: MutationSession,
  organisationId: string,
): Promise<OrganisationDetails> {

  if (!isUuid(organisationId)) {
    throw new Error('Invalid organisation.');
  }

  await assertMutationSession(session);

  const client = createBoundSupabase(
    session.access_token
  );

  const { data, error } = await client.rpc(
    'get_my_organisation',
    {
      p_organisation_id: organisationId,
    }
  );

  await assertMutationSession(session);

  if (error) throw error;

  if (
    !isOrganisationDetails(data) ||
    data.identity_id !== organisationId
  ) {
    throw new Error(
      'Invalid organisation details response.'
    );
  }

  return data;
}

export async function registerOrganisation(
  session: MutationSession,
  input: OrganisationRegistration,
): Promise<string> {

  const result = await sessionMutation<unknown>(
    session,
    'create_organisation',
    {
      p_handle: input.handle.trim().toLowerCase(),
      p_display_name: input.displayName.trim(),
      p_legal_name: input.legalName.trim(),
      p_business_email:
        input.businessEmail.trim().toLowerCase(),
      p_country_code:
        input.countryCode.trim().toUpperCase(),
      p_registration_number:
        input.registrationNumber?.trim() || null,
      p_website:
        input.website?.trim() || null,
      p_description:
        input.description?.trim() || null,
    }
  );

  if (!isUuid(result)) {
    throw new Error(
      'Invalid organisation registration response.'
    );
  }

  return result;
}