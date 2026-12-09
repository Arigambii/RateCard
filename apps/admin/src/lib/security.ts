import 'server-only';

import { createSupabaseServerClient } from './supabase';

import type {
  RoleCatalogue,
  AssignmentDirectory,
} from '@/types/security';

export async function getRoleCatalogue():
  Promise<RoleCatalogue> {

  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase.rpc(
    'admin_list_roles'
  );

  if (error || !data) {
    console.error('[ADMIN ROLE CATALOGUE]', {
      code: error?.code,
      message: error?.message,
    });

    throw new Error(
      'Unable to retrieve administrative roles.'
    );
  }

  return data as RoleCatalogue;
}

export async function listRoleAssignments(options: {
  search?: string;
  role?: string;
  status?: string;
  limit?: number;
  offset?: number;
} = {}): Promise<AssignmentDirectory> {

  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase.rpc(
    'admin_list_assignments',
    {
      p_search: options.search || null,
      p_role: options.role || null,
      p_status: options.status || null,
      p_limit: options.limit ?? 50,
      p_offset: options.offset ?? 0,
    }
  );

  if (error || !data) {
    console.error('[ADMIN ROLE ASSIGNMENTS]', {
      code: error?.code,
      message: error?.message,
    });

    throw new Error(
      'Unable to retrieve administrative assignments.'
    );
  }

  return data as AssignmentDirectory;
}