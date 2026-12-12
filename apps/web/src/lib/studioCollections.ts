import { supabase } from './supabase';
import {
  captureMediaSession,
  assertMediaSession,
  resolvePublicMediaUrls,
} from './publicMediaResolver';

import type { SessionIdentity } from './sessionLifecycle';

import type { ComponentProps } from 'react';
import type VerificationBadge from '../components/VerificationBadge';

import type {
  Audience,
  PostType,
} from './studio';

export type CollectionPost = {
  post_id: string;
  identity_id: string;
  handle: string;
  display_name: string;
  body: string;
  post_type: PostType;
  audience: Audience;
  published_at: string;
  edited_at: string | null;

  verification_tier?:
    ComponentProps<typeof VerificationBadge>['tier'];

  avatarUrl?: string | null;
};

export type SavedPost = {
  post_id: string;
  saved_at: string;
  post: CollectionPost;
};

export const SAVED_PAGE_SIZE = 20;

async function rpc<T>(
  name: string,
  args: Record<string, unknown>
): Promise<T> {
  const { data, error } =
    await supabase.rpc(name, args);

  if (error) throw error;

  return data as T;
}

async function enrichPost(
  post: CollectionPost,
  session: SessionIdentity,
): Promise<CollectionPost> {
  await assertMediaSession(session);

  const { data, error } =
    await supabase.rpc(
      'get_public_profile',
      { p_handle: post.handle }
    );

  if (error) throw error;

  const profile = Array.isArray(data)
    ? data.find(
        (item) =>
          item.identity_id === post.identity_id
      )
    : null;

  await assertMediaSession(session);

  if (!profile) {
    return {
      ...post,
      avatarUrl: null,
    };
  }

  let avatarUrl: string | null = null;

  const mediaResult = await supabase
    .from('identity_media')
    .select('storage_path')
    .eq('identity_id', post.identity_id)
    .eq('media_type', 'avatar')
    .maybeSingle();

  await assertMediaSession(session);

  const path = mediaResult.data?.storage_path;

  if (
    !mediaResult.error &&
    typeof path === 'string' &&
    path.startsWith(
      `${post.identity_id}/avatar/`
    )
  ) {
    const urls = await resolvePublicMediaUrls(
      'identity-media',
      [path],
      session,
    );

    avatarUrl = urls.get(path) ?? null;
  }

  await assertMediaSession(session);

  return {
    ...post,
    verification_tier:
      profile.verification_tier,
    avatarUrl,
  };
}

export async function getSavedPosts(
  offset = 0
): Promise<SavedPost[]> {

  const session = await captureMediaSession();

  if (!session) {
    throw new Error('Please sign in again.');
  }

  const data = await rpc<SavedPost[]>(
    'get_my_studio_bookmarks',
    {
      p_limit: SAVED_PAGE_SIZE,
      p_offset: offset,
    }
  );

  await assertMediaSession(session);

  if (!Array.isArray(data)) {
    throw new Error(
      'Invalid saved posts response.'
    );
  }

  const available = data.filter(
    (item) =>
      item.post &&
      item.post_id === item.post.post_id
  );

  const posts = await Promise.all(
    available.map(async (item) => ({
      ...item,
      post: await enrichPost(item.post, session),
    }))
  );

  await assertMediaSession(session);

  return posts;
}

export async function getSinglePost(
  postId: string
): Promise<CollectionPost | null> {

  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
      .test(postId)
  ) {
    return null;
  }

  const session = await captureMediaSession();

  const post =
    await rpc<CollectionPost | null>(
      'get_studio_post',
      { p_post_id: postId }
    );

  await assertMediaSession(session);

  if (!post || post.post_id !== postId) {
    return null;
  }

  const enriched = await enrichPost(post, session);

  await assertMediaSession(session);

  return enriched;
}
