import { supabase } from './supabase';

import type { ComponentProps } from 'react';
import type VerificationBadge from '../components/VerificationBadge';

import type {
  CollectionPost,
} from './studioCollections';

export type RecommendedProfessional = {
  identity_id: string;
  handle: string;
  display_name: string;
  headline: string | null;
  verification_tier:
    ComponentProps<typeof VerificationBadge>['tier'];
  avatar_path: string | null;
  avatarUrl?: string | null;
  shared_categories: number;
  reason: string;
};

export type RecommendedPost = CollectionPost & {
  avatar_path: string | null;
  reason: string;
};

export type PersonalizedDiscoveryResult = {
  people: RecommendedProfessional[];
  posts: RecommendedPost[];
};

export async function getPersonalizedDiscovery():
  Promise<PersonalizedDiscoveryResult> {

  const { data, error } = await supabase.rpc(
    'get_personalized_discovery',
    { p_limit: 12 }
  );

  if (error) throw error;

  if (
    !data ||
    !Array.isArray(data.people) ||
    !Array.isArray(data.posts)
  ) {
    throw new Error(
      'Invalid recommendation response.'
    );
  }

  const result =
    data as PersonalizedDiscoveryResult;

  const cache =
    new Map<string, Promise<string | null>>();

  function signAvatar(item: {
    identity_id: string;
    avatar_path: string | null;
  }): Promise<string | null> {

    const path = item.avatar_path;

    if (
      !path ||
      !path.startsWith(
        `${item.identity_id}/avatar/`
      )
    ) {
      return Promise.resolve(null);
    }

    const existing = cache.get(path);

    if (existing) return existing;

    const request = (async () => {

      const { data, error } =
        await supabase.storage
          .from('identity-media')
          .createSignedUrl(path, 300);

      return error
        ? null
        : data?.signedUrl ?? null;

    })();

    cache.set(path, request);

    return request;
  }

  const [people, posts] = await Promise.all([

    Promise.all(
      result.people.map(async (item) => ({
        ...item,
        avatarUrl: await signAvatar(item),
      }))
    ),

    Promise.all(
      result.posts.map(async (item) => ({
        ...item,
        avatarUrl: await signAvatar(item),
      }))
    ),

  ]);

  return { people, posts };
}
