import 'server-only';

import { notFound } from 'next/navigation';

import {
  createSupabaseServerClient,
} from './supabase';

import type {
  MediaDirectory,
  MediaEntry,
  MediaQuery,
  MediaResource,
  StorageStatistics,
  UnreferencedDirectory,
  UnreferencedQuery,
} from '@/types/media-storage';

export async function listMedia(
  options: MediaQuery = {}
): Promise<MediaDirectory> {

  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase.rpc(
    'admin_list_media',
    {
      p_search: options.search || null,
      p_resource_type: options.resourceType || null,
      p_integrity: options.integrity || null,
      p_visibility: options.visibility || null,
      p_identity_id: options.identityId || null,
      p_project_id: options.projectId || null,
      p_limit: options.limit ?? 25,
      p_offset: options.offset ?? 0,
    }
  );

  if (
    error ||
    !data ||
    !Array.isArray(data.media) ||
    typeof data.total !== 'number'
  ) {

    console.error('[ADMIN MEDIA DIRECTORY]', {
      code: error?.code,
    });

    throw new Error('Unable to retrieve media records.');
  }

  return data as MediaDirectory;
}

export async function getMediaDetails(
  resourceType: MediaResource,
  mediaId: string
): Promise<MediaEntry> {

  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase.rpc(
    'admin_get_media',
    {
      p_resource_type: resourceType,
      p_media_id: mediaId,
    }
  );

  if (error?.code === 'P0002') {
    notFound();
  }

  if (
    error ||
    !data ||
    data.media_id !== mediaId.toLowerCase() ||
    data.resource_type !== resourceType
  ) {

    console.error('[ADMIN MEDIA DETAILS]', {
      code: error?.code,
    });

    throw new Error('Unable to retrieve media details.');
  }

  return data as MediaEntry;
}

export async function getStorageStatistics():
  Promise<StorageStatistics> {

  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase.rpc(
    'admin_get_storage_statistics'
  );

  if (
    error ||
    !data ||
    !Array.isArray(data.buckets)
  ) {

    console.error('[ADMIN STORAGE STATISTICS]', {
      code: error?.code,
    });

    throw new Error('Unable to retrieve storage statistics.');
  }

  return data as StorageStatistics;
}

export async function listUnreferencedObjects(
  options: UnreferencedQuery = {}
): Promise<UnreferencedDirectory> {

  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase.rpc(
    'admin_list_unreferenced_objects',
    {
      p_bucket: options.bucket || null,
      p_aged_only: options.agedOnly ?? true,
      p_search: options.search || null,
      p_limit: options.limit ?? 25,
      p_offset: options.offset ?? 0,
    }
  );

  if (
    error ||
    !data ||
    !Array.isArray(data.objects) ||
    typeof data.total !== 'number'
  ) {

    console.error('[ADMIN UNREFERENCED OBJECTS]', {
      code: error?.code,
    });

    throw new Error(
      'Unable to retrieve unreferenced storage objects.'
    );
  }

  return data as UnreferencedDirectory;
}