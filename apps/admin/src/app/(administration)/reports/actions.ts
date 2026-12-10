'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';

import { requirePermission } from '@/lib/admin-auth';
import { createSupabaseServerClient } from '@/lib/supabase';
import { validReportId } from '@/lib/content-reports';

export async function manageReport(
  formData: FormData
) {

  await requirePermission('reports.manage');

  const id = String(formData.get('report_id') ?? '');
  const version = Number(formData.get('version'));
  const action = String(formData.get('action') ?? '');
  const note = String(formData.get('note') ?? '').trim();

  if (!validReportId(id)) {
    redirect('/reports');
  }

  const destination = `/reports/${id}`;

  if (
    !Number.isInteger(version) ||
    version < 1 ||
    note.length < 10 ||
    note.length > 1000 ||
    formData.get('confirmation') !== 'on'
  ) {
    redirect(`${destination}?error=invalid`);
  }

  if (![
    'investigating',
    'resolved',
    'dismissed',
    'restrict',
  ].includes(action)) {
    redirect(`${destination}?error=invalid`);
  }

  if (action === 'restrict') {
    await requirePermission('reports.enforce');
  }

  const supabase =
    await createSupabaseServerClient();

  const result = action === 'restrict'

    ? await supabase.rpc(
        'admin_restrict_reported_content',
        {
          p_report_id: id,
          p_expected_version: version,
          p_reason: note,
        }
      )

    : await supabase.rpc(
        'admin_manage_content_report',
        {
          p_report_id: id,
          p_expected_version: version,
          p_status: action,
          p_note: note,
        }
      );

  if (result.error) {

    if (result.error.code === '42501') {
      redirect(`${destination}?error=forbidden`);
    }

    if (result.error.code === '40001') {
      redirect(`${destination}?error=stale`);
    }

    redirect(`${destination}?error=operation`);
  }

  revalidatePath('/reports');
  revalidatePath(destination);
  revalidatePath('/audit');
  revalidatePath('/moderation');

  redirect(`${destination}?success=1`);
}
