import type {
  ProfileStatus,
  ProfileAudience,
  CreatorCategory,
  CreatorMedia,
  CreatorProject,
} from './creators';

export type OrganisationDirectoryEntry = {
  identity_id: string;
  handle: string;
  display_name: string;
  identity_status: ProfileStatus;
  audience: ProfileAudience;
  version: number;
  created_at: string;
  updated_at: string;
  legal_name: string | null;
  website: string | null;
  country_code: string | null;
  active_members: number;
  pending_members: number;
  eligible_owners: number;
  portfolio_count: number | null;
  identity_media_count: number | null;
};

export type OrganisationDirectory = {
  generated_at: string;
  total: number;
  limit: number;
  offset: number;
  organisations: OrganisationDirectoryEntry[];
};

export type OrganisationStatistics = {
  generated_at: string;
  total: number;
  published: number;
  draft: number;
  archived: number;
  without_eligible_owners: number;
  active_memberships: number;
  pending_memberships: number;
  revoked_memberships: number;
  restricted_active_memberships: number;
};

export type OrganisationMembership = {
  user_id: string;
  role: 'owner' | 'admin' | 'member';
  membership_status: 'active' | 'pending' | 'revoked';
  account_status: 'active' | 'suspended' | 'deactivated';
  email: string | null;
  last_sign_in_at: string | null;
  created_at: string;
  updated_at: string;
};

export type OrganisationDetails = {
  identity: {
    id: string;
    handle: string;
    display_name: string;
    bio: string | null;
    kind: string;
    status: ProfileStatus;
    audience: ProfileAudience;
    version: number;
    created_at: string;
    updated_at: string;
  };

  organisation: {
    legal_name: string | null;
    website: string | null;
    country_code: string | null;
    description: string | null;
    created_at: string;
    updated_at: string;
  };

  membership_statistics: {
    total: number;
    active: number;
    pending: number;
    revoked: number;
    owners: number;
    administrators: number;
    members: number;
    eligible_owners: number;
    restricted_active_members: number;
  };

  memberships: OrganisationMembership[] | null;

  categories: CreatorCategory[];

  portfolio: {
    total: number;
    published: number;
    draft: number;
    archived: number;
    projects: Omit<CreatorProject, 'media_count'>[];
  } | null;

  media: {
    identity_media_count: number;
    portfolio_media_count: number;
    identity_media: CreatorMedia[];
  } | null;
};

export type OrganisationQuery = {
  search?: string;
  status?: string;
  audience?: string;
  ownership?: string;
  limit?: number;
  offset?: number;
};