import { supabase } from './supabase';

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

export async function getTimeline(
  feed: Feed,
  cursor?: TimelinePost
): Promise<TimelinePost[]> {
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

  // Sign each unique avatar path once per request.
  const avatars = new Map<string, Promise<string | null>>();

  function signAvatar(post: TimelinePost) {
    const path = post.author.avatar_path;

    if (
      !path ||
      !path.startsWith(
        `${post.identity_id}/avatar/`
      )
    ) {
      return Promise.resolve(null);
    }

    const cached = avatars.get(path);

    if (cached) return cached;

    const request = (async () => {
      try {
        const { data, error } =
          await supabase.storage
            .from('identity-media')
            .createSignedUrl(path, 300);

        return error
          ? null
          : data?.signedUrl ?? null;

      } catch {
        return null;
      }
    })();

    avatars.set(path, request);

    return request;
  }

  return Promise.all(
    data.map(async (post) => ({
      ...post,
      author: {
        ...post.author,
        avatar_url: await signAvatar(post),
      },
    }))
  );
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
