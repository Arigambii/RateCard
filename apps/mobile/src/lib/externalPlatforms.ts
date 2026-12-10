import { supabase } from './supabase';

export type PlatformVisibility = 'public' | 'private';

export type MetricType =
  | 'followers'
  | 'subscribers'
  | 'monthly_listeners'
  | 'connections'
  | 'members'
  | 'other';

export type MetricSource =
  | 'self_reported'
  | 'platform_synchronized'
  | 'independently_confirmed';

export type ExternalPlatform = {
  code: string;
  name: string;
  default_metric: MetricType;
};

export type AudienceMetric = {
  metric_type: MetricType;
  metric_value: number;
  metric_source: MetricSource;
  custom_metric_label: string | null;
  recorded_at: string;
};

export type PublicExternalAccount = {
  account_id: string;
  platform_code: string | null;
  platform_name: string;
  account_name: string;
  handle: string | null;
  profile_url: string;
  description: string | null;
  sort_order: number;
  metrics: AudienceMetric[];
};

export type ExternalAccount = PublicExternalAccount & {
  identity_id: string;
  visibility: PlatformVisibility;
  status: 'active' | 'archived';
  version: number;
  created_at: string;
  updated_at: string;
};

export type AccountInput = {
  platformCode: string | null;
  customPlatformName: string | null;
  accountName: string;
  handle: string;
  profileUrl: string;
  description: string;
  visibility: PlatformVisibility;
  sortOrder: number;
};

export type AccountMutationResult = {
  account_id: string;
  version: number;
  status: string;
  visibility?: PlatformVisibility;
};

export const metricLabels: Record<MetricType, string> = {
  followers: 'Followers',
  subscribers: 'Subscribers',
  monthly_listeners: 'Monthly listeners',
  connections: 'Connections',
  members: 'Members',
  other: 'Custom metric',
};

export function errorMessage(error: unknown): string {
  if (
    error &&
    typeof error === 'object' &&
    'message' in error
  ) {
    return String(error.message);
  }

  return String(error);
}

export function formatMetric(value: number): string {
  return new Intl.NumberFormat().format(value);
}

export function formatMetricSource(source: MetricSource): string {
  switch (source) {
    case 'platform_synchronized':
      return 'Platform synchronized';

    case 'independently_confirmed':
      return 'Independently confirmed';

    default:
      return 'Self-reported';
  }
}

export function isSafeProfileUrl(value: string): boolean {
  try {
    const url = new URL(value);

    return (
      url.protocol === 'https:' &&
      Boolean(url.hostname) &&
      !url.username &&
      !url.password &&
      !value.includes('\\') &&
      !/\s/.test(value)
    );
  } catch {
    return false;
  }
}

export async function listExternalPlatforms():
  Promise<ExternalPlatform[]> {

  const { data, error } = await supabase.rpc(
    'list_external_platforms'
  );

  if (error) throw error;

  if (!Array.isArray(data)) {
    throw new Error('Invalid platform catalogue response.');
  }

  return data as ExternalPlatform[];
}

export async function getMyExternalPlatforms(
  identityId: string
): Promise<ExternalAccount[]> {

  const { data, error } = await supabase.rpc(
    'get_my_external_platforms',
    { p_identity_id: identityId }
  );

  if (error) throw error;

  if (!Array.isArray(data)) {
    throw new Error('Invalid external account response.');
  }

  return data as ExternalAccount[];
}

export async function getPublicExternalPlatforms(
  handle: string
): Promise<PublicExternalAccount[]> {

  const { data, error } = await supabase.rpc(
    'get_public_external_platforms',
    { p_handle: handle }
  );

  if (error) throw error;

  if (!Array.isArray(data)) {
    throw new Error('Invalid public platform response.');
  }

  return data as PublicExternalAccount[];
}

export async function saveExternalPlatform(
  identityId: string,
  input: AccountInput,
  existing?: ExternalAccount
): Promise<AccountMutationResult> {

  const { data, error } = await supabase.rpc(
    'save_external_platform_account',
    {
      p_identity_id: identityId,
      p_platform_code: input.platformCode,
      p_custom_platform_name: input.customPlatformName,
      p_account_name: input.accountName,
      p_handle: input.handle || null,
      p_profile_url: input.profileUrl,
      p_description: input.description || null,
      p_visibility: input.visibility,
      p_sort_order: input.sortOrder,
      p_account_id: existing?.account_id ?? null,
      p_expected_version: existing?.version ?? null,
    }
  );

  if (error) throw error;

  return data as AccountMutationResult;
}

export async function recordAudienceMetric(
  accountId: string,
  version: number,
  metricType: MetricType,
  value: number,
  customLabel?: string
): Promise<void> {

  const { error } = await supabase.rpc(
    'record_external_audience_metric',
    {
      p_account_id: accountId,
      p_expected_version: version,
      p_metric_type: metricType,
      p_metric_value: value,
      p_custom_metric_label:
        metricType === 'other'
          ? customLabel?.trim() || null
          : null,
    }
  );

  if (error) throw error;
}

export async function archiveExternalPlatform(
  account: ExternalAccount
): Promise<void> {

  const { error } = await supabase.rpc(
    'archive_external_platform_account',
    {
      p_account_id: account.account_id,
      p_expected_version: account.version,
    }
  );

  if (error) throw error;
}
