'use client';

import { useState } from 'react';

import styles from './Studio.module.css';

export default function StudioShareButton({
  postId,
}: {
  postId: string;
}) {
  const [copied, setCopied] = useState(false);
  const [manualUrl, setManualUrl] = useState('');

  async function share() {
    const url = new URL(
      `/post/${encodeURIComponent(postId)}`,
      window.location.origin
    ).toString();

    try {
      if (navigator.share) {
        await navigator.share({
          title: 'RateCard Studio',
          url,
        });

        return;
      }

      await navigator.clipboard.writeText(url);

      setCopied(true);
      setManualUrl('');

    } catch (failure) {

      if (
        failure instanceof Error &&
        failure.name === 'AbortError'
      ) return;

      setManualUrl(url);
    }
  }

  return (
    <div className={styles.shareControl}>
      <button
        type="button"
        className={styles.shareButton}
        aria-label="Share post"
        title={copied ? 'Link copied' : 'Share post'}
        onClick={() => void share()}
      >
        <svg
          viewBox="0 0 24 24"
          width="20"
          height="20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.65"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          {copied ? (
            <path d="m5 12 4 4L19 6" />
          ) : (
            <>
              <circle cx="18" cy="5" r="3" />
              <circle cx="6" cy="12" r="3" />
              <circle cx="18" cy="19" r="3" />
              <path d="m8.7 10.5 6.6-4M8.7 13.5l6.6 4" />
            </>
          )}
        </svg>
      </button>

      {copied && (
        <span
          className={styles.shareMessage}
          role="status"
        >
          Copied
        </span>
      )}

      {manualUrl && (
        <div className={styles.shareFallback}>
          <label>
            Copy post link
            <input
              value={manualUrl}
              readOnly
              onFocus={(event) =>
                event.target.select()
              }
            />
          </label>

          <button
            type="button"
            className={styles.textButton}
            onClick={() => setManualUrl('')}
          >
            Close
          </button>
        </div>
      )}
    </div>
  );
}
