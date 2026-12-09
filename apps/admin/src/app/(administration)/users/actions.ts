'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';

import { requirePermission } from '@/lib/admin-auth';
import { createSupabaseServerClient } from '@/lib/supabase';
import { isUuid } from '@/lib/format';

export async function changeUserStatus(
  formData: FormData
): Promise<void> {

  const userId = String(formData.get('user_id') ?? '');
  const expected = String(
    formData.get('expected_status') ?? ''
  );
  const target = String(
    formData.get('target_status') ?? ''
  );

  const reason = String(
    formData.get('reason') ?? ''
  ).trim();

  const confirmed =
    formData.get('confirmation') === 'on';

  if (!isUuid(userId)) {
    redirect('/users');
  }

  const accountUrl = `/users/${userId}`;

  if (target !== 'active' && target !== 'suspended') {
    redirect(`${accountUrl}?error=transition`);
  }

  await requirePermission(
    target === 'suspended'
      ? 'users.suspend'
      : 'users.reactivate'
  );

  if (
    (target === 'suspended' && expected !== 'active') ||
    (target === 'active' && expected !== 'suspended')
  ) {
    redirect(`${accountUrl}?error=transition`);
  }

  if (!confirmed) {
    redirect(`${accountUrl}?error=confirmation`);
  }

  if (reason.length < 10 || reason.length > 1000) {
    redirect(`${accountUrl}?error=reason`);
  }

  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase.rpc(
    'admin_set_user_status',
    {
      p_user_id: userId,
      p_expected_status: expected,
      p_status: target,
      p_reason: reason,
    }
  );

  if (error || !data) {

    console.error('[ADMIN ACCOUNT STATUS]', {
      code: error?.code,
      message: error?.message,
    });

    if (error?.code === '40001') {
      redirect(`${accountUrl}?error=stale`);
    }

    if (error?.code === '42501') {
      redirect(`${accountUrl}?error=forbidden`);
    }

    if (error?.code === '22023') {
      redirect(`${accountUrl}?error=transition`);
    }

    redirect(`${accountUrl}?error=operation`);
  }

  revalidatePath('/users');
  revalidatePath('/dashboard');
  revalidatePath('/diagnostics');
  revalidatePath(accountUrl);

  redirect(`${accountUrl}?success=${target}`);
}