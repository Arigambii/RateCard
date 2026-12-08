import { supabase } from './supabase';

import {
  MAX_PROJECT_IMAGES,
  validateAltText,
  validateCaption,
  createPortfolioPath,
  uploadMedia,
  createMediaSignedUrl,
  removeStorageObject,
  getMediaError,
  type SelectedImage,
} from './media';

const BUCKET = 'portfolio-media' as const;

export type PortfolioMediaRecord = {
  id: string;
  project_id: string;
  identity_id: string;
  storage_path: string;
  alt_text: string | null;
  caption: string | null;
  sort_order: number;
  created_at: string;
};

export type PortfolioMediaItem =
  PortfolioMediaRecord & {
    signedUrl: string | null;
  };

export async function loadPortfolioMedia(
  identityId: string,
  projectId: string
): Promise<PortfolioMediaItem[]> {

  const { data, error } = await supabase
    .from('portfolio_media')
    .select('*')
    .eq('identity_id', identityId)
    .eq('project_id', projectId)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true });

  if (error) throw error;

  const records =
    (data ?? []) as PortfolioMediaRecord[];

  return Promise.all(
    records.map(async record => ({
      ...record,
      signedUrl: await createMediaSignedUrl(
        BUCKET,
        record.storage_path
      ),
    }))
  );
}

export async function addPortfolioImage(
  identityId: string,
  projectId: string,
  image: SelectedImage,
  altText: string,
  caption: string
): Promise<string> {

  validateAltText(altText);
  validateCaption(caption);

  // Retrieve current records before uploading.

  const { data, error } = await supabase
    .from('portfolio_media')
    .select('id, sort_order')
    .eq('identity_id', identityId)
    .eq('project_id', projectId);

  if (error) throw error;

  const existing = data ?? [];

  if (existing.length >= MAX_PROJECT_IMAGES) {
    throw new Error(
      'A maximum of 20 images is permitted per project.'
    );
  }

  const nextSortOrder =
    existing.length === 0
      ? 0
      : Math.max(
          ...existing.map(item => item.sort_order)
        ) + 1;

  if (
    !Number.isSafeInteger(nextSortOrder) ||
    nextSortOrder > 2147483647
  ) {
    throw new Error(
      'Unable to allocate the next display position.'
    );
  }

  const storagePath = createPortfolioPath(
    identityId,
    projectId,
    image
  );

  let uploadCompleted = false;
  let registrationCompleted = false;

  try {
    await uploadMedia(
      BUCKET,
      storagePath,
      image
    );

    uploadCompleted = true;

    const {
      data: mediaId,
      error: registrationError,
    } = await supabase.rpc(
      'register_portfolio_media',
      {
        p_project_id: projectId,
        p_storage_path: storagePath,
        p_alt_text: altText.trim() || null,
        p_caption: caption.trim() || null,
        p_sort_order: nextSortOrder,
      }
    );

    if (registrationError) {
      throw registrationError;
    }

    registrationCompleted = true;

    if (typeof mediaId !== 'string') {
      throw new Error(
        'Registration completed, but the media ID could not be verified.'
      );
    }

    return mediaId;

  } catch (error) {
    let message = getMediaError(error);

    // Compensating cleanup after failed registration.

    if (
      uploadCompleted &&
      !registrationCompleted
    ) {
      try {
        const {
          data: existingReference,
          error: verificationError,
        } = await supabase
          .from('portfolio_media')
          .select('id')
          .eq('storage_path', storagePath)
          .maybeSingle();

        if (verificationError) {
          throw verificationError;
        }

        if (!existingReference) {
          await removeStorageObject(
            BUCKET,
            storagePath
          );
        } else {
          message +=
            ' The image appears to have been registered. Refresh before retrying.';
        }

      } catch {
        message +=
          ' Automatic storage cleanup could not be verified.';
      }
    }

    throw new Error(message);
  }
}

export async function removePortfolioImage(
  item: PortfolioMediaRecord
): Promise<void> {

  let referenceRemoved = false;

  try {
    const {
      data: removedPath,
      error,
    } = await supabase.rpc(
      'remove_portfolio_media',
      {
        p_media_id: item.id,
      }
    );

    if (error) throw error;

    referenceRemoved = true;

    if (
      typeof removedPath !== 'string' ||
      removedPath !== item.storage_path ||
      !removedPath.startsWith(
        `${item.identity_id}/${item.project_id}/`
      )
    ) {
      throw new Error(
        'The removed storage path could not be verified.'
      );
    }

    const {
      data: currentReference,
      error: verificationError,
    } = await supabase
      .from('portfolio_media')
      .select('id')
      .eq('storage_path', removedPath)
      .maybeSingle();

    if (verificationError) {
      throw verificationError;
    }

    if (currentReference) {
      throw new Error(
        'The image is still referenced. Storage deletion cancelled.'
      );
    }

    await removeStorageObject(
      BUCKET,
      removedPath
    );

  } catch (error) {
    throw new Error(
      getMediaError(error) +
      (
        referenceRemoved
          ? ' The database reference was removed, but storage cleanup requires verification.'
          : ''
      )
    );
  }
}
