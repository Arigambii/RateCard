import 'server-only';

import { createSupabaseServerClient } from './supabase';

import type {
  ModerationDetails,
  ModerationResource,
} from '@/types/moderation';

export async function getModerationDetails(
  resourceType: ModerationResource,
  resourceId: string,
  limit = 50,
  offset = 0
): Promise<ModerationDetails> {

  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase.rpc(
    'admin_get_content_moderation',
    {
      p_resource_type: resourceType,
      p_resource_id: resourceId,
      p_limit: limit,
      p_offset: offset,
    }
  );

  if (error || !data) {

    console.error('[ADMIN MODERATION]', {
      code: error?.code,
      message: error?.message,
    });

    throw new Error(
      'Unable to retrieve moderation information.'
    );
  }

  return data as ModerationDetails;
}