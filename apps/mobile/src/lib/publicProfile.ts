import { normalizeVerificationTier } from "./verification";
import { supabase } from './supabase';

import type {
  PublicProfile,
  PublicIdentityMedia,
  PublicPortfolioProject,
  PublicProfileData,
  SignedIdentityMedia,
  SignedPortfolioMedia,
  SignedPortfolioProject,
} from '../types/publicProfile';

export const SIGNED_URL_EXPIRY = 300;
export const PROFILE_REFRESH_INTERVAL = 60000;

// Retrieve a signed URL from an approved storage bucket.

async function createSignedUrl(
  bucket: 'identity-media' | 'portfolio-media',
  path: string
): Promise<string | null> {
  const { data, error } = await supabase.storage
    .from(bucket)
    .createSignedUrl(path, SIGNED_URL_EXPIRY);

  if (error || !data?.signedUrl) {
    return null;
  }

  return data.signedUrl;
}

// Retrieve published identity media.

async function loadIdentityMedia(
  handle: string,
  identityId: string
): Promise<SignedIdentityMedia[]> {
  const { data, error } = await supabase.rpc(
    'get_public_identity_media',
    {
      p_handle: handle,
    }
  );

  if (error) throw error;

  if (!Array.isArray(data)) {
    return [];
  }

  const records = data as PublicIdentityMedia[];

  const results = await Promise.all(
    records.map(
      async (
        item
      ): Promise<SignedIdentityMedia | null> => {
        if (
          item.media_type !== 'avatar' &&
          item.media_type !== 'cover'
        ) {
          return null;
        }

        const expectedPrefix =
          `${identityId}/${item.media_type}/`;

        if (
          typeof item.storage_path !== 'string' ||
          !item.storage_path.startsWith(expectedPrefix)
        ) {
          return null;
        }

        const signedUrl = await createSignedUrl(
          'identity-media',
          item.storage_path
        );

        if (!signedUrl) return null;

        return {
          ...item,
          signedUrl,
        };
      }
    )
  );

  return results.filter(
    (item): item is SignedIdentityMedia =>
      item !== null
  );
}

// Retrieve published portfolio projects and media.

async function loadPublicPortfolio(
  handle: string,
  identityId: string
): Promise<SignedPortfolioProject[]> {
  const { data, error } = await supabase.rpc(
    'get_public_portfolio',
    {
      p_handle: handle,
    }
  );

  if (error) throw error;

  if (!Array.isArray(data)) {
    return [];
  }

  const projects = data as PublicPortfolioProject[];

  return Promise.all(
    projects.map(async (project) => {
      const records = Array.isArray(project.media)
        ? project.media
        : [];

      const results = await Promise.all(
        records.map(
          async (
            item
          ): Promise<SignedPortfolioMedia | null> => {
            const expectedPrefix =
              `${identityId}/${project.project_id}/`;

            if (
              typeof item.storage_path !== 'string' ||
              !item.storage_path.startsWith(expectedPrefix)
            ) {
              return null;
            }

            const signedUrl = await createSignedUrl(
              'portfolio-media',
              item.storage_path
            );

            if (!signedUrl) return null;

            return {
              ...item,
              signedUrl,
            };
          }
        )
      );

      const media = results.filter(
        (item): item is SignedPortfolioMedia =>
          item !== null
      );

      return {
        ...project,
        media,
      };
    })
  );
}

// Main public profile retrieval function.

export async function getPublicProfile(
  handle: string
): Promise<PublicProfileData | null> {
  const normalisedHandle =
    handle.trim().toLowerCase();

  if (!/^[a-z0-9_]{3,30}$/.test(normalisedHandle)) {
    throw new Error('Invalid profile username.');
  }

  const { data, error } = await supabase.rpc(
    'get_public_profile',
    {
      p_handle: normalisedHandle,
    }
  );

  if (error) throw error;

  if (!Array.isArray(data) || data.length === 0) {
    return null;
  }

  const profile = data[0] as PublicProfile;

  if (
    !profile.identity_id ||
    profile.handle !== normalisedHandle
  ) {
    throw new Error('Invalid public profile response.');
  }

  const [identityMedia, portfolio] =
    await Promise.all([
      loadIdentityMedia(
        normalisedHandle,
        profile.identity_id
      ),
      loadPublicPortfolio(
        normalisedHandle,
        profile.identity_id
      ),
    ]);

  return {
    profile: {
      ...profile,
      verification_tier: normalizeVerificationTier(
        profile.verification_tier,
      ),
      categories: Array.isArray(profile.categories)
        ? profile.categories
        : [],
    },
    identityMedia,
    portfolio,
  };
}
