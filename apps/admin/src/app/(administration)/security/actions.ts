'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';

import { requirePermission } from '@/lib/admin-auth';
import { createSupabaseServerClient } from '@/lib/supabase';
import { isUuid } from '@/lib/format';

const allowedRoles = [
  'super_admin',
  'platform_admin',
  'support_admin',
  'moderator',
  'auditor',
];

function parseExpiration(value: string): string | null {

  if (!value) return null;

  // Interpret the selected date and time as SAST.
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) {
    throw new Error('Invalid expiration.');
  }

  const parsed = new Date(`${value}:00+02:00`);

  if (Number.isNaN(parsed.getTime())) {
    throw new Error('Invalid expiration.');
  }

  // Reject dates that JavaScript silently normalizes.
  const localTime = new Date(
    parsed.getTime() + 7200000
  ).toISOString().slice(0, 16);

  if (localTime !== value) {
    throw new Error('Invalid expiration.');
  }

  if (parsed.getTime() <= Date.now()) {
    throw new Error('Expiration must be in the future.');
  }

  return parsed.toISOString();
}

export async function manageRole(
  formData: FormData
): Promise<void> {

  const administrator =
    await requirePermission('roles.manage');

  if (!administrator.session.roles.some(
    role => role.code === 'super_admin'
  )) {
    redirect('/security?error=forbidden');
  }

  const operation = String(
    formData.get('operation') ?? ''
  );

  const userId = String(
    formData.get('user_id') ?? ''
  );

  const roleCode = String(
    formData.get('role_code') ?? ''
  );

  const expectedAssignedAt = String(
    formData.get('expected_assigned_at') ?? ''
  );

  const reason = String(
    formData.get('reason') ?? ''
  ).trim();

  const confirmed =
    formData.get('confirmation') === 'on';

  if (!['assign', 'renew', 'revoke'].includes(operation)) {
    redirect('/security?error=invalid');
  }

  if (!isUuid(userId) || !allowedRoles.includes(roleCode)) {
    redirect('/security?error=invalid');
  }

  if (userId === administrator.session.user_id) {
    redirect('/security?error=self');
  }

  if (!confirmed) {
    redirect('/security?error=confirmation');
  }

  if (reason.length < 10 || reason.length > 1000) {
    redirect('/security?error=reason');
  }

  if (
    operation !== 'assign' &&
    (
      !expectedAssignedAt ||
      Number.isNaN(Date.parse(expectedAssignedAt))
    )
  ) {
    redirect('/security?error=stale');
  }

  let expiresAt: string | null = null;

  if (operation !== 'revoke') {

    const duration = String(
      formData.get('duration') ?? ''
    );

    if (duration !== 'permanent' &&
        duration !== 'temporary') {
      redirect('/security?error=expiration');
    }

    if (duration === 'temporary') {

      try {

        expiresAt = parseExpiration(
          String(formData.get('expires_at') ?? '')
        );

      } catch {
        redirect('/security?error=expiration');
      }

      if (!expiresAt || roleCode === 'super_admin') {
        redirect('/security?error=expiration');
      }
    }
  }

  const supabase = await createSupabaseServerClient();

  const baseArguments = {
    p_user_id: userId,
    p_role_code: roleCode,
    p_reason: reason,
  };

  const result = operation === 'assign'

    ? await supabase.rpc(
        'admin_assign_role',
        {
          ...baseArguments,
          p_expires_at: expiresAt,
        }
      )

    : operation === 'renew'

      ? await supabase.rpc(
          'admin_renew_role',
          {
            ...baseArguments,
            p_expected_assigned_at: expectedAssignedAt,
            p_expires_at: expiresAt,
          }
        )

      : await supabase.rpc(
          'admin_revoke_role',
          {
            ...baseArguments,
            p_expected_assigned_at: expectedAssignedAt,
          }
        );

  if (result.error || !result.data) {

    console.error('[ADMIN ROLE MUTATION]', {
      operation,
      code: result.error?.code,
      message: result.error?.message,
    });

    switch (result.error?.code) {
      case '42501':
        redirect('/security?error=forbidden');

      case '23505':
        redirect('/security?error=duplicate');

      case '40001':
        redirect('/security?error=stale');

      case 'P0002':
        redirect('/security?error=missing');

      case '22023':
        redirect('/security?error=invalid');

      default:
        redirect('/security?error=operation');
    }
  }

  revalidatePath('/security');
  revalidatePath('/audit');
  revalidatePath('/users');
  revalidatePath(`/users/${userId}`);
  revalidatePath('/dashboard');
  revalidatePath('/diagnostics');

  redirect(`/security?success=${operation}`);
}