import { redirect } from 'next/navigation';
import { createSupabaseServerClient } from './supabase';
import type {
  AdminSession,
  AuthenticatedAdministrator,
} from '@/types/admin';

export async function getAdministrativeAuthState() {
  const supabase = await createSupabaseServerClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { status: 'unauthenticated' } as const;
  }

  const { data: eligible, error: eligibilityError } =
    await supabase.rpc('admin_get_mfa_eligibility');

  if (eligibilityError || eligible !== true) {
    return { status: 'unauthorized' } as const;
  }

  const { data: assurance, error: assuranceError } =
    await supabase.auth.mfa.getAuthenticatorAssuranceLevel();

  if (assuranceError || !assurance) {
    return { status: 'unavailable' } as const;
  }

  if (assurance.currentLevel !== 'aal2') {
    return { status: 'mfa_required' } as const;
  }

  const { data, error } =
    await supabase.rpc('admin_get_session');

  if (error || !data) {
    return { status: 'unauthorized' } as const;
  }

  const session = data as AdminSession;

  if (
    typeof session.user_id !== 'string' ||
    !Array.isArray(session.roles) ||
    !session.roles.length ||
    !Array.isArray(session.permissions)
  ) {
    return { status: 'unauthorized' } as const;
  }

  const administrator: AuthenticatedAdministrator = {
    email: user.email ?? '',
    session,
  };

  return {
    status: 'authenticated',
    administrator,
  } as const;
}

export async function getAdministrator():
  Promise<AuthenticatedAdministrator | null> {

  const state = await getAdministrativeAuthState();

  return state.status === 'authenticated'
    ? state.administrator
    : null;
}

export async function requireAdministrator() {
  const state = await getAdministrativeAuthState();

  if (state.status === 'mfa_required') {
    redirect('/mfa');
  }

  if (state.status !== 'authenticated') {
    redirect('/login');
  }

  return state.administrator;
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
