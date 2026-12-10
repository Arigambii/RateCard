import 'server-only';

import { notFound } from 'next/navigation';
import { createSupabaseServerClient } from './supabase';

import type {
  CreatorDirectory,
  CreatorDetails,
  CreatorFilters,
  CreatorQuery,
} from '@/types/creators';

export async function listCreators(
  options: CreatorQuery = {}
): Promise<CreatorDirectory> {

  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase.rpc(
    'admin_list_creators',
    {
      p_search: options.search || null,
      p_status: options.status || null,
      p_audience: options.audience || null,
      p_account_status: options.accountStatus || null,
      p_category_id: options.categoryId || null,
      p_limit: options.limit ?? 25,
      p_offset: options.offset ?? 0,
    }
  );

  if (error || !data) {
    console.error('[ADMIN CREATORS]', {
      code: error?.code,
      message: error?.message,
    });

    throw new Error('Unable to retrieve creator profiles.');
  }

  return data as CreatorDirectory;
}

export async function getCreatorDetails(
  identityId: string
): Promise<CreatorDetails> {

  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase.rpc(
    'admin_get_creator',
    {
      p_identity_id: identityId,
    }
  );

  if (error?.code === 'P0002') {
    notFound();
  }

  if (error || !data) {
    console.error('[ADMIN CREATOR DETAILS]', {
      code: error?.code,
      message: error?.message,
    });

    throw new Error('Unable to retrieve creator details.');
  }

  return data as CreatorDetails;
}

export async function getCreatorFilters():
  Promise<CreatorFilters> {

  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase.rpc(
    'admin_get_creator_filters'
  );

  if (error || !data) {
    console.error('[ADMIN CREATOR FILTERS]', {
      code: error?.code,
      message: error?.message,
    });

    throw new Error('Unable to retrieve creator statistics.');
  }

  return data as CreatorFilters;
}