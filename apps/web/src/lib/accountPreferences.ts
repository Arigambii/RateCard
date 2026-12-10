import { supabase } from './supabase';

export type MessagingPreference =
  | 'everyone'
  | 'connections'
  | 'nobody';

export type AccountPreferences = {
  messaging: MessagingPreference;
  notify_follows: boolean;
  notify_connections: boolean;
  notify_reactions: boolean;
  notify_comments: boolean;
  notify_rate_cards: boolean;
  notify_opportunities: boolean;
  version: number;
};

export type NotificationPreference =
  | 'notify_follows'
  | 'notify_connections'
  | 'notify_reactions'
  | 'notify_comments'
  | 'notify_rate_cards'
  | 'notify_opportunities';

export async function assertSettingsViewer(
  viewer: string
) {

  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();

  if (
    error ||
    session?.user.id !== viewer
  ) {
    throw new Error(
      'Your session changed. Sign in again.'
    );
  }
}

export async function getAccountPreferences() {

  const { data, error } =
    await supabase.rpc(
      'get_my_account_preferences'
    );

  if (error) throw error;

  if (
    !data ||
    !Number.isInteger(data.version)
  ) {
    throw new Error(
      'Invalid account preferences.'
    );
  }

  return data as AccountPreferences;
}

export async function saveAccountPreferences(
  preferences: AccountPreferences
) {

  const { data, error } =
    await supabase.rpc(
      'save_my_account_preferences',
      {
        p_expected_version:
          preferences.version,

        p_messaging:
          preferences.messaging,

        p_notify_follows:
          preferences.notify_follows,

        p_notify_connections:
          preferences.notify_connections,

        p_notify_reactions:
          preferences.notify_reactions,

        p_notify_comments:
          preferences.notify_comments,

        p_notify_rate_cards:
          preferences.notify_rate_cards,

        p_notify_opportunities:
          preferences.notify_opportunities,
      }
    );

  if (error) throw error;

  if (
    !data ||
    !Number.isInteger(data.version)
  ) {
    throw new Error(
      'Invalid saved preferences.'
    );
  }

  return data as AccountPreferences;
}

export function settingsError(
  failure: unknown
) {

  return failure &&
    typeof failure === 'object' &&
    'message' in failure

    ? String(failure.message)

    : 'Unable to update your settings.';
}
