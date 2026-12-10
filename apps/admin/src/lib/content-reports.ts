import 'server-only';

import { createSupabaseServerClient } from './supabase';

export type ReportStatus =
  | 'pending'
  | 'investigating'
  | 'resolved'
  | 'dismissed';

export type ReportSummary = {
  id: string;
  resource_type: string;
  resource_id: string;
  reported_identity_id: string;
  reason: string;
  status: ReportStatus;
  version: number;
  created_at: string;
  updated_at: string;
};

export type ReportDetails = ReportSummary & {
  reporter_identity_id: string;
  details: string;
  evidence: Record<string, unknown>;
  reviewed_by: string | null;
  resolution_note: string | null;
};

export function validReportId(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

export function humanize(value: string) {
  return value.replaceAll('_', ' ');
}

export async function listReports(
  status: ReportStatus | null,
  offset: number
): Promise<ReportSummary[]> {

  const supabase =
    await createSupabaseServerClient();

  const { data, error } = await supabase.rpc(
    'admin_list_content_reports',
    {
      p_status: status,
      p_limit: 30,
      p_offset: offset,
    }
  );

  if (error || !Array.isArray(data)) {
    throw new Error('Unable to retrieve content reports.');
  }

  return data as ReportSummary[];
}

export async function getReport(
  reportId: string
): Promise<ReportDetails> {

  const supabase =
    await createSupabaseServerClient();

  const { data, error } = await supabase.rpc(
    'admin_get_content_report',
    {
      p_report_id: reportId,
    }
  );

  if (error || !data?.id) {
    throw new Error('Report unavailable or access denied.');
  }

  return data as ReportDetails;
}
