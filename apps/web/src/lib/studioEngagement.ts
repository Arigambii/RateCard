import { supabase } from './supabase';

import type { ComponentProps } from 'react';
import type VerificationBadge from '../components/VerificationBadge';

export type Reaction =
  | 'appreciate'
  | 'inspired'
  | 'impressive'
  | 'collaborate';

export const reactions: {
  value: Reaction;
  label: string;
}[] = [
  { value: 'appreciate', label: 'Appreciate' },
  { value: 'inspired', label: 'Inspired' },
  { value: 'impressive', label: 'Impressive' },
  { value: 'collaborate', label: 'Collaborate' },
];

export type Engagement = {
  counts: Record<Reaction, number>;
  comment_count: number;
  viewer_reaction: Reaction | null;
  viewer_saved: boolean;
  can_interact: boolean;
  can_bookmark: boolean;
  is_owner: boolean;
};

export type StudioComment = {
  comment_id: string;
  parent_id: string | null;
  identity_id: string;
  body: string;
  created_at: string;
  handle: string;
  display_name: string;
  verification_tier:
    ComponentProps<typeof VerificationBadge>['tier'];
  can_remove: boolean;
  reply_count: number;
};

async function rpc<T>(
  name: string,
  args: Record<string, unknown>
): Promise<T> {

  const { data, error } =
    await supabase.rpc(name, args);

  if (error) throw error;

  return data as T;
}

export function getEngagement(postId: string) {
  return rpc<Engagement | null>(
    'get_studio_engagement',
    { p_post_id: postId }
  );
}

export function setReaction(
  postId: string,
  reaction: Reaction | null
) {
  return rpc(
    'set_studio_reaction',
    {
      p_post_id: postId,
      p_reaction: reaction,
    }
  );
}

export function setBookmark(
  postId: string,
  saved: boolean
) {
  return rpc(
    'set_studio_bookmark',
    {
      p_post_id: postId,
      p_saved: saved,
    }
  );
}

export async function getComments(
  postId: string,
  parentId: string | null = null,
  offset = 0
) {
  const data = await rpc<StudioComment[]>(
    'get_studio_comments',
    {
      p_post_id: postId,
      p_parent_id: parentId,
      p_limit: 30,
      p_offset: offset,
    }
  );

  if (!Array.isArray(data)) {
    throw new Error('Invalid comments response.');
  }

  return data;
}

export function addComment(
  postId: string,
  body: string,
  parentId: string | null = null
) {
  const text = body.trim();

  if (
    !text ||
    Array.from(text).length > 2000
  ) {
    throw new Error(
      'Enter between 1 and 2000 characters.'
    );
  }

  return rpc(
    'add_studio_comment',
    {
      p_post_id: postId,
      p_body: text,
      p_parent_id: parentId,
    }
  );
}

export function removeComment(commentId: string) {
  return rpc(
    'remove_studio_comment',
    { p_comment_id: commentId }
  );
}
