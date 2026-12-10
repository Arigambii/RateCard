import { supabase } from './supabase';

export const kinds = {
  paid_project: 'Paid project',
  collaboration: 'Collaboration',
  brand_campaign: 'Brand campaign',
  contract: 'Contract work',
  partnership: 'Creative partnership',
} as const;

export type OpportunityKind = keyof typeof kinds;

export type Compensation =
  | 'paid'
  | 'unpaid'
  | 'negotiable';

export type InterestStatus =
  | 'pending'
  | 'shortlisted'
  | 'declined'
  | 'withdrawn';

export type OpportunityView =
  | 'explore'
  | 'mine'
  | 'interested';

export type Opportunity = {
  id: string;
  identity_id: string;
  title: string;
  description: string;
  profession: string;
  kind: OpportunityKind;
  compensation: Compensation;
  location: string | null;
  remote: boolean;
  currency: string | null;
  budget_min: number | null;
  budget_max: number | null;
  status: 'open' | 'closed';
  version: number;
  created_at: string;
  closes_at: string | null;
  restricted: boolean;
  is_owner: boolean;
  is_open: boolean;
  author_handle: string;
  author_name: string;
  viewer_interest_id: string | null;
  viewer_interest_status: InterestStatus | null;
  viewer_interest_version: number | null;
  interest_count: number | null;
};

export type Interest = {
  id: string;
  identity_id: string;
  handle: string;
  display_name: string;
  headline: string | null;
  message: string;
  status: InterestStatus;
  version: number;
  created_at: string;
};

export type OpportunityInput = {
  title: string;
  description: string;
  profession: string;
  kind: OpportunityKind;
  compensation: Compensation;
  location: string;
  remote: boolean;
  currency: string | null;
  budgetMin: number | null;
  budgetMax: number | null;
  closesAt: string | null;
};

export const PAGE_SIZE = 20;

async function rpc<T>(
  name: string,
  args: Record<string, unknown> = {}
): Promise<T> {
  const { data, error } =
    await supabase.rpc(name, args);

  if (error) throw error;

  return data as T;
}

export async function assertViewer(viewer: string) {
  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();

  if (error || session?.user.id !== viewer) {
    throw new Error('Your session changed.');
  }
}

export function getOpportunities(
  view: OpportunityView,
  query: string,
  kind: OpportunityKind | '',
  offset: number
) {
  return rpc<Opportunity[]>(
    'get_opportunities',
    {
      p_view: view,
      p_query: query,
      p_kind: kind || null,
      p_limit: PAGE_SIZE,
      p_offset: offset,
    }
  );
}

export function publishOpportunity(input: OpportunityInput) {
  return rpc<Opportunity>(
    'publish_opportunity',
    {
      p_title: input.title.trim(),
      p_description: input.description.trim(),
      p_profession: input.profession.trim(),
      p_kind: input.kind,
      p_compensation: input.compensation,
      p_location: input.location.trim() || null,
      p_remote: input.remote,
      p_currency: input.currency,
      p_budget_min: input.budgetMin,
      p_budget_max: input.budgetMax,
      p_closes_at: input.closesAt,
    }
  );
}

export function expressInterest(
  id: string,
  message: string
) {
  return rpc(
    'express_opportunity_interest',
    {
      p_opportunity_id: id,
      p_message: message.trim(),
    }
  );
}

export function getInterests(
  id: string,
  offset = 0
) {
  return rpc<Interest[]>(
    'get_opportunity_interests',
    {
      p_opportunity_id: id,
      p_limit: 30,
      p_offset: offset,
    }
  );
}

export function manageInterest(
  id: string,
  version: number,
  action: 'shortlist' | 'decline' | 'withdraw'
) {
  return rpc(
    'manage_opportunity_interest',
    {
      p_interest_id: id,
      p_expected_version: version,
      p_action: action,
    }
  );
}

export function closeOpportunity(item: Opportunity) {
  return rpc(
    'close_opportunity',
    {
      p_opportunity_id: item.id,
      p_expected_version: item.version,
    }
  );
}

export function opportunityError(error: unknown) {
  return error &&
    typeof error === 'object' &&
    'message' in error
      ? String(error.message)
      : 'Unable to complete this action.';
}

export function budgetLabel(item: Opportunity) {
  if (item.compensation === 'unpaid') {
    return 'Unpaid collaboration';
  }

  if (
    !item.currency ||
    (
      item.budget_min === null &&
      item.budget_max === null
    )
  ) {
    return 'Budget to be discussed';
  }

  function format(value: number) {
    try {
      return new Intl.NumberFormat(
        undefined,
        {
          style: 'currency',
          currency: item.currency!,
          maximumFractionDigits: 2,
        }
      ).format(value);
    } catch {
      return `${item.currency} ${value}`;
    }
  }

  if (
    item.budget_min !== null &&
    item.budget_max !== null
  ) {
    if (item.budget_min === item.budget_max) {
      return format(item.budget_min);
    }

    return `${format(item.budget_min)} - ${format(item.budget_max)}`;
  }

  if (item.budget_min !== null) {
    return `From ${format(item.budget_min)}`;
  }

  return `Up to ${format(item.budget_max!)}`;
}
