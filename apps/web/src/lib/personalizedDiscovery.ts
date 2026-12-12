import { supabase } from './supabase';
import { resolveMediaUrls } from './mediaResolver';
import { assertMutationSession } from './sessionMutation';

async function captureAvatarSession() {
  const { data: { session }, error } =
    await supabase.auth.getSession();

  if (error || !session) {
    throw new Error('Please sign in again.');
  }

  return {
    user: { id: session.user.id },
    access_token: session.access_token,
  };
}

function validAvatarPath(item: {
  identity_id: string;
  avatar_path?: string | null;
}): string | null {
  const path = item.avatar_path;

  return typeof path === 'string' &&
    path.startsWith(`${item.identity_id}/avatar/`)
    ? path
    : null;
}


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

  const session = await captureAvatarSession();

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

  await assertMutationSession(session);

  const paths = [...result.people, ...result.posts]
    .map(validAvatarPath)
    .filter((path): path is string => path !== null);

  const urls = await resolveMediaUrls(
    'identity-media',
    paths,
  );

  await assertMutationSession(session);

  function avatarUrl(item: {
    identity_id: string;
    avatar_path?: string | null;
  }): string | null {
    const path = validAvatarPath(item);
    return path ? urls.get(path) ?? null : null;
  }

  return {
    people: result.people.map((item) => ({
      ...item,
      avatarUrl: avatarUrl(item),
    })),
    posts: result.posts.map((item) => ({
      ...item,
      avatarUrl: avatarUrl(item),
    })),
  };
}
