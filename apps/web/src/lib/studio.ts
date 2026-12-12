import { supabase } from './supabase';
import { resolveMediaUrls } from './mediaResolver';

import type { ComponentProps } from 'react';
import type VerificationBadge from '../components/VerificationBadge';

export type PostType =
  | 'general'
  | 'work_in_progress'
  | 'experiment'
  | 'inspiration'
  | 'achievement'
  | 'question';

export type Audience =
  | 'public'
  | 'connections'
  | 'private';

export type PostStatus =
  | 'draft'
  | 'published'
  | 'archived';

export type Feed = 'explore' | 'following';

export type PostInput = {
  body: string;
  postType: PostType;
  audience: Audience;
};

export type OwnerPost = {
  id: string;
  identity_id: string;
  body: string;
  post_type: PostType;
  audience: Audience;
  status: PostStatus;
  version: number;
  created_at: string;
  published_at: string | null;
  edited_at: string | null;
  restricted_at: string | null;
};

export type TimelinePost = {
  post_id: string;
  identity_id: string;
  body: string;
  post_type: PostType;
  audience: Audience;
  published_at: string;
  edited_at: string | null;

  author: {
    handle: string;
    display_name: string;
    verification_tier:
      ComponentProps<typeof VerificationBadge>['tier'];
    avatar_path: string | null;
    avatar_url?: string | null;
  };
};

export const PAGE_SIZE = 20;

export const postTypes: {
  value: PostType;
  label: string;
}[] = [
  { value: 'general', label: 'General' },
  { value: 'work_in_progress', label: 'Work in progress' },
  { value: 'experiment', label: 'Experiment' },
  { value: 'inspiration', label: 'Inspiration' },
  { value: 'achievement', label: 'Achievement' },
  { value: 'question', label: 'Question' },
];

export const audienceLabels: Record<Audience, string> = {
  public: 'Everyone',
  connections: 'Connections only',
  private: 'Only me',
};

async function rpc<T>(
  name: string,
  args: Record<string, unknown> = {}
): Promise<T> {
  const { data, error } =
    await supabase.rpc(name, args);

  if (error) throw error;

  return data as T;
}

export function validatePost(input: PostInput) {
  const length = Array.from(input.body.trim()).length;

  if (length < 1 || length > 5000) {
    throw new Error(
      'Enter between 1 and 5000 characters.'
    );
  }
}

export function publishPost(input: PostInput) {
  validatePost(input);

  return rpc<OwnerPost>('publish_studio_post', {
    p_body: input.body.trim(),
    p_post_type: input.postType,
    p_audience: input.audience,
  });
}

export function savePost(
  input: PostInput,
  existing?: OwnerPost
) {
  validatePost(input);

  return rpc<OwnerPost>('save_studio_post', {
    p_body: input.body.trim(),
    p_post_type: input.postType,
    p_audience: input.audience,
    p_post_id: existing?.id ?? null,
    p_expected_version: existing?.version ?? null,
  });
}

export function setPostStatus(
  post: OwnerPost,
  status: PostStatus
) {
  return rpc<OwnerPost>('set_studio_post_status', {
    p_post_id: post.id,
    p_expected_version: post.version,
    p_status: status,
  });
}

export async function getMyPosts(
  status: PostStatus | null,
  offset = 0
) {
  const data = await rpc<OwnerPost[]>(
    'get_my_studio_posts',
    {
      p_status: status,
      p_limit: PAGE_SIZE,
      p_offset: offset,
    }
  );

  if (!Array.isArray(data)) {
    throw new Error('Invalid Studio workspace response.');
  }

  return data;
}

async function captureTimelineSession() {
  const { data, error } = await supabase.auth.getSession();

  if (error || !data.session) {
    throw new Error('Timeline session unavailable.');
  }

  return {
    userId: data.session.user.id,
    accessToken: data.session.access_token,
  };
}

async function assertTimelineSession(
  expected: Awaited<ReturnType<typeof captureTimelineSession>>,
) {
  const current = await captureTimelineSession();

  if (
    current.userId !== expected.userId ||
    current.accessToken !== expected.accessToken
  ) {
    throw new Error('Session changed during timeline loading.');
  }
}

async function resolveTimelineAvatars(
  posts: TimelinePost[],
): Promise<TimelinePost[]> {
  function validAvatarPath(post: TimelinePost): string | null {
    const path = post.author.avatar_path;

    return (
      typeof path === 'string' &&
      path.startsWith(`${post.identity_id}/avatar/`)
    ) ? path : null;
  }

  const paths = posts.flatMap((post) => {
    const path = validAvatarPath(post);
    return path ? [path] : [];
  });

  const urls = await resolveMediaUrls(
    'identity-media',
    paths,
  );

  return posts.map((post) => {
    const path = validAvatarPath(post);

    return {
      ...post,
      author: {
        ...post.author,
        avatar_url: path
          ? urls.get(path) ?? null
          : null,
      },
    };
  });
}

export async function getTimeline(
  feed: Feed,
  cursor?: TimelinePost
): Promise<TimelinePost[]> {
  const session = await captureTimelineSession();

  const data = await rpc<TimelinePost[]>(
    'get_studio_timeline',
    {
      p_feed: feed,
      p_limit: PAGE_SIZE,
      p_before_at: cursor?.published_at ?? null,
      p_before_id: cursor?.post_id ?? null,
    }
  );

  if (!Array.isArray(data)) {
    throw new Error('Invalid timeline response.');
  }

  await assertTimelineSession(session);

  const posts = await resolveTimelineAvatars(data);

  await assertTimelineSession(session);

  return posts;
}


export function studioError(error: unknown) {
  if (
    error &&
    typeof error === 'object' &&
    'message' in error
  ) {
    return String(error.message);
  }

  return 'Unable to complete this action.';
}

export function initials(name: string) {
  return name.trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('');
}

/**
 * Revalidates access to previously loaded Studio posts.
 * Only IDs still authorised by the database are returned.
 * Errors propagate to the caller so access can fail closed.
 */
export async function revalidateStudioPosts(
  postIds: string[],
): Promise<string[]> {
  const uniqueIds = [...new Set(postIds)];
  const authorisedIds = new Set<string>();
  const batchSize = 100;

  for (let offset = 0; offset < uniqueIds.length; offset += batchSize) {
    const batch = uniqueIds.slice(offset, offset + batchSize);

    const result = await rpc<string[]>("revalidate_studio_posts", {
      p_post_ids: batch,
    });

    if (
      !Array.isArray(result) ||
      result.some(
        (id) => typeof id !== "string" || !batch.includes(id),
      )
    ) {
      throw new Error("Invalid Studio revalidation response.");
    }

    for (const id of result) {
      authorisedIds.add(id);
    }
  }

  return uniqueIds.filter((id) => authorisedIds.has(id));
}

/**
 * Retrieves current metadata for previously loaded timeline posts.
 * Resolves authorised avatars through the shared media resolver.
 * Preserves the original timeline ordering.
 */
export async function revalidateStudioTimeline(
  feed: Feed,
  postIds: string[],
): Promise<TimelinePost[]> {
  const uniqueIds = [...new Set(postIds)];
  const posts = new Map<string, TimelinePost>();
  const batchSize = 100;

  const { data: initial, error: initialError } =
    await supabase.auth.getSession();

  if (initialError || !initial.session) {
    throw new Error('Session unavailable.');
  }

  const userId = initial.session.user.id;
  const accessToken = initial.session.access_token;

  async function assertSession() {
    const { data, error } = await supabase.auth.getSession();

    if (
      error ||
      !data.session ||
      data.session.user.id !== userId ||
      data.session.access_token !== accessToken
    ) {
      throw new Error('Session changed during timeline revalidation.');
    }
  }

  for (let offset = 0; offset < uniqueIds.length; offset += batchSize) {
    await assertSession();

    const batch = uniqueIds.slice(offset, offset + batchSize);

    const result = await rpc<TimelinePost[]>(
      'revalidate_studio_timeline',
      {
        p_feed: feed,
        p_post_ids: batch,
      },
    );

    await assertSession();

    if (!Array.isArray(result)) {
      throw new Error('Invalid timeline revalidation response.');
    }

    for (const post of result) {
      if (
        !post ||
        typeof post.post_id !== 'string' ||
        !batch.includes(post.post_id) ||
        posts.has(post.post_id) ||
        typeof post.identity_id !== 'string' ||
        typeof post.body !== 'string' ||
        typeof post.published_at !== 'string' ||
        !post.author ||
        typeof post.author.handle !== 'string' ||
        typeof post.author.display_name !== 'string'
      ) {
        throw new Error('Invalid timeline post metadata.');
      }

      posts.set(post.post_id, {
        ...post,
        author: {
          ...post.author,
          avatar_url: undefined,
        },
      });
    }
  }

  await assertSession();

  const orderedPosts = uniqueIds.flatMap((id) => {
    const post = posts.get(id);
    return post ? [post] : [];
  });

  const resolvedPosts =
    await resolveTimelineAvatars(orderedPosts);

  await assertSession();

  return resolvedPosts;
}
