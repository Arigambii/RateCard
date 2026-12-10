import { supabase } from './supabase';

export const reportTypes = {
  identity: 'Professional profile',
  studio_post: 'Studio post',
  studio_comment: 'Comment',
  direct_message: 'Direct message',
  opportunity: 'Opportunity',
  portfolio_project: 'Portfolio project',
} as const;

export const reportReasons = {
  spam: 'Spam or scam',
  harassment: 'Harassment or abuse',
  impersonation: 'Impersonation',
  copyright: 'Intellectual property infringement',
  inappropriate: 'Inappropriate content',
  misleading: 'Fraudulent or misleading information',
  other: 'Something else',
} as const;

export type ReportType = keyof typeof reportTypes;

export type ReportReason = keyof typeof reportReasons;

export function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

export function reportUrl(
  type: ReportType,
  id: string
) {
  return `/report?type=${encodeURIComponent(type)}&id=${encodeURIComponent(id)}`;
}

export async function resolveReportTarget(
  type: ReportType,
  target: string
): Promise<string> {

  const value = target.trim();

  if (isUuid(value)) return value;

  if (type === 'identity') {

    let handle = value.replace(/^@/, '');

    try {

      const url = new URL(value);

      if (
        url.origin !== window.location.origin
      ) {
        throw new Error('Use a RateCard profile URL.');
      }

      const match =
        url.pathname.match(/^\/u\/([^/]+)\/?$/);

      if (!match) {
        throw new Error('Invalid profile URL.');
      }

      handle = decodeURIComponent(match[1]);

    } catch {

      if (/^https?:\/\//i.test(value)) {
        throw new Error(
          'Use a valid RateCard profile URL.'
        );
      }

    }

    const { data, error } =
      await supabase.rpc(
        'get_public_profile',
        { p_handle: handle }
      );

    if (error) throw error;

    const profile = Array.isArray(data)
      ? data[0]
      : null;

    if (!profile?.identity_id) {
      throw new Error('Profile unavailable.');
    }

    return profile.identity_id;
  }

  if (type === 'studio_post') {

    try {

      const url = new URL(value);

      const match =
        url.pathname.match(/^\/post\/([^/]+)\/?$/);

      if (
        url.origin === window.location.origin &&
        match &&
        isUuid(match[1])
      ) {
        return match[1];
      }

    } catch {
      // Fall through to validation.
    }

  }

  throw new Error(
    'Enter a valid content identifier.'
  );
}

export async function submitReport(
  type: ReportType,
  id: string,
  reason: ReportReason,
  details: string
) {

  const { data, error } =
    await supabase.rpc(
      'submit_content_report',
      {
        p_resource_type: type,
        p_resource_id: id,
        p_reason: reason,
        p_details: details.trim(),
      }
    );

  if (error) throw error;

  if (!data?.report_id) {
    throw new Error('Invalid report response.');
  }

  return data as {
    report_id: string;
    status: 'pending';
  };
}
