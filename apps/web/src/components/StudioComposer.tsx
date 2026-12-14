'use client';

import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ChangeEvent,
} from 'react';

import Link from 'next/link';

import { supabase } from '../lib/supabase';
import {
  assertMutationSession,
  sessionMutation,
  type MutationSession,
} from '../lib/sessionMutation';

import {
  getMyProfessionalProfile,
} from '../lib/myProfessionalProfile';

import {
  publishPost,
  studioError,
  postTypes,
  audienceLabels,
  initials,
  type Audience,
  type PostType,
  type OwnerPost,
} from '../lib/studio';

import {
  MEDIA_ACCEPT,
  MAX_ATTACHMENTS,
  validateAttachments,
  saveMediaPost,
  getOwnerMedia,
  removeMedia,
  mediaType,
  StudioUploadError,
  type AttachmentInput,
  type OwnerMedia,
  type UploadProgress,
} from '../lib/studioMedia';

import styles from './Studio.module.css';

type Props = {
  existing?: OwnerPost;
  expectedSession?: MutationSession;
  compact?: boolean;
  onComplete: (post: OwnerPost) => void;
  onCancel?: () => void;
};

function AttachmentPreview({
  attachment,
  disabled,
  onRemove,
}: {
  attachment: AttachmentInput;
  disabled: boolean;
  onRemove: () => void;
}) {
  const [url, setUrl] = useState('');

  useEffect(() => {
    const objectUrl =
      URL.createObjectURL(attachment.file);

    const timer = window.setTimeout(() => {
      setUrl(objectUrl);
    }, 0);

    return () => {
      window.clearTimeout(timer);
      URL.revokeObjectURL(objectUrl);
    };
  }, [attachment.file]);

  const type = mediaType(attachment.file);

  return (
    <div className={styles.attachmentPreview}>
      {type === 'image' && url && (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img
          src={url}
          alt={attachment.file.name}
        />
      )}

      {type !== 'image' && (
        <div className={styles.filePreview}>
          <strong>
            {type === 'audio' ? 'Audio' : 'Video'}
          </strong>

          <span>{attachment.file.name}</span>

          <small>
            {(attachment.file.size / 1048576)
              .toFixed(1)} MiB
          </small>
        </div>
      )}

      <button
        type="button"
        disabled={disabled}
        className={styles.removeAttachment}
        aria-label={
          `Remove ${attachment.file.name}`
        }
        onClick={onRemove}
      >
        {'\u00D7'}
      </button>
    </div>
  );
}

export default function StudioComposer({
  existing,
  expectedSession,
  compact = false,
  onComplete,
  onCancel,
}: Props) {

  const [body, setBody] =
    useState(existing?.body ?? '');

  const [postType, setPostType] =
    useState<PostType>(
      existing?.post_type ?? 'general'
    );

  const [audience, setAudience] =
    useState<Audience>(
      existing?.audience ?? 'public'
    );

  const [attachments, setAttachments] =
    useState<AttachmentInput[]>([]);

  const [savedMedia, setSavedMedia] =
    useState<OwnerMedia[]>([]);

  const [draft, setDraft] =
    useState<OwnerPost | undefined>(existing);

  const [avatar, setAvatar] =
    useState<string | null>(null);

  const [displayName, setDisplayName] =
    useState('');

  const [expanded, setExpanded] = useState(!compact);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const focusRequested = useRef(false);

  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [recovery, setRecovery] = useState(false);

  const [progress, setProgress] =
    useState<UploadProgress | null>(null);

  const imageInput =
    useRef<HTMLInputElement>(null);

  const audioInput =
    useRef<HTMLInputElement>(null);

  const videoInput =
    useRef<HTMLInputElement>(null);

  const operation = useRef(false);
  const mounted = useRef(false);
  const actor = useRef<string | null>(null);
  const boundSession = useRef<MutationSession | null>(null);

  const existingId = existing?.id;

  function openComposer() {
    focusRequested.current = true;
    setExpanded(true);
  }

  useEffect(() => {
    if (!compact) return;

    function open() {
      focusRequested.current = true;
      setExpanded(true);
    }

    function checkHash() {
      if (window.location.hash === '#compose') {
        open();
        window.history.replaceState(
          window.history.state,
          '',
          window.location.pathname + window.location.search
        );
      }
    }

    const timer = window.setTimeout(checkHash, 0);

    window.addEventListener('ratecard:compose', open);
    window.addEventListener('hashchange', checkHash);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('ratecard:compose', open);
      window.removeEventListener('hashchange', checkHash);
    };
  }, [compact]);

  useEffect(() => {
    if (expanded && ready && focusRequested.current) {
      focusRequested.current = false;
      textareaRef.current?.focus({ preventScroll: true });
    }
  }, [expanded, ready]);

  useEffect(() => {
    let active = true;

    mounted.current = true;

    async function load() {
      try {
        const {
          data: { session },
          error: authError,
        } = await supabase.auth.getSession();

        if (authError || !session) {
          throw new Error('Sign in again.');
        }

        const captured: MutationSession = {
          user: { id: session.user.id },
          access_token: session.access_token,
        };

        if (expectedSession) {
          await assertMutationSession(expectedSession);
        }

        await assertMutationSession(captured);

        const profile =
          await getMyProfessionalProfile();

        await assertMutationSession(captured);

        if (!profile) {
          throw new Error(
            'Create your professional profile first.'
          );
        }

        const media = existingId
          ? await getOwnerMedia(existingId)
          : [];

        const {
          data: { session: latest },
        } = await supabase.auth.getSession();

        if (
          !active ||
          session.user.id !== latest?.user.id ||
          session.access_token !== latest?.access_token
        ) return;

        if (expectedSession) {
          await assertMutationSession(expectedSession);
        }

        if (!active) return;

        boundSession.current = captured;
        actor.current = session.user.id;

        setDisplayName(profile.display_name);
        setAvatar(profile.avatarUrl);
        setSavedMedia(media);
        setReady(true);

      } catch (failure) {
        if (active) {
          setError(studioError(failure));
          setReady(false);
        }
      }
    }

    const timer = window.setTimeout(() => {
      void load();
    }, 0);

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(
      (event, session) => {
        if (event === 'INITIAL_SESSION') return;

        if (
          !session ||
          (
            actor.current &&
            (
              session.user.id !== actor.current ||
              (
                existingId &&
                session.access_token !==
                  boundSession.current?.access_token
              )
            )
          )
        ) {
          active = false;
          actor.current = null;
          boundSession.current = null;
          setReady(false);
          setAvatar(null);
          setDisplayName('');
          setBody('');
          setAttachments([]);
          setSavedMedia([]);
          setDraft(undefined);
          setProgress(null);
          setError('Your session changed.');
        }
      }
    );

    return () => {
      active = false;
      mounted.current = false;
      actor.current = null;
      boundSession.current = null;

      subscription.unsubscribe();
      window.clearTimeout(timer);
    };

  }, [existingId, expectedSession]);

  async function checkActor() {
    const {
      data: { session },
      error,
    } = await supabase.auth.getSession();

    if (
      error ||
      !mounted.current ||
      !actor.current ||
      session?.user.id !== actor.current
    ) {
      throw new Error(
        'Your session changed. Reopen the composer.'
      );
    }

    if (existingId) {
      const captured = boundSession.current;

      if (!captured) {
        throw new Error('Editor session unavailable.');
      }

      await assertMutationSession(captured);

      if (expectedSession) {
        await assertMutationSession(expectedSession);
      }

      if (!mounted.current || boundSession.current !== captured) {
        throw new Error('Editor session changed.');
      }
    }

    return actor.current;
  }

  function selectFiles(
    event: ChangeEvent<HTMLInputElement>
  ) {
    if (operation.current || recovery) return;

    const files =
      Array.from(event.target.files ?? []);

    event.target.value = '';

    const next = [
      ...attachments,
      ...files.map((file) => ({ file })),
    ];

    try {
      validateAttachments(next);

      if (
        next.length +
        savedMedia.length > MAX_ATTACHMENTS
      ) {
        throw new Error(
          'A post supports up to 10 attachments.'
        );
      }

      setAttachments(next);
      setExpanded(true);
      setError('');

    } catch (failure) {
      setError(studioError(failure));
    }
  }

  async function removeSaved(
    item: OwnerMedia
  ) {
    if (
      !draft ||
      draft.status !== 'draft' ||
      operation.current ||
      !ready
    ) return;

    operation.current = true;
    setBusy(true);
    setError('');

    try {
      await checkActor();

      const updated =
        await removeMedia(draft, item.id);

      await checkActor();

      setDraft(updated);

      setSavedMedia((old) =>
        old.filter((entry) =>
          entry.id !== item.id
        )
      );

    } catch (failure) {
      if (mounted.current) {
        setError(studioError(failure));
        setRecovery(true);
      }
    } finally {
      operation.current = false;

      if (mounted.current) {
        setBusy(false);
      }
    }
  }

  async function submit(saveAsDraft: boolean) {

    if (
      operation.current ||
      !ready ||
      recovery
    ) return;

    operation.current = true;

    setBusy(true);
    setError('');
    setProgress(null);

    try {
      const currentActor = await checkActor();

      const input = {
        body,
        postType,
        audience,
      };

      let saved: OwnerPost;

      if (
        draft &&
        draft.status === 'published'
      ) {
        // Published media stays unchanged.
        // Caption and audience remain editable.

        const captured = boundSession.current;

        if (!captured || !mounted.current) {
          throw new Error('Editor session unavailable.');
        }

        saved = await sessionMutation<OwnerPost>(
          captured,
          'save_studio_post',
          {
            p_body: body.trim(),
            p_post_type: postType,
            p_audience: audience,
            p_post_id: draft.id,
            p_expected_version: draft.version,
          },
        );

        if (
          !saved ||
          saved.id !== draft.id ||
          saved.identity_id !== draft.identity_id ||
          saved.version <= draft.version
        ) {
          throw new Error('Invalid post update response.');
        }

      } else if (
        !draft &&
        !saveAsDraft &&
        attachments.length === 0
      ) {
        // Preserve atomic text-only publication.

        saved = await publishPost(input);

      } else {

        saved = await saveMediaPost(
          input,
          attachments,

          // Existing drafts are saved in place.
          // Publish them via Create's Publish action.
          !saveAsDraft && !existing,

          (next) => {
            if (
              mounted.current &&
              actor.current === currentActor
            ) {
              setProgress(next);
            }
          },

          draft
        );
      }

      await checkActor();

      if (!existing) {
        setBody('');
        setPostType('general');
        setAudience('public');
        setAttachments([]);
        setSavedMedia([]);
        setDraft(undefined);
      }

      setProgress(null);
      if (compact) setExpanded(false);
      onComplete(saved);

    } catch (failure) {

      if (
        mounted.current &&
        actor.current
      ) {
        setError(studioError(failure));
        setProgress(null);

        if (
          failure instanceof StudioUploadError
        ) {
          // Do not retry the entire file list blindly.
          // Reopen the saved draft for recovery.

          setRecovery(true);
          setAttachments([]);
        }
      }
    } finally {
      operation.current = false;

      if (mounted.current) {
        setBusy(false);
      }
    }
  }

  function onSubmit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();
    void submit(false);
  }

  const length =
    Array.from(body.trim()).length;

  const readyMedia =
    savedMedia.filter(
      (item) => item.status === 'ready'
    ).length;

  const disabled =
    !ready ||
    busy ||
    recovery ||
    length > 5000 ||
    (
      length === 0 &&
      attachments.length === 0 &&
      readyMedia === 0
    );

  const canAttach =
    !draft ||
    draft.status === 'draft';

  return (
    <form
      className={[
        styles.composer,
        compact ? styles.compactComposer : '',
      ].filter(Boolean).join(' ')}
      onSubmit={onSubmit}
    >
      {compact && !expanded && (
        <div className={styles.composerBar}>
          <div className={styles.avatar}>
            {avatar ? (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={avatar}
                alt="Your profile picture"
                onError={() => setAvatar(null)}
              />
            ) : (
              initials(displayName) || 'You'
            )}
          </div>

          <button
            type="button"
            className={styles.composerPrompt}
            onClick={openComposer}
          >
            {body.trim() || attachments.length
              ? 'Continue your post...'
              : "What's happening?"}
          </button>

          <button
            type="button"
            className={styles.composerImage}
            aria-label="Attach images"
            disabled={!ready || busy || recovery}
            onClick={() => imageInput.current?.click()}
          >
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              aria-hidden="true"
            >
              <rect x="3" y="3" width="18" height="18" rx="3" />
              <circle cx="8" cy="8" r="2" />
              <path d="m3 17 5-5 4 4 3-3 6 6" />
            </svg>
          </button>

          <button
            type="button"
            className={styles.composerPlus}
            aria-label="Create post"
            onClick={openComposer}
          >
            +
          </button>
        </div>
      )}

      {compact && expanded && (
        <div className={styles.composerTitle}>
          <div className={styles.composerIdentity}>
            <strong>{displayName || 'Your post'}</strong>
            <select
                aria-label="Post audience"
                className={styles.select}
                value={audience}
                disabled={busy || recovery || !ready}
                onChange={(event) =>
                  setAudience(
                    event.target.value as Audience
                  )
                }
              >
                {Object.entries(audienceLabels).map(
                  ([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  )
                )}
              </select>
          </div>

          <button
            type="button"
            aria-label="Collapse composer"
            className={styles.textButton}
            disabled={busy}
            onClick={() => setExpanded(false)}
          >
            &#x2715;
          </button>
        </div>
      )}

      <div
        className={styles.composerBody}
        hidden={compact && !expanded}
        style={{
          display: compact && !expanded ? 'none' : undefined,
        }}
      >
        <div className={styles.avatar}>
          {avatar ? (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={avatar}
              alt="Your profile picture"
              onError={() => setAvatar(null)}
            />
          ) : (
            initials(displayName) || 'You'
          )}
        </div>

        <div className={styles.composerFields}>
          <textarea
            ref={textareaRef}
            aria-label="Studio post"
            className={styles.textarea}
            placeholder="What's happening?"
            value={body}
            rows={3}
            disabled={busy || recovery || !ready}
            maxLength={10000}
            onChange={(event) =>
              setBody(event.target.value)
            }
          />

          {attachments.length > 0 && (
            <div className={styles.previewGrid}>
              {attachments.map((item, index) => (
                <AttachmentPreview
                  key={
                    `${item.file.name}-${item.file.lastModified}-${index}`
                  }
                  attachment={item}
                  disabled={busy}
                  onRemove={() =>
                    setAttachments((old) =>
                      old.filter(
                        (_, i) => i !== index
                      )
                    )
                  }
                />
              ))}
            </div>
          )}

          {savedMedia.map((item) => (
            <div
              key={item.id}
              className={styles.savedAttachment}
            >
              <div>
                <strong>
                  {item.original_filename}
                </strong>

                <div className={styles.meta}>
                  {item.status === 'ready'
                    ? 'Uploaded'
                    : 'Incomplete upload'}
                </div>
              </div>

              {canAttach && (
                <button
                  type="button"
                  disabled={busy || recovery}
                  className={styles.textButton}
                  onClick={() =>
                    void removeSaved(item)
                  }
                >
                  Remove
                </button>
              )}
            </div>
          ))}

          {canAttach && (
            <div className={styles.mediaToolbar}>

              <input
                ref={imageInput}
                type="file"
                multiple
                hidden
                accept="image/jpeg,image/png,image/webp"
                onChange={selectFiles}
              />

              <input
                ref={audioInput}
                type="file"
                multiple
                hidden
                accept={MEDIA_ACCEPT
                  .split(',')
                  .filter((type) =>
                    type.startsWith('audio/')
                  )
                  .join(',')}
                onChange={selectFiles}
              />

              <input
                ref={videoInput}
                type="file"
                multiple
                hidden
                accept="video/mp4"
                onChange={selectFiles}
              />

              <button
                type="button"
                className={styles.mediaButton}
                title="Add images"
                aria-label="Add images"
                disabled={busy || recovery || !ready}
                onClick={() =>
                  imageInput.current?.click()
                }
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                >
                  <rect
                    x="3" y="3"
                    width="18" height="18"
                    rx="3"
                  />
                  <circle cx="8" cy="8" r="2" />
                  <path d="m3 17 5-5 4 4 3-3 6 6" />
                </svg>
              </button>

              <button
                type="button"
                className={styles.mediaButton}
                title="Add audio"
                aria-label="Add audio"
                disabled={busy || recovery || !ready}
                onClick={() =>
                  audioInput.current?.click()
                }
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                >
                  <path d="M3 10v4M7 6v12M11 3v18M15 7v10M19 5v14M23 10v4" />
                </svg>
              </button>

              <button
                type="button"
                className={styles.mediaButton}
                title="Add video"
                aria-label="Add video"
                disabled={busy || recovery || !ready}
                onClick={() =>
                  videoInput.current?.click()
                }
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                >
                  <rect
                    x="3" y="4"
                    width="18" height="16"
                    rx="3"
                  />
                  <path d="m10 8 6 4-6 4z" />
                </svg>
              </button>

              {(!compact || attachments.length + savedMedia.length > 0) && (
<span className={styles.mediaCount}>
                {attachments.length +
                  savedMedia.length}/10
              </span>
)}
            </div>
          )}

          {(!compact || length >= 4500) && (
<div className={styles.meta}>
            {length}/5000
          </div>
)}

          {progress && (
            <div
              className={styles.uploadProgress}
              role="status"
            >
              <progress
                max={Math.max(progress.total, 1)}
                value={progress.completed}
              />

              <small>
                {progress.stage === 'publishing'
                  ? 'Publishing your post...'
                  : `${progress.stage}: ${progress.filename} (${progress.completed}/${progress.total})`}
              </small>
            </div>
          )}

          {error && (
            <p
              className={styles.error}
              role="alert"
            >
              {error}
            </p>
          )}

          {recovery && (
            <div className={styles.notice}>
              Check your drafts before retrying
              to avoid duplicate uploads.

              {' '}

              <Link href="/create">
                Open Create
              </Link>

              {' '}

              <button
                type="button"
                className={styles.textButton}
                onClick={() =>
                  window.location.reload()
                }
              >
                Reload
              </button>
            </div>
          )}

          <div className={styles.composerFooter}>
            <div className={styles.actions}>
{compact && (
                <details className={styles.composerOptions}>
                  <summary aria-label="More post options">
                    <svg
                      width="22"
                      height="22"
                      viewBox="0 0 24 24"
                      fill="currentColor"
                      aria-hidden="true"
                    >
                      <circle cx="5" cy="12" r="1.7" />
                      <circle cx="12" cy="12" r="1.7" />
                      <circle cx="19" cy="12" r="1.7" />
                    </svg>
                  </summary>

                  <div className={styles.composerOptionsPanel}>
                    <span>Post category</span>
                    <select
                aria-label="Optional classification"
                className={styles.select}
                value={postType}
                disabled={busy || recovery || !ready}
                onChange={(event) =>
                  setPostType(
                    event.target.value as PostType
                  )
                }
              >
                {postTypes.map((type) => (
                  <option
                    key={type.value}
                    value={type.value}
                  >
                    {type.label}
                  </option>
                ))}
              </select>

                    {!existing && (
                <button
                  type="button"
                  className={styles.textButton}
                  disabled={disabled}
                  onClick={() => void submit(true)}
                >
                  Save draft
                </button>
              )}

                    <Link href="/create">
                      Manage drafts
                    </Link>
                  </div>
                </details>
              )}
              {!compact && (
<select
                aria-label="Post audience"
                className={styles.select}
                value={audience}
                disabled={busy || recovery || !ready}
                onChange={(event) =>
                  setAudience(
                    event.target.value as Audience
                  )
                }
              >
                {Object.entries(audienceLabels).map(
                  ([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  )
                )}
              </select>
)}

              {!compact && (
<select
                aria-label="Optional classification"
                className={styles.select}
                value={postType}
                disabled={busy || recovery || !ready}
                onChange={(event) =>
                  setPostType(
                    event.target.value as PostType
                  )
                }
              >
                {postTypes.map((type) => (
                  <option
                    key={type.value}
                    value={type.value}
                  >
                    {type.label}
                  </option>
                ))}
              </select>
)}
            </div>

            <div className={styles.actions}>
              {onCancel && (
                <button
                  type="button"
                  className={styles.textButton}
                  disabled={busy}
                  onClick={onCancel}
                >
                  Cancel
                </button>
              )}

              {!compact && !existing && (
                <button
                  type="button"
                  className={styles.textButton}
                  disabled={disabled}
                  onClick={() => void submit(true)}
                >
                  Save draft
                </button>
              )}

              <button
                type="submit"
                className={styles.primary}
                disabled={disabled}
              >
                {busy
                  ? 'Saving...'
                  : existing
                    ? 'Save changes'
                    : 'Post'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </form>
  );
}
