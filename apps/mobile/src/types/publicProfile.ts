import type { VerificationTier } from "../lib/verification";
export type PublicCategory = {
  id: string;
  name: string;
  kind: string;
};

export type PublicProfile = {
  identity_id: string;
  handle: string;
  display_name: string;
  verification_tier?: VerificationTier;
  headline: string | null;
  bio: string | null;
  city: string | null;
  country_code: string | null;
  availability: string;
  categories: PublicCategory[];
};

export type PublicIdentityMedia = {
  media_type: 'avatar' | 'cover';
  storage_path: string;
  alt_text: string | null;
};

export type SignedIdentityMedia =
  PublicIdentityMedia & {
    signedUrl: string;
  };

export type PublicPortfolioMedia = {
  id: string;
  storage_path: string;
  alt_text: string | null;
  caption: string | null;
  sort_order: number;
};

export type SignedPortfolioMedia =
  PublicPortfolioMedia & {
    signedUrl: string;
  };

export type PublicPortfolioProject = {
  project_id: string;
  title: string;
  description: string | null;
  client_name: string | null;
  project_url: string | null;
  start_date: string | null;
  end_date: string | null;
  featured: boolean;
  published_at: string;
  media: PublicPortfolioMedia[];
};

export type SignedPortfolioProject =
  Omit<PublicPortfolioProject, 'media'> & {
    media: SignedPortfolioMedia[];
  };

export type PublicProfileData = {
  profile: PublicProfile;
  identityMedia: SignedIdentityMedia[];
  portfolio: SignedPortfolioProject[];
};
