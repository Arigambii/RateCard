import { supabase } from './supabase';
import {
  captureMediaSession,
  assertMediaSession,
  resolvePublicMediaUrls,
} from './publicMediaResolver';

export type DiscoveryCategory = {
  id: string;
  name: string;
  kind: string;
};

import type { ComponentProps } from 'react';
import type VerificationBadge from '../components/VerificationBadge';

export type Professional = {
  verification_tier: ComponentProps<typeof VerificationBadge>['tier'];
  identity_id: string;
  handle: string;
  display_name: string;
  headline: string | null;
  city: string | null;
  country_code: string | null;
  availability: string;
  categories: DiscoveryCategory[];
  avatar_path: string | null;
  avatar_url?: string | null;
};

export const DISCOVERY_PAGE_SIZE = 24;

export async function listDiscoveryCategories():
  Promise<DiscoveryCategory[]> {

  const { data, error } = await supabase.rpc(
    'list_discovery_categories'
  );

  if (error) throw error;

  if (!Array.isArray(data)) {
    throw new Error('Invalid category response.');
  }

  return data as DiscoveryCategory[];
}

export async function discoverProfessionals(
  query: string,
  categoryId: string | null,
  offset = 0
): Promise<Professional[]> {

  const session = await captureMediaSession();

  if (!session) {
    throw new Error('Please sign in again.');
  }

  const { data, error } = await supabase.rpc(
    'discover_professionals',
    {
      p_query: query.trim(),
      p_category_id: categoryId,
      p_limit: DISCOVERY_PAGE_SIZE,
      p_offset: offset,
    }
  );

  if (error) throw error;

  if (!Array.isArray(data)) {
    throw new Error('Invalid discovery response.');
  }

  const professionals = data as Professional[];

  await assertMediaSession(session);

  function avatarPath(person: Professional): string | null {
    const path = person.avatar_path;

    return typeof path === 'string' &&
      path.startsWith(`${person.identity_id}/avatar/`)
      ? path
      : null;
  }

  const paths = professionals
    .map(avatarPath)
    .filter((path): path is string => path !== null);

  const urls = await resolvePublicMediaUrls(
    'identity-media',
    paths,
    session,
  );

  await assertMediaSession(session);

  return professionals.map(person => {
    const path = avatarPath(person);

    return {
      ...person,
      categories: Array.isArray(person.categories)
        ? person.categories
        : [],
      avatar_url: path ? urls.get(path) ?? null : null,
    };
  });
}

export function discoveryError(
  error: unknown
): string {

  if (
    error &&
    typeof error === 'object' &&
    'message' in error
  ) {
    return String(error.message);
  }

  return 'Unable to retrieve professionals.';
}

export function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('');
}

export function availabilityLabel(value: string) {
  switch (value) {
    case 'available':
      return 'Available for work';

    case 'open_to_collaborations':
      return 'Open to collaborations';

    case 'unavailable':
      return 'Currently unavailable';

    default:
      return null;
  }
}
