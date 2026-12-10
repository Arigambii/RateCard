import { supabase } from './supabase';

import {
  type OwnerPost,
  type PostInput,
  setPostStatus,
} from './studio';

export type MediaType =
  | 'image'
  | 'audio'
  | 'video';

export type MediaRecord = {
  media_id: string;
  post_id: string;
  media_type: MediaType;
  mime_type: string;
  storage_path: string;
  byte_size: number;
  alt_text: string | null;
  sort_order: number;
  signedUrl?: string | null;
};

export type OwnerMedia = Omit<
  MediaRecord,
  'media_id'
> & {
  id: string;
  original_filename: string;
  status: 'pending' | 'ready' | 'removed';
};

export type AttachmentInput = {
  file: File;
  altText?: string;
};

type Reservation = {
  media: OwnerMedia;
  post_version: number;
};

export type UploadProgress = {
  completed: number;
  total: number;
  filename: string;
  stage:
    | 'reserving'
    | 'uploading'
    | 'finalizing'
    | 'publishing'
    | 'complete';
};

const BUCKET = 'studio-media';

const MiB = 1024 * 1024;

export const MAX_ATTACHMENTS = 10;

export const MEDIA_ACCEPT = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'audio/mpeg',
  'audio/mp4',
  'audio/x-m4a',
  'audio/wav',
  'audio/x-wav',
  'video/mp4',
].join(',');

const limits: Record<string, number> = {
  'image/jpeg': 10 * MiB,
  'image/png': 10 * MiB,
  'image/webp': 10 * MiB,
  'audio/mpeg': 25 * MiB,
  'audio/mp4': 25 * MiB,
  'audio/x-m4a': 25 * MiB,
  'audio/wav': 25 * MiB,
  'audio/x-wav': 25 * MiB,
  'video/mp4': 50 * MiB,
};

export class StudioUploadError extends Error {
  draft: OwnerPost | null;

  constructor(
    message: string,
    draft: OwnerPost | null
  ) {
    super(message);
    this.name = 'StudioUploadError';
    this.draft = draft;
  }
}

async function rpc<T>(
  name: string,
  args: Record<string, unknown> = {}
): Promise<T> {

  const { data, error } =
    await supabase.rpc(name, args);

  if (error) throw error;

  return data as T;
}

export function mediaType(file: File): MediaType {
  if (file.type.startsWith('image/')) {
    return 'image';
  }

  if (file.type.startsWith('audio/')) {
    return 'audio';
  }

  return 'video';
}

export function validateAttachments(
  attachments: AttachmentInput[]
) {
  if (attachments.length > MAX_ATTACHMENTS) {
    throw new Error(
      'A post supports up to 10 attachments.'
    );
  }

  let totalBytes = 0;

  for (const { file } of attachments) {

    const limit = limits[file.type];

    if (!limit) {
      throw new Error(
        `Unsupported format: ${file.name}`
      );
    }

    if (
      file.size <= 0 ||
      file.size > limit
    ) {
      throw new Error(
        `Invalid file size: ${file.name}. Maximum ${limit / MiB} MiB.`
      );
    }

    if (file.name.length > 255) {
      throw new Error(
        'Attachment filename is too long.'
      );
    }

    totalBytes += file.size;
  }

  if (totalBytes > 100 * MiB) {
    throw new Error(
      'Attachments exceed the 100 MiB post limit.'
    );
  }
}

export async function getOwnerMedia(
  postId: string
): Promise<OwnerMedia[]> {

  const data = await rpc<OwnerMedia[]>(
    'get_my_studio_media',
    { p_post_id: postId }
  );

  if (!Array.isArray(data)) {
    throw new Error(
      'Invalid attachment response.'
    );
  }

  return data;
}

export async function removeMedia(
  post: OwnerPost,
  mediaId: string
): Promise<OwnerPost> {

  const result = await rpc<{
    post_version: number;
  }>(
    'remove_studio_media',
    {
      p_post_id: post.id,
      p_expected_version: post.version,
      p_media_id: mediaId,
    }
  );

  return {
    ...post,
    version: result.post_version,
  };
}

export async function getPostMedia(
  postIds: string[]
): Promise<MediaRecord[]> {

  if (postIds.length === 0) return [];

  const data = await rpc<MediaRecord[]>(
    'get_studio_media_batch',
    {
      p_post_ids: [...new Set(postIds)],
    }
  );

  if (!Array.isArray(data)) {
    throw new Error(
      'Invalid Studio media response.'
    );
  }

  return data;
}

export async function signStudioMedia(
  record: MediaRecord
): Promise<string | null> {

  const parts =
    record.storage_path.split('/');

  if (
    parts.length !== 3 ||
    parts[1] !== record.post_id ||
    !parts[2].startsWith(
      `${record.media_id}.`
    )
  ) {
    return null;
  }

  const { data, error } =
    await supabase.storage
      .from(BUCKET)
      .createSignedUrl(
        record.storage_path,
        300
      );

  return error
    ? null
    : data?.signedUrl ?? null;
}

export async function saveMediaPost(
  input: PostInput,
  attachments: AttachmentInput[],
  publish: boolean,
  onProgress?: (
    progress: UploadProgress
  ) => void,
  existing?: OwnerPost
): Promise<OwnerPost> {

  validateAttachments(attachments);

  if (
    Array.from(input.body.trim()).length > 5000
  ) {
    throw new Error(
      'Caption exceeds 5000 characters.'
    );
  }

  if (
    !existing &&
    !input.body.trim() &&
    attachments.length === 0
  ) {
    throw new Error(
      'Add text or an attachment.'
    );
  }

  if (
    existing &&
    existing.status !== 'draft'
  ) {
    throw new Error(
      'Attachments can only be changed on drafts.'
    );
  }

  const {
    data: { session },
    error: authError,
  } = await supabase.auth.getSession();

  if (authError) throw authError;

  if (!session) {
    throw new Error('Sign in again.');
  }

  const userId = session.user.id;

  async function checkSession() {

    const {
      data: { session: latest },
      error,
    } = await supabase.auth.getSession();

    if (
      error ||
      latest?.user.id !== userId
    ) {
      throw new Error(
        'Your session changed. Reopen your draft.'
      );
    }
  }

  let draft: OwnerPost | null =
    existing ?? null;

  try {

    await checkSession();

    draft = await rpc<OwnerPost>(
      'save_studio_post',
      {
        p_body: input.body.trim(),
        p_post_type: input.postType,
        p_audience: input.audience,
        p_post_id: existing?.id ?? null,
        p_expected_version:
          existing?.version ?? null,
      }
    );

    const existingMedia =
      await getOwnerMedia(draft.id);

    if (
      existingMedia.length +
        attachments.length > MAX_ATTACHMENTS
    ) {
      throw new Error(
        'The draft already contains attachments.'
      );
    }

    const nextOrder = existingMedia.reduce(
      (highest, item) =>
        Math.max(
          highest,
          item.sort_order + 1
        ),
      0
    );

    for (
      let index = 0;
      index < attachments.length;
      index += 1
    ) {

      const attachment = attachments[index];

      const progress = {
        completed: index,
        total: attachments.length,
        filename: attachment.file.name,
      };

      await checkSession();

      onProgress?.({
        ...progress,
        stage: 'reserving',
      });

      const reserved: Reservation = await rpc<Reservation>(
          'reserve_studio_media',
          {
            p_post_id: draft.id,

            p_expected_version:
              draft.version,

            p_filename:
              attachment.file.name,

            p_mime_type:
              attachment.file.type,

            p_byte_size:
              attachment.file.size,

            p_alt_text:
              attachment.altText ?? null,

            p_sort_order:
              nextOrder + index,
          }
        );

      draft = {
        ...draft,
        version: reserved.post_version,
      };

      try {

        await checkSession();

        onProgress?.({
          ...progress,
          stage: 'uploading',
        });

        const { error: uploadError } =
          await supabase.storage
            .from(BUCKET)
            .upload(
              reserved.media.storage_path,
              attachment.file,
              {
                contentType:
                  attachment.file.type,

                upsert: false,
              }
            );

        if (uploadError) throw uploadError;

        await checkSession();

        onProgress?.({
          ...progress,
          stage: 'finalizing',
        });

        const finalized: Reservation = await rpc<Reservation>(
            'finalize_studio_media',
            {
              p_post_id: draft.id,

              p_expected_version:
                draft.version,

              p_media_id:
                reserved.media.id,
            }
          );

        draft = {
          ...draft,
          version: finalized.post_version,
        };

      } catch (failure) {

        // Best-effort logical removal.
        // Do not mutate after an account switch.

        try {

          await checkSession();

          draft = await removeMedia(
            draft,
            reserved.media.id
          );

        } catch {
          // Owner can recover pending
          // attachments through Create.
        }

        throw failure;
      }

      onProgress?.({
        ...progress,
        completed: index + 1,
        stage: 'complete',
      });
    }

    if (publish) {

      await checkSession();

      onProgress?.({
        completed: attachments.length,
        total: attachments.length,
        filename: '',
        stage: 'publishing',
      });

      draft = await setPostStatus(
        draft,
        'published'
      );
    }

    await checkSession();

    return draft;

  } catch (failure) {

    const message =
      failure &&
      typeof failure === 'object' &&
      'message' in failure
        ? String(failure.message)
        : 'Attachment upload failed.';

    throw new StudioUploadError(
      message,
      draft
    );
  }
}
