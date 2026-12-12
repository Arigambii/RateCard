'use client';

import { optimiseImage } from '../lib/imageOptimiser';
import { createBoundSupabase } from '../lib/supabase';

import {
  useEffect,
  useRef,
  useState,
} from 'react';

import { supabase } from '../lib/supabase';
import {
  captureMediaSession,
  assertMediaSession,
  resolvePublicMediaUrls,
} from '../lib/publicMediaResolver';

type MediaType = 'avatar' | 'cover';

type Props = {
  identityId: string;
  disabled?: boolean;
};

type MediaRecord = {
  id: string;
  identity_id: string;
  media_type: MediaType;
  storage_path: string;
  alt_text: string | null;
  created_at: string;
  updated_at: string;
};

type MediaItem = MediaRecord & {
  signedUrl: string | null;
};

type MediaSelection = {
  file: File | null;
  altText: string;
};

const BUCKET = 'identity-media';

const MAX_FILE_SIZE = 10 * 1024 * 1024;


const ALLOWED_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const MEDIA_TYPES: MediaType[] = [
  'avatar',
  'cover',
];

const EMPTY_SELECTION: MediaSelection = {
  file: null,
  altText: '',
};

export default function IdentityMediaManager({
  identityId,
  disabled = false,
}: Props) {

  const [media, setMedia] =
    useState<MediaItem[]>([]);

  const [avatarSelection, setAvatarSelection] =
    useState<MediaSelection>({
      ...EMPTY_SELECTION,
    });

  const [coverSelection, setCoverSelection] =
    useState<MediaSelection>({
      ...EMPTY_SELECTION,
    });

  const [loading, setLoading] = useState(true);

  const [ready, setReady] = useState(false);

  const [activeOperation, setActiveOperation] =
    useState<string | null>(null);

  const [message, setMessage] = useState('');

  const [success, setSuccess] = useState(false);

  const [refreshKey, setRefreshKey] =
    useState(0);

  const operationInProgress = useRef(false);

  const avatarInput =
    useRef<HTMLInputElement>(null);

  const coverInput =
    useRef<HTMLInputElement>(null);

  const busy =
    disabled || activeOperation !== null;

  // ==================================================
  // ERROR HANDLING
  // ==================================================

  function getErrorMessage(error: unknown): string {
    if (
      error &&
      typeof error === 'object' &&
      'message' in error
    ) {
      return String(error.message);
    }

    return String(error);
  }

  // ==================================================
  // LOAD EXISTING IDENTITY MEDIA
  // ==================================================

  useEffect(() => {
    let mounted = true;

    async function loadMedia() {
      setLoading(true);
      setReady(false);

      try {
        const session = await captureMediaSession();

        if (!session) {
          throw new Error('Please sign in again.');
        }

        const { data, error } =
          await supabase
            .from('identity_media')
            .select('*')
            .eq('identity_id', identityId);

        if (error) throw error;

        const records =
          (data || []) as MediaRecord[];

        await assertMediaSession(session);

        const valid = records.filter(
          record => typeof record.storage_path === "string" && (record.storage_path.startsWith(`${identityId}/avatar/`) || record.storage_path.startsWith(`${identityId}/cover/`))
        );

        const urls = await resolvePublicMediaUrls(
          'identity-media',
          valid.map(record => record.storage_path),
          session,
        );

        await assertMediaSession(session);

        const items: MediaItem[] = valid.map(record => ({
          ...record,
          signedUrl: urls.get(record.storage_path) ?? null,
        }));

        if (!mounted) return;

        setMedia(items);
        setReady(true);

      } catch (error) {
        if (mounted) {
          setMedia([]);
          setSuccess(false);
          setMessage(getErrorMessage(error));
        }

      } finally {
        if (mounted) {
          setLoading(false);
        }
      }
    }

    void loadMedia();

    return () => {
      mounted = false;
    };

  }, [identityId, refreshKey]);



  // ==================================================
  // FILE SELECTION HELPERS
  // ==================================================

  function getSelection(
    mediaType: MediaType
  ): MediaSelection {
    return mediaType === 'avatar'
      ? avatarSelection
      : coverSelection;
  }

  function getMedia(
    mediaType: MediaType
  ): MediaItem | undefined {
    return media.find(
      (item) => item.media_type === mediaType
    );
  }

  function updateSelection(
    mediaType: MediaType,
    changes: Partial<MediaSelection>
  ) {
    const setter =
      mediaType === 'avatar'
        ? setAvatarSelection
        : setCoverSelection;

    setter((previous) => ({
      ...previous,
      ...changes,
    }));
  }

  function clearSelection(
    mediaType: MediaType
  ) {
    updateSelection(
      mediaType,
      { ...EMPTY_SELECTION }
    );

    const input =
      mediaType === 'avatar'
        ? avatarInput.current
        : coverInput.current;

    if (input) {
      input.value = '';
    }
  }

  function getMediaLabel(
    mediaType: MediaType
  ): string {
    return mediaType === 'avatar'
      ? 'Profile picture'
      : 'Cover image';
  }

  // ==================================================
  // IMAGE VALIDATION
  // ==================================================

  function validateFile(
    file: File
  ): string | null {

    if (!ALLOWED_TYPES[file.type]) {
      return (
        'Only JPEG, PNG and WebP images are supported.'
      );
    }

    if (file.size === 0) {
      return 'The selected image is empty.';
    }

    if (file.size > MAX_FILE_SIZE) {
      return 'The image exceeds the 10 MiB limit.';
    }

    return null;
  }


  function selectFile(
    mediaType: MediaType,
    file: File | null
  ) {
    setMessage('');
    setSuccess(false);

    if (!file) {
      updateSelection(
        mediaType,
        { file: null }
      );
      return;
    }

    const validationError =
      validateFile(file);

    if (validationError) {
      clearSelection(mediaType);
      setMessage(validationError);
      return;
    }

    updateSelection(
      mediaType,
      { file }
    );
  }

  function formatFileSize(
    bytes: number
  ): string {

    if (bytes >= 1024 * 1024) {
      return (
        (bytes / (1024 * 1024)).toFixed(2) +
        ' MiB'
      );
    }

    return (
      Math.max(
        1,
        Math.round(bytes / 1024)
      ) + ' KiB'
    );
  }

  // ==================================================
  // UPLOAD OR REPLACE IDENTITY MEDIA
  // ==================================================

  async function uploadImage(
    mediaType: MediaType
  ) {
    if (
      busy ||
      !ready ||
      operationInProgress.current
    ) {
      return;
    }

    const selection =
      getSelection(mediaType);

    if (!selection.file) {
      setSuccess(false);
      setMessage('Select an image first.');
      return;
    }

    const validationError =
      validateFile(selection.file);

    if (validationError) {
      setSuccess(false);
      setMessage(validationError);
      return;
    }

    if (selection.altText.length > 300) {
      setSuccess(false);

      setMessage(
        'Alternative text cannot exceed 300 characters.'
      );

      return;
    }

    operationInProgress.current = true;

    setActiveOperation(
      `upload-${mediaType}`
    );

    setMessage('');
    setSuccess(false);

    let storagePath: string | null = null;

    let uploadCompleted = false;

    let registrationCompleted = false;
    let uploadSession: Awaited<ReturnType<typeof captureMediaSession>> = null;
    let uploadClient: ReturnType<typeof createBoundSupabase> | null = null;

    try {
      uploadSession = await captureMediaSession();

      if (!uploadSession) {
        throw new Error('Authentication required.');
      }

      uploadClient = createBoundSupabase(
        uploadSession.access_token
      );

      const result = await optimiseImage(
        selection.file,
        mediaType,
      );

      await assertMediaSession(uploadSession);

      const uploadFile = result.file;

      const outputError = validateFile(uploadFile);

      if (outputError) {
        throw new Error(outputError);
      }

      const extension =
        ALLOWED_TYPES[uploadFile.type];

      const fileId = crypto.randomUUID();

      storagePath =
        `${identityId}/${mediaType}/${fileId}.${extension}`;

      // Upload to a new unique storage path.

      const { error: uploadError } =
        await uploadClient.storage
          .from(BUCKET)
          .upload(
            storagePath,
            uploadFile,
            {
              contentType: uploadFile.type,
              cacheControl: '60',
              upsert: false,
            }
          );

      if (uploadError) {
        throw uploadError;
      }

      uploadCompleted = true;

      await assertMediaSession(uploadSession);

      // Register the image as the current avatar
      // or cover image.

      const {
        data: previousPath,
        error: registrationError,
      } = await uploadClient.rpc(
        'set_identity_media',
        {
          p_identity_id: identityId,
          p_media_type: mediaType,
          p_storage_path: storagePath,
          p_alt_text:
            selection.altText.trim() || null,
        }
      );

      if (registrationError) {
        throw registrationError;
      }

      registrationCompleted = true;

      await assertMediaSession(uploadSession);

      // Remove the previous image after the new
      // database reference has been registered.

      let cleanupWarning = '';

      if (
        typeof previousPath === 'string' &&
        previousPath !== storagePath
      ) {
        const expectedPrefix =
          `${identityId}/${mediaType}/`;

        if (
          previousPath.startsWith(
            expectedPrefix
          )
        ) {
          try {
            await assertMediaSession(uploadSession);

            const {
              data: currentReference,
              error: verificationError,
            } = await uploadClient!
              .from('identity_media')
              .select('id')
              .eq('storage_path', previousPath)
              .maybeSingle();

            if (verificationError) {
              throw verificationError;
            }

            if (!currentReference) {
              await assertMediaSession(uploadSession);
              const { error: cleanupError } =
                await uploadClient!.storage
                  .from(BUCKET)
                  .remove([previousPath]);

              if (cleanupError) {
                throw cleanupError;
              }
            }

          } catch {
            cleanupWarning =
              ' The previous image requires storage cleanup verification.';
          }

        } else {
          cleanupWarning =
            ' The previous storage path could not be verified.';
        }
      }

      clearSelection(mediaType);

      setSuccess(true);

      setMessage(
        `${getMediaLabel(mediaType)} saved successfully.` +
        cleanupWarning
      );

      setRefreshKey(
        (previous) => previous + 1
      );

    } catch (error) {
      let errorMessage =
        getErrorMessage(error);

      // Compensating cleanup if upload succeeded
      // but registration failed.

      if (
        uploadCompleted &&
        !registrationCompleted &&
        storagePath
      ) {
        try {
          await assertMediaSession(uploadSession);

          const {
            data: existingReference,
            error: verificationError,
          } = await uploadClient!
            .from('identity_media')
            .select('id')
            .eq('storage_path', storagePath)
            .maybeSingle();

          if (verificationError) {
            throw verificationError;
          }

          if (!existingReference) {
            await assertMediaSession(uploadSession);
            const { error: cleanupError } =
              await uploadClient!.storage
                .from(BUCKET)
                .remove([storagePath]);

            if (cleanupError) {
              throw cleanupError;
            }

          } else {
            clearSelection(mediaType);

            errorMessage +=
              ' The image appears to have been registered. Refresh before retrying.';

            setRefreshKey(
              (previous) => previous + 1
            );
          }

        } catch {
          errorMessage +=
            ' Automatic storage cleanup could not be verified.';
        }
      }

      setSuccess(false);
      setMessage(errorMessage);

    } finally {
      operationInProgress.current = false;
      setActiveOperation(null);
    }
  }

  // ==================================================
  // REMOVE IDENTITY MEDIA
  // ==================================================

  async function removeImage(
    mediaType: MediaType
  ) {
    if (
      busy ||
      operationInProgress.current
    ) {
      return;
    }

    const existingMedia =
      getMedia(mediaType);

    if (!existingMedia) return;

    const confirmed = window.confirm(
      `Permanently remove your ${getMediaLabel(
        mediaType
      ).toLowerCase()}?`
    );

    if (!confirmed) return;

    operationInProgress.current = true;

    setActiveOperation(
      `remove-${mediaType}`
    );

    setSuccess(false);
    setMessage('');

    let referenceRemoved = false;

    try {
      // Remove the database reference.

      const {
        data: removedPath,
        error: referenceError,
      } = await supabase.rpc(
        'remove_identity_media',
        {
          p_identity_id: identityId,
          p_media_type: mediaType,
        }
      );

      if (referenceError) {
        throw referenceError;
      }

      referenceRemoved = true;

      if (
        typeof removedPath !== 'string' ||
        !removedPath.startsWith(
          `${identityId}/${mediaType}/`
        )
      ) {
        throw new Error(
          'Image reference removed, but its storage path could not be verified.'
        );
      }

      // Confirm that the object is no longer referenced.

      const {
        data: currentReference,
        error: verificationError,
      } = await supabase
        .from('identity_media')
        .select('id')
        .eq('storage_path', removedPath)
        .maybeSingle();

      if (verificationError) {
        throw verificationError;
      }

      if (currentReference) {
        throw new Error(
          'The image is currently referenced. Storage deletion was cancelled.'
        );
      }

      // Remove the actual object.

      const { error: storageError } =
        await supabase.storage
          .from(BUCKET)
          .remove([removedPath]);

      if (storageError) {
        throw storageError;
      }

      clearSelection(mediaType);

      setSuccess(true);

      setMessage(
        `${getMediaLabel(mediaType)} removed successfully.`
      );

    } catch (error) {
      setSuccess(false);

      setMessage(
        getErrorMessage(error) +
        (
          referenceRemoved
            ? ' The database reference was removed, but storage cleanup requires verification.'
            : ''
        )
      );

    } finally {
      operationInProgress.current = false;

      setActiveOperation(null);

      setRefreshKey(
        (previous) => previous + 1
      );
    }
  }

  // ==================================================
  // RENDER COMPONENT
  // ==================================================

  return (
    <section style={styles.container}>

      <div style={styles.header}>

        <div>

          <h3 style={styles.heading}>
            Profile images
          </h3>

          <p style={styles.description}>
            Personalise your professional identity
            with a profile picture and cover image.
          </p>

        </div>

        <button
          type="button"
          disabled={busy || loading}
          onClick={() =>
            setRefreshKey(
              (previous) => previous + 1
            )
          }
          style={styles.secondaryButton}
        >
          Refresh images
        </button>

      </div>

      {loading ? (
        <p style={styles.description}>
          Loading profile images...
        </p>
      ) : ready ? (
        <>

          {MEDIA_TYPES.map((mediaType) => {

            const existingMedia =
              getMedia(mediaType);

            const selection =
              getSelection(mediaType);

            const isAvatar =
              mediaType === 'avatar';

            const isUploading =
              activeOperation ===
              `upload-${mediaType}`;

            const isRemoving =
              activeOperation ===
              `remove-${mediaType}`;

            return (
              <article
                key={mediaType}
                style={styles.mediaCard}
              >

                <h4 style={styles.subheading}>
                  {getMediaLabel(mediaType)}
                </h4>

                <p style={styles.description}>
                  {isAvatar
                    ? 'Use a clear professional photograph or personal brand image.'
                    : 'Use a wide image that represents your professional identity or creative work.'}
                </p>

                {/* Existing image */}

                <div
                  style={
                    isAvatar
                      ? styles.avatarFrame
                      : styles.coverFrame
                  }
                >

                  {existingMedia?.signedUrl ? (
                    <img
                      src={existingMedia.signedUrl}
                      alt={
                        existingMedia.alt_text ||
                        getMediaLabel(mediaType)
                      }
                      style={
                        isAvatar
                          ? styles.avatarImage
                          : styles.coverImage
                      }
                      onError={() => {
                        setMedia((previous) =>
                          previous.map((item) =>
                            item.id === existingMedia.id
                              ? {
                                  ...item,
                                  signedUrl: null,
                                }
                              : item
                          )
                        );
                      }}
                    />
                  ) : (
                    <span style={styles.placeholder}>
                      {existingMedia
                        ? 'Image unavailable'
                        : isAvatar
                          ? 'No picture'
                          : 'No cover image'}
                    </span>
                  )}

                </div>

                {existingMedia && (
                  <div style={styles.currentImageActions}>

                    <span style={styles.helper}>
                      Current {getMediaLabel(
                        mediaType
                      ).toLowerCase()}
                    </span>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        removeImage(mediaType)
                      }
                      style={styles.deleteButton}
                    >
                      {isRemoving
                        ? 'Removing...'
                        : 'Remove image'}
                    </button>

                  </div>
                )}

                {/* Image selection */}

                <label
                  htmlFor={`identity-${mediaType}-file`}
                  style={styles.label}
                >
                  {existingMedia
                    ? 'Select replacement image'
                    : 'Select image'}
                </label>

                <input
                  ref={
                    isAvatar
                      ? avatarInput
                      : coverInput
                  }
                  id={`identity-${mediaType}-file`}
                  type="file"
                  disabled={busy}
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(event) =>
                    selectFile(
                      mediaType,
                      event.target.files?.[0] ||
                        null
                    )
                  }
                  style={styles.fileInput}
                />

                {selection.file && (
                  <div style={styles.previewCard}>

                    <LocalImagePreview
                      file={selection.file}
                      mediaType={mediaType}
                    />

                    <div style={styles.previewDetails}>

                      <strong style={styles.fileName}>
                        {selection.file.name}
                      </strong>

                      <p style={styles.helper}>
                        {formatFileSize(
                          selection.file.size
                        )}
                      </p>

                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          clearSelection(mediaType)
                        }
                        style={styles.secondaryButton}
                      >
                        Clear selection
                      </button>

                    </div>

                  </div>
                )}

                {/* Accessibility metadata */}

                <label
                  htmlFor={`identity-${mediaType}-alt`}
                  style={styles.label}
                >
                  Alternative text
                </label>

                <input
                  id={`identity-${mediaType}-alt`}
                  type="text"
                  disabled={busy}
                  value={selection.altText}
                  maxLength={300}
                  onChange={(event) =>
                    updateSelection(
                      mediaType,
                      {
                        altText: event.target.value,
                      }
                    )
                  }
                  placeholder={
                    isAvatar
                      ? 'Professional portrait'
                      : 'Describe your cover image'
                  }
                  style={styles.input}
                />

                <p style={styles.helper}>
                  Describe the image for visitors
                  using screen readers.
                </p>

                <p style={styles.helper}>
                  {isAvatar
                    ? 'Recommended dimensions: 800 × 800 pixels.'
                    : 'Recommended dimensions: 1600 × 500 pixels.'}
                  {' '}
                  JPEG, PNG or WebP.
                  Maximum 10 MiB.
                </p>

                <button
                  type="button"
                  disabled={
                    busy || !selection.file
                  }
                  onClick={() =>
                    uploadImage(mediaType)
                  }
                  style={{
                    ...styles.primaryButton,

                    opacity:
                      busy || !selection.file
                        ? 0.5
                        : 1,
                  }}
                >
                  {isUploading
                    ? 'Uploading image...'
                    : existingMedia
                      ? `Replace ${getMediaLabel(
                          mediaType
                        ).toLowerCase()}`
                      : `Upload ${getMediaLabel(
                          mediaType
                        ).toLowerCase()}`}
                </button>

              </article>
            );
          })}

        </>
      ) : (
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            setRefreshKey(
              (previous) => previous + 1
            )
          }
          style={styles.secondaryButton}
        >
          Retry loading images
        </button>
      )}

      {message && (
        <p
          role={success ? 'status' : 'alert'}
          style={
            success
              ? styles.successMessage
              : styles.errorMessage
          }
        >
          {message}
        </p>
      )}

      <p style={styles.helper}>
        Profile images are saved independently
        of your profile information. They are
        stored privately and become eligible
        for public access only when your
        professional profile is public.
      </p>

    </section>
  );
}

// ==================================================
// LOCAL IMAGE PREVIEW COMPONENT
// ==================================================

function LocalImagePreview({
  file,
  mediaType,
}: {
  file: File;
  mediaType: MediaType;
}) {
  const imageRef = useRef<HTMLImageElement>(null);

  useEffect(() => {
    const image = imageRef.current;

    if (!image) return;

    const url = URL.createObjectURL(file);

    image.src = url;

    return () => {
      image.removeAttribute('src');
      URL.revokeObjectURL(url);
    };
  }, [file]);

  return (
    <img
      ref={imageRef}
      alt="Selected image preview"
      style={
        mediaType === 'avatar'
          ? styles.avatarPreview
          : styles.coverPreview
      }
    />
  );
}

// ==================================================
// COMPONENT STYLES
// ==================================================

const styles = {
  container: {
    backgroundColor: '#fafaf7',
    border: '1px solid #d3d8d0',
    borderRadius: '16px',
    padding: '24px',
    marginTop: '24px',
  },
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    flexWrap: 'wrap' as const,
    gap: '16px',
    marginBottom: '24px',
  },
  heading: {
    color: '#18241e',
    fontSize: '23px',
    fontWeight: 600,
    marginBottom: '10px',
  },
  subheading: {
    color: '#18241e',
    fontSize: '19px',
    fontWeight: 600,
    marginBottom: '12px',
  },
  description: {
    color: '#526258',
    fontSize: '14px',
    lineHeight: '1.7',
    marginBottom: '16px',
  },
  mediaCard: {
    backgroundColor: '#ffffff',
    border: '1px solid #d3d8d0',
    borderRadius: '12px',
    padding: '24px',
    marginBottom: '20px',
  },
  avatarFrame: {
    width: '140px',
    height: '140px',
    borderRadius: '50%',
    backgroundColor: '#dce7df',
    border: '4px solid #edf2ed',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    margin: '20px 0',
  },
  coverFrame: {
    width: '100%',
    height: '200px',
    borderRadius: '12px',
    overflow: 'hidden',
    background:
      'linear-gradient(120deg, #183e2e, #527260)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    margin: '20px 0',
    color: '#ffffff',
  },
  avatarImage: {
    width: '100%',
    height: '100%',
    objectFit: 'cover' as const,
    display: 'block',
  },
  coverImage: {
    width: '100%',
    height: '100%',
    objectFit: 'cover' as const,
    display: 'block',
  },
  placeholder: {
    fontSize: '12px',
    fontWeight: 500,
    textAlign: 'center' as const,
  },
  currentImageActions: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap' as const,
    gap: '12px',
    marginBottom: '18px',
  },
  label: {
    display: 'block',
    color: '#526258',
    fontSize: '14px',
    fontWeight: 500,
    marginTop: '18px',
    marginBottom: '8px',
  },
  fileInput: {
    width: '100%',
    boxSizing: 'border-box' as const,
    padding: '14px',
    border: '1px dashed #d3d8d0',
    borderRadius: '8px',
    backgroundColor: '#fafaf7',
    color: '#526258',
    fontSize: '13px',
  },
  input: {
    width: '100%',
    boxSizing: 'border-box' as const,
    padding: '13px',
    border: '1px solid #d3d8d0',
    borderRadius: '8px',
    backgroundColor: '#ffffff',
    fontSize: '14px',
    color: '#18241e',
    fontFamily: 'inherit',
  },
  previewCard: {
    border: '1px solid #d3d8d0',
    borderRadius: '12px',
    backgroundColor: '#fafaf7',
    padding: '16px',
    marginTop: '16px',
    overflow: 'hidden',
  },
  avatarPreview: {
    width: '130px',
    height: '130px',
    borderRadius: '50%',
    objectFit: 'cover' as const,
    display: 'block',
    margin: '0 auto',
  },
  coverPreview: {
    width: '100%',
    maxHeight: '240px',
    objectFit: 'contain' as const,
    display: 'block',
    borderRadius: '8px',
  },
  previewDetails: {
    marginTop: '16px',
  },
  fileName: {
    fontSize: '13px',
    color: '#18241e',
    overflowWrap: 'anywhere' as const,
  },
  helper: {
    color: '#526258',
    fontSize: '12px',
    lineHeight: '1.7',
    marginTop: '10px',
    marginBottom: '10px',
    overflowWrap: 'anywhere' as const,
  },
  primaryButton: {
    width: '100%',
    backgroundColor: '#183e2e',
    color: '#ffffff',
    border: 'none',
    borderRadius: '8px',
    padding: '14px',
    fontWeight: 600,
    fontSize: '14px',
    cursor: 'pointer',
    marginTop: '18px',
  },
  secondaryButton: {
    backgroundColor: '#ffffff',
    color: '#183e2e',
    border: '1px solid #183e2e',
    borderRadius: '8px',
    padding: '10px 14px',
    fontSize: '12px',
    fontWeight: 600,
    cursor: 'pointer',
  },
  deleteButton: {
    backgroundColor: '#ffffff',
    color: '#b91c1c',
    border: '1px solid #e5b8b8',
    borderRadius: '8px',
    padding: '10px 14px',
    fontSize: '12px',
    fontWeight: 600,
    cursor: 'pointer',
  },
  successMessage: {
    backgroundColor: '#f0fdf4',
    color: '#15803d',
    padding: '16px',
    borderRadius: '8px',
    fontSize: '14px',
    lineHeight: '1.6',
    marginTop: '16px',
  },
  errorMessage: {
    backgroundColor: '#fef2f2',
    color: '#b91c1c',
    padding: '16px',
    borderRadius: '8px',
    fontSize: '14px',
    lineHeight: '1.6',
    marginTop: '16px',
    overflowWrap: 'anywhere' as const,
  },
};