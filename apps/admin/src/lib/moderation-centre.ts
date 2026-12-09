import 'server-only';

import { createSupabaseServerClient } from './supabase';

import type {
  ModerationDirectory,
  ModerationDirectoryQuery,
} from '@/types/moderation-centre';

export async function listModerationCases(
  options: ModerationDirectoryQuery = {}
): Promise<ModerationDirectory> {

  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase.rpc(
    'admin_list_moderation_cases',
    {
      p_search: options.search || null,
      p_resource_type: options.resourceType || null,
      p_status: options.status || null,
      p_target_state: options.targetState || null,
      p_limit: options.limit ?? 25,
      p_offset: options.offset ?? 0,
    }
  );

  if (error || !data) {

    console.error('[ADMIN MODERATION DIRECTORY]', {
      code: error?.code,
    });

    throw new Error(
      'Unable to retrieve the moderation directory.'
    );
  }

  if (
    typeof data.total !== 'number' ||
    !data.statistics ||
    !Array.isArray(data.cases)
  ) {
    throw new Error(
      'Unexpected moderation directory response.'
    );
  }

  return data as ModerationDirectory;
}