import 'server-only';

import { notFound } from 'next/navigation';
import { createSupabaseServerClient } from './supabase';

import type {
  PortfolioDirectory,
  PortfolioDetails,
  PortfolioStatistics,
  PortfolioMediaDirectory,
  PortfolioQuery,
} from '@/types/portfolios';

export async function listPortfolios(
  options: PortfolioQuery = {}
): Promise<PortfolioDirectory> {

  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase.rpc(
    'admin_list_portfolios',
    {
      p_search: options.search || null,
      p_status: options.status || null,
      p_identity_kind: options.identityKind || null,
      p_featured: options.featured ?? null,
      p_visibility: options.visibility || null,
      p_identity_id: options.identityId || null,
      p_limit: options.limit ?? 25,
      p_offset: options.offset ?? 0,
    }
  );

  if (error || !data) {
    console.error('[ADMIN PORTFOLIOS]', {
      code: error?.code,
    });
    throw new Error('Unable to retrieve portfolio projects.');
  }

  if (
    typeof data.total !== 'number' ||
    !Array.isArray(data.projects)
  ) {
    throw new Error('Unexpected portfolio directory response.');
  }

  return data as PortfolioDirectory;
}

export async function getPortfolioDetails(
  projectId: string
): Promise<PortfolioDetails> {

  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase.rpc(
    'admin_get_portfolio',
    {
      p_project_id: projectId,
    }
  );

  if (error?.code === 'P0002') {
    notFound();
  }

  if (error || !data || !data.project || !data.visibility) {

    console.error('[ADMIN PORTFOLIO DETAILS]', {
      code: error?.code,
    });

    throw new Error('Unable to retrieve portfolio details.');
  }

  return data as PortfolioDetails;
}

export async function getPortfolioStatistics():
  Promise<PortfolioStatistics> {

  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase.rpc(
    'admin_get_portfolio_statistics'
  );

  if (error || !data) {

    console.error('[ADMIN PORTFOLIO STATISTICS]', {
      code: error?.code,
    });

    throw new Error('Unable to retrieve portfolio statistics.');
  }

  return data as PortfolioStatistics;
}

export async function listPortfolioMedia(
  projectId: string,
  limit = 25,
  offset = 0
): Promise<PortfolioMediaDirectory> {

  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase.rpc(
    'admin_list_portfolio_media',
    {
      p_project_id: projectId,
      p_limit: limit,
      p_offset: offset,
    }
  );

  if (error?.code === 'P0002') {
    notFound();
  }

  if (error || !data || !Array.isArray(data.media)) {

    console.error('[ADMIN PORTFOLIO MEDIA]', {
      code: error?.code,
    });

    throw new Error('Unable to retrieve portfolio media.');
  }

  return data as PortfolioMediaDirectory;
}