'use client';

import { optimiseImage } from '../lib/imageOptimiser';
import { createBoundSupabase } from '../lib/supabase';

import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';

import { supabase } from '../lib/supabase';
import {
  captureMediaSession,
  assertMediaSession,
  resolvePublicMediaUrls,
} from '../lib/publicMediaResolver';

type Props = {
  identityId: string;
  projectId: string;
  disabled?: boolean;
};

type MediaRecord = {
  id: string;
  project_id: string;
  identity_id: string;
  storage_path: string;
  alt_text: string | null;
  caption: string | null;
  sort_order: number;
  created_at: string;
};

type MediaItem = MediaRecord & {
  signedUrl: string | null;
};

const BUCKET = 'portfolio-media';

const MAX_FILE_SIZE = 10 * 1024 * 1024;
const MAX_IMAGES = 20;

const ALLOWED_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export default function PortfolioMediaManager({
  identityId,
  projectId,
  disabled = false,
}: Props) {
  const fileInput = useRef<HTMLInputElement>(null);
  const operationInProgress = useRef(false);

  const [media, setMedia] = useState<MediaItem[]>([]);

  const [selectedFile, setSelectedFile] =
    useState<File | null>(null);

  const previewImageRef = useRef<HTMLImageElement>(null);

  const [altText, setAltText] = useState('');
  const [caption, setCaption] = useState('');

  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);
  const [uploading, setUploading] = useState(false);

  const [removingId, setRemovingId] =
    useState<string | null>(null);

  const [message, setMessage] = useState('');
  const [success, setSuccess] = useState(false);

  const [refreshKey, setRefreshKey] = useState(0);

  const busy =
    disabled ||
    uploading ||
    removingId !== null;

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
  // LOAD REGISTERED PROJECT MEDIA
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

        const { data, error } = await supabase
          .from('portfolio_media')
          .select('*')
          .eq('project_id', projectId)
          .eq('identity_id', identityId)
          .order('sort_order', { ascending: true })
          .order('created_at', { ascending: true });

        if (error) throw error;

        const records = (data || []) as MediaRecord[];

        await assertMediaSession(session);

        const valid = records.filter(
          record => typeof record.storage_path === "string" && record.storage_path.startsWith(`${identityId}/${projectId}/`)
        );

        const urls = await resolvePublicMediaUrls(
          'portfolio-media',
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

  }, [identityId, projectId, refreshKey]);

  // ==================================================
  // LOCAL IMAGE PREVIEW
  // ==================================================

  useEffect(() => {
    const image = previewImageRef.current;

    if (!selectedFile || !image) return;

    const url = URL.createObjectURL(selectedFile);

    image.src = url;

    return () => {
      image.removeAttribute('src');
      URL.revokeObjectURL(url);
    };

  }, [selectedFile]);



  // ==================================================
  // FILE VALIDATION
  // ==================================================

  function validateFile(file: File): string | null {
    if (!ALLOWED_TYPES[file.type]) {
      return 'Only JPEG, PNG and WebP images are supported.';
    }

    if (file.size === 0) {
      return 'The selected file is empty.';
    }

    if (file.size > MAX_FILE_SIZE) {
      return 'The image exceeds the maximum size of 10 MiB.';
    }

    return null;
  }

  function selectFile(file: File | null) {
    setMessage('');
    setSuccess(false);

    if (!file) {
      setSelectedFile(null);
      return;
    }

    const validationError = validateFile(file);

    if (validationError) {
      setSelectedFile(null);
      setMessage(validationError);

      if (fileInput.current) {
        fileInput.current.value = '';
      }

      return;
    }

    setSelectedFile(file);
  }

  function clearSelection() {
    setSelectedFile(null);
    setAltText('');
    setCaption('');

    if (fileInput.current) {
      fileInput.current.value = '';
    }
  }

  function formatFileSize(bytes: number): string {
    if (bytes >= 1024 * 1024) {
      return (
        (bytes / (1024 * 1024)).toFixed(2) +
        ' MiB'
      );
    }

    return Math.max(
      1,
      Math.round(bytes / 1024)
    ) + ' KiB';
  }

  // ==================================================
  // UPLOAD AND REGISTER IMAGE
  // ==================================================

  async function uploadImage(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (
      busy ||
      !ready ||
      !selectedFile ||
      operationInProgress.current
    ) {
      return;
    }

    setMessage('');
    setSuccess(false);

    if (media.length >= MAX_IMAGES) {
      setMessage(
        'A maximum of 20 images is permitted per project.'
      );
      return;
    }

    const validationError =
      validateFile(selectedFile);

    if (validationError) {
      setMessage(validationError);
      return;
    }

    if (altText.length > 300) {
      setMessage(
        'Alternative text cannot exceed 300 characters.'
      );
      return;
    }

    if (caption.length > 1000) {
      setMessage(
        'Caption cannot exceed 1000 characters.'
      );
      return;
    }

    operationInProgress.current = true;
    setUploading(true);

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
        selectedFile,
        'portfolio',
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
        `${identityId}/${projectId}/${fileId}.${extension}`;

      // Upload the actual image to private storage.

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

      if (uploadError) throw uploadError;

      uploadCompleted = true;

      await assertMediaSession(uploadSession);

      // Determine the next display position.

      const nextSortOrder =
        media.length === 0
          ? 0
          : Math.max(
              ...media.map(
                (item) => item.sort_order
              )
            ) + 1;

      // Register the image in PostgreSQL.

      const { error: registrationError } =
        await uploadClient.rpc(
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

      await assertMediaSession(uploadSession);

      clearSelection();

      setSuccess(true);
      setMessage('Image uploaded successfully.');

      setRefreshKey((previous) => previous + 1);

    } catch (error) {
      let errorMessage = getErrorMessage(error);

      // Compensating cleanup if the upload succeeded
      // but the database registration failed.

      if (
        uploadCompleted &&
        !registrationCompleted &&
        storagePath
      ) {
        try {
          await assertMediaSession(uploadSession);

          // Check whether registration actually succeeded
          // before attempting to remove the stored object.

          const {
            data: existingRecord,
            error: verificationError,
          } = await uploadClient!
            .from('portfolio_media')
            .select('id')
            .eq('storage_path', storagePath)
            .maybeSingle();

          if (verificationError) {
            throw verificationError;
          }

          if (!existingRecord) {
            await assertMediaSession(uploadSession);
            const { error: cleanupError } =
              await uploadClient!.storage
                .from(BUCKET)
                .remove([storagePath]);

            if (cleanupError) {
              throw cleanupError;
            }
          }

          if (existingRecord) {
            await assertMediaSession(uploadSession);
            clearSelection();

            setRefreshKey(
              (previous) => previous + 1
            );

            errorMessage +=
              ' The image appears to have been registered. Refresh the media list before retrying.';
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
      setUploading(false);
    }
  }

  // ==================================================
  // REMOVE IMAGE
  // ==================================================

  async function removeImage(item: MediaItem) {
    if (
      busy ||
      operationInProgress.current
    ) {
      return;
    }

    const confirmed = window.confirm(
      'Permanently remove this image from your project?'
    );

    if (!confirmed) return;

    operationInProgress.current = true;

    setRemovingId(item.id);
    setMessage('');
    setSuccess(false);

    let referenceRemoved = false;

    try {
      // Remove the database reference first.
      // This also removes public storage eligibility.

      const {
        data: removedPath,
        error: referenceError,
      } = await supabase.rpc(
        'remove_portfolio_media',
        {
          p_media_id: item.id,
        }
      );

      if (referenceError) {
        throw referenceError;
      }

      referenceRemoved = true;

      if (
        typeof removedPath !== 'string' ||
        removedPath !== item.storage_path
      ) {
        throw new Error(
          'Media reference removed, but the storage path could not be verified.'
        );
      }

      // Remove the actual image from object storage.

      const { error: storageError } =
        await supabase.storage
          .from(BUCKET)
          .remove([removedPath]);

      if (storageError) throw storageError;

      setSuccess(true);
      setMessage('Image removed successfully.');

    } catch (error) {
      setSuccess(false);

      setMessage(
        getErrorMessage(error) +
        (referenceRemoved
          ? ' The image reference was removed, but storage cleanup requires verification.'
          : '')
      );

    } finally {
      operationInProgress.current = false;

      setRemovingId(null);

      setRefreshKey((previous) => previous + 1);
    }
  }

  // ==================================================
  // RENDER MEDIA MANAGER
  // ==================================================

  return (
    <section style={styles.container}>

      <div style={styles.header}>

        <div>
          <h3 style={styles.heading}>
            Project media
          </h3>

          <p style={styles.description}>
            Showcase the work behind this project
            with professional images.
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

      <div style={styles.quotaRow}>

        <span style={styles.label}>
          Project image capacity
        </span>

        <strong style={styles.quotaValue}>
          {media.length}/{MAX_IMAGES}
        </strong>

      </div>

      <div
        role="progressbar"
        aria-label="Project image capacity"
        aria-valuemin={0}
        aria-valuemax={MAX_IMAGES}
        aria-valuenow={media.length}
        style={styles.progressTrack}
      >
        <div
          style={{
            ...styles.progressFill,
            width: `${
              Math.min(
                100,
                (media.length / MAX_IMAGES) * 100
              )
            }%`,
          }}
        />
      </div>

      {loading ? (
        <p style={styles.description}>
          Loading project images...
        </p>
      ) : ready && media.length === 0 ? (
        <div style={styles.emptyCard}>

          <h4 style={styles.subheading}>
            No images yet.
          </h4>

          <p style={styles.description}>
            Add images to demonstrate your creative
            work and professional capabilities.
          </p>

        </div>
      ) : ready ? (
        <div style={styles.gallery}>

          {media.map((item) => (
            <article
              key={item.id}
              style={styles.mediaCard}
            >

              {item.signedUrl ? (
                <img
                  src={item.signedUrl}
                  alt={item.alt_text || ''}
                  loading="lazy"
                  onError={() => {
                    setMedia((previous) =>
                      previous.map((record) =>
                        record.id === item.id
                          ? {
                              ...record,
                              signedUrl: null,
                            }
                          : record
                      )
                    );
                  }}
                  style={styles.galleryImage}
                />
              ) : (
                <div style={styles.imageUnavailable}>
                  Image unavailable.
                  Refresh images to retry.
                </div>
              )}

              <div style={styles.mediaBody}>

                {item.caption && (
                  <p style={styles.captionText}>
                    {item.caption}
                  </p>
                )}

                {item.alt_text && (
                  <p style={styles.helper}>
                    Alternative text: {item.alt_text}
                  </p>
                )}

                <p style={styles.helper}>
                  Display order: {item.sort_order}
                </p>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => removeImage(item)}
                  style={{
                    ...styles.deleteButton,
                    opacity: busy ? 0.6 : 1,
                  }}
                >
                  {removingId === item.id
                    ? 'Removing...'
                    : 'Remove image'}
                </button>

              </div>

            </article>
          ))}

        </div>
      ) : null}

      {/* Image upload form */}

      {!loading &&
        ready &&
        media.length < MAX_IMAGES && (
          <div style={styles.uploadCard}>

            <h4 style={styles.subheading}>
              Add project image
            </h4>

            <p style={styles.description}>
              JPEG, PNG or WebP. Maximum 10 MiB
              per image.
            </p>

            <form onSubmit={uploadImage}>

              <fieldset
                disabled={busy}
                style={styles.fieldset}
              >

                <label
                  htmlFor={`media-file-${projectId}`}
                  style={styles.label}
                >
                  Select image
                </label>

                <input
                  ref={fileInput}
                  id={`media-file-${projectId}`}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(event) =>
                    selectFile(
                      event.target.files?.[0] || null
                    )
                  }
                  style={styles.fileInput}
                />

                {selectedFile && (
                  <div style={styles.previewCard}>

                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      ref={previewImageRef}
                      alt="Selected image preview"
                      style={styles.previewImage}
                    />

                    <div style={styles.previewDetails}>

                      <strong style={styles.fileName}>
                        {selectedFile.name}
                      </strong>

                      <p style={styles.helper}>
                        {formatFileSize(
                          selectedFile.size
                        )}
                      </p>

                      <button
                        type="button"
                        onClick={clearSelection}
                        style={styles.secondaryButton}
                      >
                        Clear selection
                      </button>

                    </div>

                  </div>
                )}

                <label
                  htmlFor={`media-alt-${projectId}`}
                  style={styles.label}
                >
                  Alternative text
                </label>

                <input
                  id={`media-alt-${projectId}`}
                  type="text"
                  value={altText}
                  onChange={(event) =>
                    setAltText(event.target.value)
                  }
                  maxLength={300}
                  placeholder="Briefly describe the image"
                  style={styles.input}
                />

                <p style={styles.helper}>
                  Helps people using screen readers
                  understand your image.
                </p>

                <label
                  htmlFor={`media-caption-${projectId}`}
                  style={styles.label}
                >
                  Caption
                </label>

                <textarea
                  id={`media-caption-${projectId}`}
                  value={caption}
                  onChange={(event) =>
                    setCaption(event.target.value)
                  }
                  maxLength={1000}
                  placeholder="Explain what this image demonstrates..."
                  style={{
                    ...styles.input,
                    minHeight: '100px',
                    resize: 'vertical',
                  }}
                />

                <p style={styles.helper}>
                  {caption.length}/1000 characters
                </p>

                <button
                  type="submit"
                  disabled={
                    busy || !selectedFile
                  }
                  style={{
                    ...styles.primaryButton,
                    opacity:
                      busy || !selectedFile
                        ? 0.5
                        : 1,
                  }}
                >
                  {uploading
                    ? 'Uploading image...'
                    : 'Upload image'}
                </button>

              </fieldset>

            </form>

          </div>
        )}

      {media.length >= MAX_IMAGES && (
        <p style={styles.notice}>
          This project has reached its image limit.
          Remove an existing image before adding
          another.
        </p>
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
        Images are stored in private storage.
        Public access depends on the publication
        status of both your project and professional
        profile.
      </p>

    </section>
  );
}

// ==================================================
// COMPONENT STYLES
// ==================================================

const styles = {
  container: {
    border: '1px solid #d3d8d0',
    backgroundColor: '#fafaf7',
    borderRadius: '14px',
    padding: '24px',
    marginTop: '28px',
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
    fontSize: '22px',
    fontWeight: 600,
    marginBottom: '10px',
  },
  subheading: {
    color: '#18241e',
    fontSize: '18px',
    fontWeight: 600,
    marginBottom: '12px',
  },
  description: {
    color: '#526258',
    fontSize: '14px',
    lineHeight: '1.7',
    marginBottom: '14px',
  },
  label: {
    display: 'block',
    fontSize: '13px',
    fontWeight: 500,
    color: '#526258',
    marginTop: '16px',
    marginBottom: '8px',
  },
  quotaRow: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  quotaValue: {
    fontSize: '14px',
    color: '#183e2e',
  },
  progressTrack: {
    width: '100%',
    height: '7px',
    backgroundColor: '#e3e8e2',
    borderRadius: '10px',
    overflow: 'hidden',
    marginBottom: '24px',
  },
  progressFill: {
    height: '100%',
    backgroundColor: '#183e2e',
    borderRadius: '10px',
  },
  gallery: {
    display: 'grid',
    gridTemplateColumns:
      'repeat(auto-fit, minmax(min(100%, 220px), 1fr))',
    gap: '16px',
    marginBottom: '24px',
  },
  mediaCard: {
    backgroundColor: '#ffffff',
    border: '1px solid #d3d8d0',
    borderRadius: '12px',
    overflow: 'hidden',
    minWidth: 0,
  },
  galleryImage: {
    display: 'block',
    width: '100%',
    height: '210px',
    objectFit: 'cover' as const,
    backgroundColor: '#edf2ed',
  },
  imageUnavailable: {
    height: '210px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    textAlign: 'center' as const,
    padding: '20px',
    backgroundColor: '#edf2ed',
    color: '#526258',
    fontSize: '13px',
  },
  mediaBody: {
    padding: '16px',
  },
  captionText: {
    fontSize: '14px',
    lineHeight: '1.6',
    color: '#18241e',
    whiteSpace: 'pre-wrap' as const,
    overflowWrap: 'anywhere' as const,
  },
  emptyCard: {
    backgroundColor: '#ffffff',
    border: '1px dashed #d3d8d0',
    borderRadius: '12px',
    padding: '32px 20px',
    textAlign: 'center' as const,
    marginBottom: '24px',
  },
  uploadCard: {
    backgroundColor: '#ffffff',
    border: '1px solid #d3d8d0',
    borderRadius: '12px',
    padding: '22px',
  },
  fieldset: {
    border: 'none',
    padding: 0,
    margin: 0,
    minWidth: 0,
  },
  input: {
    width: '100%',
    minWidth: 0,
    boxSizing: 'border-box' as const,
    padding: '12px',
    border: '1px solid #d3d8d0',
    borderRadius: '8px',
    backgroundColor: '#ffffff',
    color: '#18241e',
    fontSize: '14px',
    fontFamily: 'inherit',
  },
  fileInput: {
    width: '100%',
    padding: '14px',
    boxSizing: 'border-box' as const,
    border: '1px dashed #d3d8d0',
    borderRadius: '8px',
    backgroundColor: '#fafaf7',
    color: '#526258',
    fontSize: '13px',
  },
  previewCard: {
    border: '1px solid #d3d8d0',
    borderRadius: '10px',
    overflow: 'hidden',
    marginTop: '16px',
    backgroundColor: '#fafaf7',
  },
  previewImage: {
    width: '100%',
    maxHeight: '320px',
    display: 'block',
    objectFit: 'contain' as const,
    backgroundColor: '#edf2ed',
  },
  previewDetails: {
    padding: '16px',
  },
  fileName: {
    color: '#18241e',
    fontSize: '14px',
    overflowWrap: 'anywhere' as const,
  },
  helper: {
    fontSize: '12px',
    lineHeight: '1.7',
    color: '#526258',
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
    fontSize: '14px',
    fontWeight: 600,
    marginTop: '16px',
    cursor: 'pointer',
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
    marginTop: '12px',
  },
  notice: {
    backgroundColor: '#edf2ed',
    color: '#526258',
    padding: '14px',
    borderRadius: '8px',
    fontSize: '13px',
    marginTop: '16px',
  },
  successMessage: {
    backgroundColor: '#f0fdf4',
    color: '#15803d',
    padding: '14px',
    borderRadius: '8px',
    marginTop: '16px',
    fontSize: '14px',
  },
  errorMessage: {
    backgroundColor: '#fef2f2',
    color: '#b91c1c',
    padding: '14px',
    borderRadius: '8px',
    marginTop: '16px',
    fontSize: '14px',
    overflowWrap: 'anywhere' as const,
  },
};