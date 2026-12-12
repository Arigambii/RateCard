import { supabase } from './supabase';

import {
  sessionMutation,
  type MutationSession,
} from './sessionMutation';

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
  session: MutationSession,
  postId: string,
  reaction: Reaction | null
) {
  return sessionMutation(
    session,
    'set_studio_reaction',
    {
      p_post_id: postId,
      p_reaction: reaction,
    }
  );
}

export function setBookmark(
  session: MutationSession,
  postId: string,
  saved: boolean
) {
  return sessionMutation(
    session,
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
  session: MutationSession,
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

  return sessionMutation(
    session,
    'add_studio_comment',
    {
      p_post_id: postId,
      p_body: text,
      p_parent_id: parentId,
    }
  );
}

export function removeComment(
  session: MutationSession,
  commentId: string,
) {
  return sessionMutation(
    session,
    'remove_studio_comment',
    { p_comment_id: commentId }
  );
}

export type StudioReplyTarget = {
  comment_id: string;
  display_name: string;
};

export async function revalidateStudioReplyTarget(
  session: MutationSession,
  postId: string,
  commentId: string,
): Promise<StudioReplyTarget | null> {
  if (!postId.trim() || !commentId.trim()) {
    throw new Error('Invalid reply target.');
  }

  const result = await sessionMutation<unknown>(
    session,
    'revalidate_studio_reply_target',
    {
      p_post_id: postId,
      p_comment_id: commentId,
    },
  );

  if (result === null) {
    return null;
  }

  if (
    typeof result !== 'object' ||
    Array.isArray(result) ||
    !('comment_id' in result) ||
    result.comment_id !== commentId ||
    !('display_name' in result) ||
    typeof result.display_name !== 'string'
  ) {
    throw new Error('Invalid reply-target response.');
  }

  return {
    comment_id: result.comment_id,
    display_name: result.display_name,
  };
}
