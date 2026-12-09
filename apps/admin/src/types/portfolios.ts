import type {
  ProfileStatus,
  ProfileAudience,
} from './creators';

export type IdentityKind =
  | 'individual'
  | 'organisation';

export type PortfolioDirectoryEntry = {
  project_id: string;
  identity_id: string;
  title: string;
  client_name: string | null;
  project_status: ProfileStatus;
  featured: boolean;
  version: number;
  start_date: string | null;
  end_date: string | null;
  created_at: string;
  updated_at: string;
  published_at: string | null;
  identity_kind: IdentityKind;
  identity_name: string | null;
  identity_handle: string | null;
  effectively_public: boolean;
  directly_restricted: boolean | null;
  parent_restricted: boolean | null;
  media_count: number | null;
};

export type PortfolioDirectory = {
  generated_at: string;
  total: number;
  limit: number;
  offset: number;
  projects: PortfolioDirectoryEntry[];
};

export type PortfolioStatistics = {
  generated_at: string;
  total: number;
  published: number;
  draft: number;
  archived: number;
  featured: number;
  individual_projects: number;
  organisation_projects: number;
  effectively_public: number;
  published_but_hidden: number;
  directly_restricted: number | null;
  parent_restricted: number | null;
};

export type PortfolioVisibility = {
  effectively_public: boolean;
  project_published: boolean;
  identity_publicly_eligible: boolean;
  organisation_visibility_supported: boolean;
  directly_restricted: boolean | null;
  parent_restricted: boolean | null;
};

export type PortfolioDetails = {
  project: {
    id: string;
    identity_id: string;
    title: string;
    description: string | null;
    client_name: string | null;
    project_url: string | null;
    start_date: string | null;
    end_date: string | null;
    status: ProfileStatus;
    featured: boolean;
    sort_order: number;
    version: number;
    created_at: string;
    updated_at: string;
    published_at: string | null;
  };

  identity_kind: IdentityKind;

  identity: {
    id: string;
    handle: string;
    display_name: string;
    kind: IdentityKind;
    status: ProfileStatus;
    audience: ProfileAudience;
  } | null;

  visibility: PortfolioVisibility;

  media: {
    total: number;
    missing_storage_records: number;
    publicly_eligible: number;
  } | null;
};

export type PortfolioMediaEntry = {
  id: string;
  project_id: string;
  identity_id: string;
  bucket: string;
  storage_path: string;
  alt_text: string | null;
  caption: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
  storage_record_exists: boolean;
  effectively_public: boolean;
  directly_restricted: boolean | null;
};

export type PortfolioMediaDirectory = {
  project_id: string;
  total: number;
  limit: number;
  offset: number;
  media: PortfolioMediaEntry[];
};

export type PortfolioQuery = {
  search?: string;
  status?: string;
  identityKind?: string;
  featured?: boolean | null;
  visibility?: string;
  identityId?: string;
  limit?: number;
  offset?: number;
};