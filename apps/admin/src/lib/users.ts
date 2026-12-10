import 'server-only';

import { notFound } from 'next/navigation';
import { createSupabaseServerClient } from './supabase';

import type {
  AccountStatus,
  UserDirectory,
  UserDetails,
  UserAuditHistory,
} from '@/types/users';

export async function listUsers(options: {
  search?: string;
  status?: AccountStatus;
  limit?: number;
  offset?: number;
}): Promise<UserDirectory> {

  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase.rpc(
    'admin_list_users',
    {
      p_search: options.search || null,
      p_status: options.status || null,
      p_limit: options.limit ?? 25,
      p_offset: options.offset ?? 0,
    }
  );

  if (error || !data) {

    console.error('[ADMIN USERS]', {
      code: error?.code,
      message: error?.message,
    });

    throw new Error('Unable to retrieve users.');
  }

  return data as UserDirectory;
}

export async function getUserDetails(
  userId: string
): Promise<UserDetails> {

  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase.rpc(
    'admin_get_user',
    {
      p_user_id: userId,
    }
  );

  if (error?.code === 'P0002') {
    notFound();
  }

  if (error || !data) {

    console.error('[ADMIN USER DETAILS]', {
      code: error?.code,
      message: error?.message,
    });

    throw new Error('Unable to retrieve account details.');
  }

  return data as UserDetails;
}

export async function getUserAuditHistory(
  userId: string,
  offset = 0
): Promise<UserAuditHistory> {

  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase.rpc(
    'admin_get_user_audit',
    {
      p_user_id: userId,
      p_limit: 50,
      p_offset: offset,
    }
  );

  if (error || !data) {

    console.error('[ADMIN USER AUDIT]', {
      code: error?.code,
      message: error?.message,
    });

    throw new Error('Unable to retrieve audit history.');
  }

  return data as UserAuditHistory;
}