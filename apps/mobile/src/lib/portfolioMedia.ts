import {
  captureSessionScope,
  assertSessionScope,
  createScopedSupabase,
  type SessionScope,
} from './sessionScope';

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
  projectId: string,
  expectedScope?: SessionScope
): Promise<PortfolioMediaItem[]> {

  if (!identityId || !projectId) {
    throw new Error('Invalid portfolio reference.');
  }

  const scope = expectedScope
    ? Object.freeze({
        userId: expectedScope.userId,
        accessToken: expectedScope.accessToken,
      })
    : await captureSessionScope();

  await assertSessionScope(scope);

  const client = createScopedSupabase(scope);

  const { data, error } = await client
    .from('portfolio_media')
    .select('*')
    .eq('identity_id', identityId)
    .eq('project_id', projectId)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true });

  await assertSessionScope(scope);

  if (error) throw error;

  const records =
    (data ?? []) as PortfolioMediaRecord[];

  const prefix = `${identityId}/${projectId}/`;

  if (
    records.some(record =>
      record.identity_id !== identityId ||
      record.project_id !== projectId ||
      typeof record.storage_path !== 'string' ||
      !record.storage_path.startsWith(prefix) ||
      record.storage_path.split('/').length !== 3 ||
      !record.storage_path.split('/')[2]
    )
  ) {
    throw new Error('Invalid portfolio media response.');
  }

  const items = await Promise.all(
    records.map(async record => ({
      ...record,
      signedUrl: await createMediaSignedUrl(
        BUCKET,
        record.storage_path,
        scope
      ),
    }))
  );

  await assertSessionScope(scope);

  return items;
}

export async function addPortfolioImage(
  identityId: string,
  projectId: string,
  image: SelectedImage,
  altText: string,
  caption: string,
  expectedScope?: SessionScope
): Promise<string> {

  validateAltText(altText);
  validateCaption(caption);

  const scope = expectedScope
    ? Object.freeze({
        userId: expectedScope.userId,
        accessToken: expectedScope.accessToken,
      })
    : await captureSessionScope();

  await assertSessionScope(scope);
  const client = createScopedSupabase(scope);

  await assertSessionScope(scope);

  const { data, error } = await client
    .from('portfolio_media')
    .select('id, sort_order')
    .eq('identity_id', identityId)
    .eq('project_id', projectId);

  await assertSessionScope(scope);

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
    nextSortOrder < 0 ||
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

  let uploadStarted = false;
  let uploadCompleted = false;
  let registrationStarted = false;
  let registrationCompleted = false;

  try {
    await assertSessionScope(scope);

    uploadStarted = true;

    await uploadMedia(
      scope,
      BUCKET,
      storagePath,
      image
    );

    uploadCompleted = true;

    await assertSessionScope(scope);

    registrationStarted = true;

    const {
      data: mediaId,
      error: registrationError,
    } = await client.rpc(
      'register_portfolio_media',
      {
        p_project_id: projectId,
        p_storage_path: storagePath,
        p_alt_text: altText.trim() || null,
        p_caption: caption.trim() || null,
        p_sort_order: nextSortOrder,
      }
    );

    if (!registrationError) {
      registrationCompleted = true;
    }

    await assertSessionScope(scope);

    if (registrationError) {
      throw registrationError;
    }

    if (
      typeof mediaId !== 'string' ||
      !mediaId.trim()
    ) {
      throw new Error(
        'Registration completed, but the media ID could not be verified.'
      );
    }

    return mediaId;

  } catch (error) {
    let message = getMediaError(error);

    if (registrationCompleted) {
      message +=
        ' Registration may already be complete. Refresh before retrying.';

    } else if (registrationStarted) {
      // A dispatched registration may have committed.
      // Do not delete storage when its outcome is uncertain.
      message +=
        ' Registration could not be confirmed. The storage object was retained. Refresh before retrying.';

    } else if (uploadCompleted) {
      // Registration was never dispatched by this operation.
      // Cleanup is allowed only under the initiating session
      // and after checking for an existing reference.

      try {
        await assertSessionScope(scope);

        const {
          data: existingReference,
          error: verificationError,
        } = await client
          .from('portfolio_media')
          .select('id')
          .eq('storage_path', storagePath)
          .maybeSingle();

        await assertSessionScope(scope);

        if (verificationError) {
          throw verificationError;
        }

        if (!existingReference) {
          await removeStorageObject(
            scope,
            BUCKET,
            storagePath
          );
        } else {
          message +=
            ' The image is already referenced. Refresh before retrying.';
        }

      } catch {
        message +=
          ' Automatic storage cleanup could not be verified.';
      }

    } else if (uploadStarted) {
      message +=
        ' The upload outcome may require verification.';
    }

    throw new Error(message);
  }
}

export async function removePortfolioImage(
  item: PortfolioMediaRecord,
  expectedScope?: SessionScope
): Promise<void> {

  const scope = expectedScope
    ? Object.freeze({
        userId: expectedScope.userId,
        accessToken: expectedScope.accessToken,
      })
    : await captureSessionScope();

  await assertSessionScope(scope);
  const client = createScopedSupabase(scope);

  const expectedPrefix =
    `${item.identity_id}/${item.project_id}/`;

  if (
    !item.id ||
    !item.identity_id ||
    !item.project_id ||
    !item.storage_path.startsWith(expectedPrefix)
  ) {
    throw new Error('Invalid portfolio media reference.');
  }

  let removalStarted = false;
  let referenceRemoved = false;

  try {
    await assertSessionScope(scope);

    removalStarted = true;

    const {
      data: removedPath,
      error,
    } = await client.rpc(
      'remove_portfolio_media',
      {
        p_media_id: item.id,
      }
    );

    if (!error) {
      referenceRemoved = true;
    }

    await assertSessionScope(scope);

    if (error) throw error;

    if (
      typeof removedPath !== 'string' ||
      removedPath !== item.storage_path ||
      !removedPath.startsWith(expectedPrefix)
    ) {
      throw new Error(
        'The removed storage path could not be verified.'
      );
    }

    await assertSessionScope(scope);

    const {
      data: currentReference,
      error: verificationError,
    } = await client
      .from('portfolio_media')
      .select('id')
      .eq('storage_path', removedPath)
      .maybeSingle();

    await assertSessionScope(scope);

    if (verificationError) {
      throw verificationError;
    }

    if (currentReference) {
      throw new Error(
        'The image is still referenced. Storage deletion cancelled.'
      );
    }

    await removeStorageObject(
      scope,
      BUCKET,
      removedPath
    );

    await assertSessionScope(scope);

  } catch (error) {
    let message = getMediaError(error);

    if (referenceRemoved) {
      message +=
        ' The database reference was removed, but storage cleanup requires verification.';

    } else if (removalStarted) {
      message +=
        ' The removal outcome could not be confirmed. Refresh before retrying.';
    }

    throw new Error(message);
  }
}
