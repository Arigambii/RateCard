import { supabase } from './supabase';

import type { ComponentProps } from 'react';
import type VerificationBadge from '../components/VerificationBadge';

export type NotificationFilter =
  | 'all'
  | 'unread'
  | 'network'
  | 'activity'
  | 'commercial';

export type NotificationKind =
  | 'follow'
  | 'connection_requested'
  | 'connection_accepted'
  | 'post_reaction'
  | 'post_comment'
  | 'comment_reply'
  | 'rate_card_requested'
  | 'rate_card_approved'
  | 'rate_card_declined'
  | 'opportunity_interest'
  | 'opportunity_shortlisted'
  | 'opportunity_declined'
  | 'opportunity_closed';

export type ActivityNotification = {
  id: string;
  kind: NotificationKind;
  message: string;
  route: string;
  created_at: string;
  read_at: string | null;

  actor: {
    identity_id: string;
    handle: string;
    display_name: string;

    verification_tier:
      ComponentProps<typeof VerificationBadge>['tier'];

    avatar_path: string | null;
    avatarUrl?: string | null;
  };
};

export const NOTIFICATION_PAGE_SIZE = 30;

export const NOTIFICATION_EVENT =
  'ratecard:notifications-changed';

async function rpc<T>(
  name: string,
  args: Record<string, unknown> = {}
): Promise<T> {
  const { data, error } =
    await supabase.rpc(name, args);

  if (error) throw error;

  return data as T;
}

export async function getUnreadCount() {
  const result = await rpc<number>(
    'get_unread_notification_count'
  );

  const count = Number(result);

  if (!Number.isFinite(count) || count < 0) {
    throw new Error('Invalid unread count.');
  }

  return count;
}

export async function getNotifications(
  filter: NotificationFilter,
  offset = 0
): Promise<ActivityNotification[]> {

  const data = await rpc<ActivityNotification[]>(
    'get_my_notifications',
    {
      p_filter: filter,
      p_limit: NOTIFICATION_PAGE_SIZE,
      p_offset: offset,
    }
  );

  if (!Array.isArray(data)) {
    throw new Error('Invalid notification response.');
  }

  const cache =
    new Map<string, Promise<string | null>>();

  function signAvatar(
    item: ActivityNotification
  ) {
    const path = item.actor.avatar_path;

    if (
      !path ||
      !path.startsWith(
        `${item.actor.identity_id}/avatar/`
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

  return Promise.all(
    data.map(async (item) => ({
      ...item,

      actor: {
        ...item.actor,
        avatarUrl: await signAvatar(item),
      },
    }))
  );
}

export async function markRead(id: string) {
  return rpc<boolean>(
    'mark_notification_read',
    { p_notification_id: id }
  );
}

export async function markAllRead() {
  return rpc<number>(
    'mark_all_notifications_read'
  );
}

export function announceNotificationChange() {
  window.dispatchEvent(
    new Event(NOTIFICATION_EVENT)
  );
}

export function safeNotificationRoute(
  route: string
) {

  if (
    /^\/u\/[a-z0-9_]{3,30}$/i.test(route) ||

    /^\/post\/[0-9a-f-]{36}$/i.test(route) ||

    route === '/network?view=incoming' ||

    route === '/rate-card' || route === '/opportunities'
  ) {
    return route;
  }

  return '/notifications';
}
