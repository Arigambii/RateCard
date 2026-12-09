export type ProfileStatus =
  | 'draft'
  | 'published'
  | 'archived';

export type ProfileAudience =
  | 'public'
  | 'connections'
  | 'private';

export type CreatorCategory = {
  id: string;
  name: string;
  kind: string;
  active: boolean;
};

export type CreatorDirectoryEntry = {
  identity_id: string;
  handle: string;
  display_name: string;
  profile_status: ProfileStatus;
  audience: ProfileAudience;
  version: number;
  created_at: string;
  updated_at: string;
  headline: string | null;
  city: string | null;
  country_code: string | null;
  availability: string | null;
  user_id: string | null;
  email: string | null;
  account_status: string | null;
  category_count: number;
  portfolio_count: number | null;
  profile_media_count: number | null;
};

export type CreatorDirectory = {
  generated_at: string;
  total: number;
  limit: number;
  offset: number;
  creators: CreatorDirectoryEntry[];
};

export type CreatorFilters = {
  generated_at: string;
  statistics: {
    total: number;
    published: number;
    draft: number;
    archived: number;
    public: number;
    connections: number;
    private: number;
  };
  categories: CreatorCategory[];
};

export type CreatorProject = {
  id: string;
  title: string;
  status: ProfileStatus;
  featured: boolean;
  sort_order: number;
  version: number;
  created_at: string;
  updated_at: string;
  published_at: string | null;
  media_count: number | null;
};

export type CreatorMedia = {
  id: string;
  media_type: string;
  storage_path: string;
  alt_text: string | null;
  created_at: string;
  updated_at: string;
  storage_record_exists: boolean;
};

export type CreatorDetails = {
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

  profile: {
    headline: string | null;
    city: string | null;
    country_code: string | null;
    availability: string | null;
    created_at: string;
    updated_at: string;
  };

  owner: {
    user_id: string;
    auth_subject: string;
    email: string | null;
    status: string;
    created_at: string;
    last_sign_in_at: string | null;
  } | null;

  categories: CreatorCategory[];

  portfolio: {
    total: number;
    published: number;
    draft: number;
    archived: number;
    projects: CreatorProject[];
  } | null;

  media: {
    profile_media_count: number;
    portfolio_media_count: number;
    profile_media: CreatorMedia[];
  } | null;
};

export type CreatorQuery = {
  search?: string;
  status?: string;
  audience?: string;
  accountStatus?: string;
  categoryId?: string;
  limit?: number;
  offset?: number;
};