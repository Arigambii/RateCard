import { supabase } from './supabase';

export type ConnectionStatus =
  | 'none'
  | 'outgoing_pending'
  | 'incoming_pending'
  | 'connected';

export type ConnectionAction =
  | 'accept'
  | 'decline'
  | 'cancel'
  | 'disconnect';

export type NetworkView =
  | 'followers'
  | 'following'
  | 'connections'
  | 'incoming'
  | 'outgoing';

export type Relationship = {
  identity_id: string;
  is_self: boolean;
  followers_count: number;
  following_count: number;
  connections_count: number;
  viewer_follows: boolean;
  connection_status: ConnectionStatus;
  connection_id: string | null;
  connection_version: number | null;
};

export type NetworkPerson = {
  identity_id: string;
  handle: string;
  display_name: string;
  headline: string | null;
  connection_id: string | null;
  version: number | null;
  relationship_at: string;
};

export type BlockedPerson = {
  identity_id: string;
  display_name: string;
  blocked_at: string;
};

export const NETWORK_PAGE_SIZE = 30;

async function rpc<T>(
  name: string,
  args: Record<string, unknown> = {}
): Promise<T> {
  const { data, error } = await supabase.rpc(
    name,
    args
  );

  if (error) throw error;

  return data as T;
}

export function getRelationship(identityId: string) {
  return rpc<Relationship | null>(
    'get_identity_relationship',
    {
      p_target_identity_id: identityId,
    }
  );
}

export function setFollow(
  identityId: string,
  follow: boolean
) {
  return rpc('set_identity_follow', {
    p_target_identity_id: identityId,
    p_follow: follow,
  });
}

export function requestConnection(identityId: string) {
  return rpc('request_identity_connection', {
    p_target_identity_id: identityId,
  });
}

export function manageConnection(
  connectionId: string,
  version: number,
  action: ConnectionAction
) {
  return rpc('manage_identity_connection', {
    p_connection_id: connectionId,
    p_expected_version: version,
    p_action: action,
  });
}

export function getNetwork(
  view: NetworkView,
  offset = 0
) {
  return rpc<NetworkPerson[]>('get_my_network', {
    p_view: view,
    p_limit: NETWORK_PAGE_SIZE,
    p_offset: offset,
  });
}

export function setBlock(
  identityId: string,
  block: boolean
) {
  return rpc('set_identity_block', {
    p_target_identity_id: identityId,
    p_block: block,
  });
}

export function getBlockedIdentities(offset = 0) {
  return rpc<BlockedPerson[]>(
    'get_my_blocked_identities',
    {
      p_limit: NETWORK_PAGE_SIZE,
      p_offset: offset,
    }
  );
}

export function socialError(error: unknown): string {
  if (
    error &&
    typeof error === 'object' &&
    'message' in error
  ) {
    return String(error.message);
  }

  return 'Unable to complete this action.';
}
