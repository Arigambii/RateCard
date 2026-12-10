'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';

import { requirePermission } from '@/lib/admin-auth';
import { createSupabaseServerClient } from '@/lib/supabase';
import { isUuid } from '@/lib/format';

import {
  isModerationResource,
  moderationResources,
} from '@/lib/moderation-config';

export async function moderateContent(
  formData: FormData
): Promise<void> {

  const administrator =
    await requirePermission('moderation.read');

  const resourceType = String(
    formData.get('resource_type') ?? ''
  );

  const resourceId = String(
    formData.get('resource_id') ?? ''
  );

  const operation = String(
    formData.get('operation') ?? ''
  );

  const restrictionId = String(
    formData.get('restriction_id') ?? ''
  );

  const reason = String(
    formData.get('reason') ?? ''
  ).trim();

  if (
    !isModerationResource(resourceType) ||
    !isUuid(resourceId)
  ) {
    redirect('/creators');
  }

  const destination =
    `/moderation/${resourceType}/${resourceId}`;

  const config = moderationResources[resourceType];

  if (
    !administrator.session.permissions.includes(config.read) ||
    !administrator.session.permissions.includes(config.write)
  ) {
    redirect(`${destination}?error=forbidden`);
  }

  if (
    operation !== 'restrict' &&
    operation !== 'restore'
  ) {
    redirect(`${destination}?error=invalid`);
  }

  if (formData.get('confirmation') !== 'on') {
    redirect(`${destination}?error=confirmation`);
  }

  if (reason.length < 10 || reason.length > 1000) {
    redirect(`${destination}?error=reason`);
  }

  if (
    operation === 'restore' &&
    !isUuid(restrictionId)
  ) {
    redirect(`${destination}?error=stale`);
  }

  if (
    operation === 'restrict' &&
    restrictionId
  ) {
    redirect(`${destination}?error=stale`);
  }

  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase.rpc(
    'admin_set_content_restriction',
    {
      p_resource_type: resourceType,
      p_resource_id: resourceId,
      p_operation: operation,
      p_reason: reason,
      p_expected_restriction_id:
        operation === 'restore'
          ? restrictionId
          : null,
    }
  );

  if (error || !data) {

    console.error('[ADMIN MODERATION MUTATION]', {
      code: error?.code,
      message: error?.message,
    });

    switch (error?.code) {

      case '42501':
        redirect(`${destination}?error=forbidden`);

      case '23505':
        redirect(`${destination}?error=duplicate`);

      case '40001':
        redirect(`${destination}?error=stale`);

      case 'P0002':
        redirect(`${destination}?error=missing`);

      case '22023':
        redirect(`${destination}?error=invalid`);

      default:
        redirect(`${destination}?error=operation`);
    }
  }

  revalidatePath(destination);
  revalidatePath('/media');
  revalidatePath('/media/[resourceType]/[mediaId]', 'page');
  revalidatePath('/portfolios');
  revalidatePath('/portfolios/[projectId]', 'page');
  revalidatePath('/moderation');
  revalidatePath('/creators');
  revalidatePath('/creators/[identityId]', 'page');
  revalidatePath('/audit');
  revalidatePath('/dashboard');
  revalidatePath('/diagnostics');

  redirect(destination);
}