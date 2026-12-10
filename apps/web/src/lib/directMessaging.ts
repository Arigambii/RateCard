import { supabase } from './supabase';

import type { ComponentProps } from 'react';
import type VerificationBadge from '../components/VerificationBadge';

export type ConversationStatus =
  | 'pending'
  | 'accepted'
  | 'declined';

export type ConversationView =
  | 'inbox'
  | 'requests'
  | 'sent';

export type Participant = {
  identity_id: string;
  handle: string;
  display_name: string;
  verification_tier:
    ComponentProps<typeof VerificationBadge>['tier'];
  avatar_path?: string | null;
  avatarUrl?: string | null;
};

export type Conversation = {
  conversation_id: string;
  status: ConversationStatus;
  version: number;
  updated_at: string;
  incoming_request: boolean;
  participant: Participant;
  unread_count: number;
  last_message: {
    body: string;
    created_at: string;
    mine: boolean;
  } | null;
};

export type DirectMessage = {
  message_id: string;
  body: string;
  created_at: string;
  mine: boolean;
  read_at: string | null;
};

export type SendResult = {
  conversation_id: string;
  message_id: string;
  status: ConversationStatus;
  created_at: string;
};

export const CONVERSATION_PAGE_SIZE = 30;
export const MESSAGE_PAGE_SIZE = 50;

export const MESSAGE_EVENT =
  'ratecard:messages-changed';

async function rpc<T>(
  name: string,
  args: Record<string, unknown> = {}
): Promise<T> {
  const { data, error } =
    await supabase.rpc(name, args);

  if (error) throw error;

  return data as T;
}

export async function assertMessageSession(
  expectedUserId: string
) {
  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();

  if (
    error ||
    session?.user.id !== expectedUserId
  ) {
    throw new Error('Your session changed.');
  }
}

async function signParticipant(
  participant: Participant
): Promise<Participant> {

  const path = participant.avatar_path;

  if (
    !path ||
    !path.startsWith(
      `${participant.identity_id}/avatar/`
    )
  ) {
    return participant;
  }

  const { data, error } =
    await supabase.storage
      .from('identity-media')
      .createSignedUrl(path, 300);

  return {
    ...participant,
    avatarUrl: error
      ? null
      : data?.signedUrl ?? null,
  };
}

export async function getConversations(
  view: ConversationView,
  query = '',
  offset = 0
) {

  const data = await rpc<Conversation[]>(
    'get_my_direct_conversations',
    {
      p_view: view,
      p_query: query.trim(),
      p_limit: CONVERSATION_PAGE_SIZE,
      p_offset: offset,
    }
  );

  if (!Array.isArray(data)) {
    throw new Error(
      'Invalid conversation response.'
    );
  }

  return Promise.all(
    data.map(async (item) => ({
      ...item,
      unread_count: Number(item.unread_count),
      participant:
        await signParticipant(item.participant),
    }))
  );
}

export async function findConversation(
  participant: Participant
): Promise<Conversation | null> {

  for (const view of [
    'inbox',
    'requests',
    'sent',
  ] as const) {

    let offset = 0;

    while (offset <= 10000) {

      const items = await getConversations(
        view,
        participant.handle,
        offset
      );

      const match = items.find(
        (item) =>
          item.participant.identity_id ===
          participant.identity_id
      );

      if (match) return match;

      if (
        items.length < CONVERSATION_PAGE_SIZE
      ) break;

      offset += CONVERSATION_PAGE_SIZE;
    }
  }

  return null;
}

export async function resolveParticipant(
  handle: string
): Promise<Participant> {

  const { data, error } =
    await supabase.rpc(
      'get_public_profile',
      { p_handle: handle }
    );

  if (error) throw error;

  const profile = Array.isArray(data)
    ? data[0]
    : null;

  if (!profile?.identity_id) {
    throw new Error(
      'This professional is unavailable.'
    );
  }

  return {
    identity_id: profile.identity_id,
    handle: profile.handle,
    display_name: profile.display_name,
    verification_tier:
      profile.verification_tier,
  };
}

export async function getMessages(
  conversationId: string,
  before?: DirectMessage
) {

  const data = await rpc<DirectMessage[]>(
    'get_direct_messages',
    {
      p_conversation_id: conversationId,
      p_limit: MESSAGE_PAGE_SIZE,

      p_before_at:
        before?.created_at ?? null,

      p_before_id:
        before?.message_id ?? null,
    }
  );

  if (!Array.isArray(data)) {
    throw new Error(
      'Invalid message history response.'
    );
  }

  return data;
}

export function sendMessage(
  targetId: string,
  body: string,
  clientMessageId: string
) {

  const text = body.trim();

  if (
    !text ||
    Array.from(text).length > 5000
  ) {
    throw new Error(
      'Enter between 1 and 5000 characters.'
    );
  }

  return rpc<SendResult>(
    'send_direct_message',
    {
      p_target_identity_id: targetId,
      p_body: text,
      p_client_message_id: clientMessageId,
    }
  );
}

export function respondToRequest(
  conversation: Conversation,
  accept: boolean
) {

  return rpc<{
    conversation_id: string;
    status: ConversationStatus;
    version: number;
  }>(
    'respond_direct_message_request',
    {
      p_conversation_id:
        conversation.conversation_id,

      p_expected_version:
        conversation.version,

      p_accept: accept,
    }
  );
}

export function markMessagesRead(
  conversationId: string,
  throughMessageId: string
) {

  return rpc<number>(
    'mark_direct_messages_read',
    {
      p_conversation_id: conversationId,
      p_through_message_id: throughMessageId,
    }
  );
}

export async function getUnreadMessageCount() {

  const count = Number(
    await rpc<number>(
      'get_unread_direct_message_count'
    )
  );

  if (
    !Number.isFinite(count) ||
    count < 0
  ) {
    throw new Error(
      'Invalid unread message count.'
    );
  }

  return count;
}

export function announceMessageChange() {
  window.dispatchEvent(
    new Event(MESSAGE_EVENT)
  );
}

export function messageError(
  failure: unknown
) {
  return failure &&
    typeof failure === 'object' &&
    'message' in failure
      ? String(failure.message)
      : 'Unable to complete this action.';
}
