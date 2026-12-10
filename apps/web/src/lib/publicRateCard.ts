import { supabase } from './supabase';

import type {
  PricingModel,
} from './rateCards';

export type PublicService = {
  service_id: string;
  name: string;
  description: string | null;
  billing_unit: string;
  estimated_delivery_days: number | null;

  external_account: {
    platform_name: string;
    account_name: string;
    handle: string | null;
    profile_url: string;
  } | null;

  pricing_model?: PricingModel;
  amount?: string | null;
  commercial_terms?: string | null;
};

export type PublicPackage = {
  package_id: string;
  name: string;
  description: string | null;

  items: {
    service_id: string;
    service_name: string;
    quantity: number;
    notes?: string | null;
  }[];

  pricing_model?: PricingModel;
  amount?: string | null;
  commercial_terms?: string | null;
};

export type PublicRateCardData = {
  title: string;
  introduction: string | null;
  visibility: 'public' | 'on_request';
  pricing_access: boolean;
  can_request_access: boolean;
  request_pending: boolean;

  currency_code?: string;
  commercial_terms?: string | null;

  services: PublicService[];
  packages: PublicPackage[];
};

export async function getPublicRateCard(
  handle: string
): Promise<PublicRateCardData | null> {
  const { data, error } = await supabase.rpc(
    'get_public_rate_card',
    {
      p_handle: handle.trim().toLowerCase(),
    }
  );

  if (error) throw error;

  if (data === null) return null;

  if (
    typeof data !== 'object' ||
    typeof data.pricing_access !== 'boolean' ||
    !Array.isArray(data.services) ||
    !Array.isArray(data.packages) ||
    !['public', 'on_request'].includes(data.visibility)
  ) {
    throw new Error('Invalid public rate card response.');
  }

  if (
    data.pricing_access &&
    typeof data.currency_code !== 'string'
  ) {
    throw new Error('Invalid currency response.');
  }

  return data as PublicRateCardData;
}

export async function requestRateCardAccess(
  handle: string,
  message: string
): Promise<void> {
  const { error } = await supabase.rpc(
    'request_rate_card_access',
    {
      p_handle: handle.trim().toLowerCase(),
      p_message: message.trim() || null,
    }
  );

  if (error) throw error;
}
