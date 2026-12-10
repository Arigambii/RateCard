import 'server-only';

import { notFound } from 'next/navigation';
import { createSupabaseServerClient } from './supabase';

import type {
  OrganisationDirectory,
  OrganisationDetails,
  OrganisationStatistics,
  OrganisationQuery,
} from '@/types/organisations';

export async function listOrganisations(
  options: OrganisationQuery = {}
): Promise<OrganisationDirectory> {

  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase.rpc(
    'admin_list_organisations',
    {
      p_search: options.search || null,
      p_status: options.status || null,
      p_audience: options.audience || null,
      p_ownership: options.ownership || null,
      p_limit: options.limit ?? 25,
      p_offset: options.offset ?? 0,
    }
  );

  if (error || !data) {

    console.error('[ADMIN ORGANISATIONS]', {
      code: error?.code,
    });

    throw new Error(
      'Unable to retrieve organisation records.'
    );
  }

  if (
    typeof data.total !== 'number' ||
    !Array.isArray(data.organisations)
  ) {
    throw new Error('Unexpected organisation response.');
  }

  return data as OrganisationDirectory;
}

export async function getOrganisationDetails(
  identityId: string
): Promise<OrganisationDetails> {

  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase.rpc(
    'admin_get_organisation',
    {
      p_identity_id: identityId,
    }
  );

  if (error?.code === 'P0002') {
    notFound();
  }

  if (error || !data) {

    console.error('[ADMIN ORGANISATION DETAILS]', {
      code: error?.code,
    });

    throw new Error(
      'Unable to retrieve organisation details.'
    );
  }

  if (
    !data.identity ||
    !data.organisation ||
    !data.membership_statistics
  ) {
    throw new Error('Unexpected organisation details.');
  }

  return data as OrganisationDetails;
}

export async function getOrganisationStatistics():
  Promise<OrganisationStatistics> {

  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase.rpc(
    'admin_get_organisation_statistics'
  );

  if (error || !data) {

    console.error('[ADMIN ORGANISATION STATISTICS]', {
      code: error?.code,
    });

    throw new Error(
      'Unable to retrieve organisation statistics.'
    );
  }

  return data as OrganisationStatistics;
}