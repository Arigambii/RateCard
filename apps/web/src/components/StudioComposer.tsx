'use client';

import {
  useRef,
  useState,
  type FormEvent,
} from 'react';

import {
  publishPost,
  savePost,
  studioError,
  postTypes,
  audienceLabels,
  type Audience,
  type PostType,
  type OwnerPost,
} from '../lib/studio';

import styles from './Studio.module.css';

type Props = {
  existing?: OwnerPost;
  onComplete: (post: OwnerPost) => void;
  onCancel?: () => void;
};

export default function StudioComposer({
  existing,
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

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const operation = useRef(false);

  async function submit(draft: boolean) {
    if (operation.current) return;

    operation.current = true;

    setBusy(true);
    setError('');

    try {
      const input = {
        body,
        postType,
        audience,
      };

      const saved = existing || draft
        ? await savePost(input, existing)
        : await publishPost(input);

      if (!existing) {
        setBody('');
        setPostType('general');
        setAudience('public');
      }

      onComplete(saved);

    } catch (failure) {
      setError(studioError(failure));

    } finally {
      operation.current = false;
      setBusy(false);
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submit(false);
  }

  const length = Array.from(body.trim()).length;

  const disabled =
    busy || length === 0 || length > 5000;

  return (
    <form
      className={styles.composer}
      onSubmit={onSubmit}
    >
      <div className={styles.composerBody}>
        <div
          className={styles.avatar}
          aria-hidden="true"
        >
          <svg
            width="23"
            height="23"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
          >
            <circle cx="12" cy="8" r="4" />
            <path d="M4 21v-2a8 8 0 0 1 16 0v2" />
          </svg>
        </div>

        <div className={styles.composerFields}>
          <textarea
            aria-label="Studio post"
            className={styles.textarea}
            placeholder="What's on your creative mind?"
            value={body}
            disabled={busy}
            rows={3}
            maxLength={10000}
            onChange={(event) =>
              setBody(event.target.value)
            }
          />

          <div className={styles.meta}>
            {length}/5000
          </div>

          {error && (
            <p
              role="alert"
              className={styles.error}
            >
              {error}
            </p>
          )}

          <div className={styles.composerFooter}>
            <div className={styles.actions}>
              <select
                aria-label="Post audience"
                className={styles.select}
                value={audience}
                disabled={busy}
                onChange={(event) =>
                  setAudience(
                    event.target.value as Audience
                  )
                }
              >
                {Object.entries(audienceLabels).map(
                  ([value, label]) => (
                    <option
                      key={value}
                      value={value}
                    >
                      {label}
                    </option>
                  )
                )}
              </select>

              <select
                aria-label="Optional classification"
                className={styles.select}
                value={postType}
                disabled={busy}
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
