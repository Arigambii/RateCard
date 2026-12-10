import { supabase } from './supabase';

export type Visibility = 'public' | 'on_request' | 'private';
export type CardStatus = 'draft' | 'published' | 'archived';
export type PricingModel = 'fixed' | 'starting_from' | 'quotation';

export type Currency = {
  code: string;
  name: string;
  minor_units: number;
};

export type RateCard = {
  id: string;
  identity_id: string;
  title: string;
  introduction: string | null;
  currency_code: string;
  commercial_terms: string | null;
  visibility: Visibility;
  status: CardStatus;
  version: number;
};

export type Service = {
  id: string;
  name: string;
  description: string | null;
  pricing_model: PricingModel;
  amount: number | string | null;
  billing_unit: string;
  external_account_id: string | null;
  estimated_delivery_days: number | null;
  commercial_terms: string | null;
  status: 'active' | 'archived';
  sort_order: number;
  version: number;
  external_account: {
    account_id: string;
    account_name: string;
    platform_name: string;
    visibility: string;
    status: string;
  } | null;
};

export type PackageItem = {
  service_id: string;
  service_name: string;
  quantity: number;
  notes: string | null;
  sort_order: number;
};

export type ServicePackage = {
  id: string;
  name: string;
  description: string | null;
  pricing_model: PricingModel;
  amount: number | string | null;
  commercial_terms: string | null;
  status: 'active' | 'archived';
  sort_order: number;
  version: number;
  items: PackageItem[];
};

export type RateCardWorkspace = {
  rate_card: RateCard;
  currency_minor_units: number;
  services: Service[];
  packages: ServicePackage[];
};

export type AccessRequest = {
  request_id: string;
  requester_display_name?: string;
  target_handle?: string;
  message: string | null;
  status: string;
  version: number;
  requested_at: string;
  responded_at: string | null;
  grant_id?: string | null;
  expires_at: string | null;
  revoked_at: string | null;
};

export type CardInput = {
  title: string;
  currency: string;
  introduction: string;
  terms: string;
  visibility: Visibility;
};

export type ServiceInput = {
  name: string;
  description: string;
  model: PricingModel;
  amount: string;
  billingUnit: string;
  externalAccountId: string;
  deliveryDays: string;
  terms: string;
  sortOrder: number;
};

export type PackageInput = {
  name: string;
  description: string;
  model: PricingModel;
  amount: string;
  terms: string;
  sortOrder: number;
  items: {
    service_id: string;
    quantity: number;
    notes: string;
  }[];
};

export const visibilityLabels: Record<Visibility, string> = {
  public: 'Public pricing',
  on_request: 'Available on request',
  private: 'Private',
};

export const pricingLabels: Record<PricingModel, string> = {
  fixed: 'Fixed price',
  starting_from: 'Starting from',
  quotation: 'Request quotation',
};

async function rpc<T>(
  name: string,
  args: Record<string, unknown> = {}
): Promise<T> {
  const { data, error } = await supabase.rpc(name, args);

  if (error) throw error;

  return data as T;
}

export async function getCurrentIdentity(): Promise<string | null> {
  const { data: auth, error: authError } =
    await supabase.auth.getUser();

  if (authError || !auth.user) {
    throw new Error('Please sign in again.');
  }

  const { data: account, error: accountError } =
    await supabase
      .from('users')
      .select('id, status')
      .eq('auth_subject', auth.user.id)
      .single();

  if (accountError || !account || account.status !== 'active') {
    throw new Error('An active RateCard account is required.');
  }

  const { data: profile, error: profileError } =
    await supabase
      .from('individual_profiles')
      .select('identity_id')
      .eq('user_id', account.id)
      .maybeSingle();

  if (profileError) throw profileError;

  return profile?.identity_id ?? null;
}

export function listCurrencies() {
  return rpc<Currency[]>('list_rate_card_currencies');
}

export function getMyRateCard(identityId: string) {
  return rpc<RateCardWorkspace | null>(
    'get_my_rate_card',
    { p_identity_id: identityId }
  );
}

export function saveRateCard(
  identityId: string,
  input: CardInput,
  existing?: RateCard
) {
  return rpc<RateCard>('save_rate_card', {
    p_identity_id: identityId,
    p_title: input.title.trim(),
    p_currency_code: input.currency,
    p_introduction: input.introduction.trim() || null,
    p_commercial_terms: input.terms.trim() || null,
    p_visibility: input.visibility,
    p_expected_version: existing?.version ?? null,
  });
}

export function validateAmount(
  value: string,
  model: PricingModel,
  minorUnits: number
): string | null {
  if (model === 'quotation') return null;

  const normalized = value.trim();

  if (!/^\d{1,10}(\.\d{1,3})?$/.test(normalized)) {
    throw new Error('Enter a valid monetary amount.');
  }

  if (
    normalized.split('.')[1]?.length > minorUnits ||
    Number(normalized) > 1000000000
  ) {
    throw new Error('Amount exceeds the supported currency precision or limit.');
  }

  return normalized;
}

export function formatPrice(
  amount: number | string | null,
  model: PricingModel,
  currency: string
): string {
  if (model === 'quotation') return 'On quotation';

  if (amount === null) return 'Unavailable';

  const formatted = new Intl.NumberFormat(
    undefined,
    {
      style: 'currency',
      currency,
    }
  ).format(Number(amount));

  return model === 'starting_from'
    ? `From ${formatted}`
    : formatted;
}

export function saveService(
  workspace: RateCardWorkspace,
  input: ServiceInput,
  existing?: Service
) {
  const amount = validateAmount(
    input.amount,
    input.model,
    workspace.currency_minor_units
  );

  if (!input.name.trim() || !input.billingUnit.trim()) {
    throw new Error('Service name and billing unit are required.');
  }

  const days = input.deliveryDays.trim();

  if (
    days &&
    (!/^\d+$/.test(days) ||
      Number(days) < 1 ||
      Number(days) > 3650)
  ) {
    throw new Error('Delivery must be between 1 and 3650 days.');
  }

  return rpc('save_rate_card_service', {
    p_rate_card_id: workspace.rate_card.id,
    p_expected_card_version: workspace.rate_card.version,
    p_name: input.name.trim(),
    p_pricing_model: input.model,
    p_amount: amount,
    p_billing_unit: input.billingUnit.trim(),
    p_description: input.description.trim() || null,
    p_external_account_id: input.externalAccountId || null,
    p_estimated_delivery_days: days ? Number(days) : null,
    p_commercial_terms: input.terms.trim() || null,
    p_sort_order: input.sortOrder,
    p_service_id: existing?.id ?? null,
    p_expected_service_version: existing?.version ?? null,
  });
}

export function savePackage(
  workspace: RateCardWorkspace,
  input: PackageInput,
  existing?: ServicePackage
) {
  const amount = validateAmount(
    input.amount,
    input.model,
    workspace.currency_minor_units
  );

  if (!input.name.trim() || input.items.length === 0) {
    throw new Error('A package name and at least one service are required.');
  }

  if (
    input.items.length > 50 ||
    input.items.some(
      (item) =>
        !Number.isInteger(item.quantity) ||
        item.quantity < 1 ||
        item.quantity > 10000
    )
  ) {
    throw new Error('Invalid package quantities.');
  }

  return rpc('save_rate_card_package', {
    p_rate_card_id: workspace.rate_card.id,
    p_expected_card_version: workspace.rate_card.version,
    p_name: input.name.trim(),
    p_pricing_model: input.model,
    p_amount: amount,
    p_items: input.items.map((item) => ({
      service_id: item.service_id,
      quantity: item.quantity,
      notes: item.notes.trim() || null,
    })),
    p_description: input.description.trim() || null,
    p_commercial_terms: input.terms.trim() || null,
    p_sort_order: input.sortOrder,
    p_package_id: existing?.id ?? null,
    p_expected_package_version: existing?.version ?? null,
  });
}

export function archiveItem(
  card: RateCard,
  type: 'service' | 'package',
  item: Service | ServicePackage
) {
  return rpc('archive_rate_card_item', {
    p_rate_card_id: card.id,
    p_expected_card_version: card.version,
    p_item_type: type,
    p_item_id: item.id,
    p_expected_item_version: item.version,
  });
}

export function setCardStatus(
  card: RateCard,
  status: CardStatus
) {
  return rpc<RateCard>('set_rate_card_status', {
    p_rate_card_id: card.id,
    p_expected_card_version: card.version,
    p_status: status,
  });
}

export function getIncomingRequests(
  identityId: string,
  offset = 0
) {
  return rpc<AccessRequest[]>('get_my_rate_card_requests', {
    p_identity_id: identityId,
    p_limit: 50,
    p_offset: offset,
  });
}

export function getOutgoingRequests(offset = 0) {
  return rpc<AccessRequest[]>('get_my_requested_rate_cards', {
    p_limit: 50,
    p_offset: offset,
  });
}

export function respondToRequest(
  request: AccessRequest,
  approve: boolean,
  days: number | null
) {
  return rpc('respond_rate_card_access', {
    p_request_id: request.request_id,
    p_expected_version: request.version,
    p_approve: approve,
    p_duration_days: approve ? days : null,
  });
}

export function revokeGrant(grantId: string) {
  return rpc('revoke_rate_card_access', {
    p_grant_id: grantId,
  });
}

export function cancelRequest(request: AccessRequest) {
  return rpc('cancel_rate_card_access_request', {
    p_request_id: request.request_id,
    p_expected_version: request.version,
  });
}
