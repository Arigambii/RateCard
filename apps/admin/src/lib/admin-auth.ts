import { redirect } from 'next/navigation';
import { createSupabaseServerClient } from './supabase';
import type {
  AdminSession,
  AuthenticatedAdministrator,
} from '@/types/admin';

export async function getAdministrator():
  Promise<AuthenticatedAdministrator | null> {

  const supabase = await createSupabaseServerClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return null;
  }

  const { data, error } =
    await supabase.rpc('admin_get_session');

  if (error || !data) {
    return null;
  }

  const session = data as AdminSession;

  if (
    typeof session.user_id !== 'string' ||
    !Array.isArray(session.roles) ||
    !session.roles.length ||
    !Array.isArray(session.permissions)
  ) {
    return null;
  }

  return {
    email: user.email ?? '',
    session,
  };
}

export async function requireAdministrator() {
  const administrator = await getAdministrator();

  if (!administrator) {
    redirect('/login');
  }

  return administrator;
}

export async function requirePermission(
  permission: string
) {
  const administrator = await requireAdministrator();

  if (!administrator.session.permissions.includes(permission)) {
    redirect('/forbidden');
  }

  return administrator;
}