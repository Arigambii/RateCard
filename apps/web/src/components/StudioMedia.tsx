'use client';

import {
  useEffect,
  useState,
} from 'react';

import { supabase } from '../lib/supabase';

import {
  getPostMedia,
  signStudioMedia,
  type MediaRecord,
} from '../lib/studioMedia';

import styles from './Studio.module.css';

type SignedMedia = MediaRecord & {
  signedUrl: string;
};

export default function StudioMedia({
  postId,
}: {
  postId: string;
}) {
  return (
    <PostAttachments
      key={postId}
      postId={postId}
    />
  );
}

function PostAttachments({
  postId,
}: {
  postId: string;
}) {
  const [media, setMedia] =
    useState<SignedMedia[]>([]);

  const [error, setError] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let active = true;
    let generation = 0;
    let timer: number | undefined;

    async function load() {
      const current = ++generation;

      try {
        const {
          data: { session },
          error: authError,
        } = await supabase.auth.getSession();

        if (authError) throw authError;

        const records =
          await getPostMedia([postId]);

        const signed = await Promise.all(
          records
            .filter((record) =>
              record.post_id === postId
            )
            .map(async (record) => {
              const signedUrl =
                await signStudioMedia(record);

              return signedUrl
                ? { ...record, signedUrl }
                : null;
            })
        );

        const {
          data: { session: latest },
          error: latestError,
        } = await supabase.auth.getSession();

        if (latestError) throw latestError;

        if (
          !active ||
          generation !== current ||
          session?.user.id !== latest?.user.id ||
          session?.access_token !== latest?.access_token
        ) return;

        const available = signed.filter(
          (item): item is SignedMedia =>
            item !== null
        );

        setMedia(available);
        setError(
          records.length !== available.length
        );

      } catch {
        if (
          active &&
          generation === current
        ) {
          setMedia([]);
          setError(true);
        }
      }
    }

    function scheduleLoad() {
      window.clearTimeout(timer);

      timer = window.setTimeout(() => {
        if (active) void load();
      }, 0);
    }

    scheduleLoad();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'INITIAL_SESSION') return;

      generation += 1;
      setMedia([]);
      scheduleLoad();
    });

    function onVisibilityChange() {
      if (
        document.visibilityState === 'hidden'
      ) {
        generation += 1;
        window.clearTimeout(timer);
        setMedia([]);
      } else {
        scheduleLoad();
      }
    }

    document.addEventListener(
      'visibilitychange',
      onVisibilityChange
    );

    return () => {
      active = false;
      generation += 1;

      subscription.unsubscribe();
      window.clearTimeout(timer);

      document.removeEventListener(
        'visibilitychange',
        onVisibilityChange
      );
    };
  }, [postId, revision]);

  function retryMedia() {
    setMedia([]);
    setError(false);
    setRevision((old) => old + 1);
  }

  if (!media.length && !error) {
    return null;
  }

  return (
    <div className={styles.mediaCollection}>
      {media.map((item) => (
        <div
          key={item.media_id}
          className={styles.mediaItem}
        >
          {item.media_type === 'image' && (
            <a
              href={item.signedUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={styles.imageLink}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={item.signedUrl}
                alt={item.alt_text ?? 'Studio image'}
                loading="lazy"
                onError={() => setError(true)}
              />
            </a>
          )}

          {item.media_type === 'audio' && (
            <div className={styles.audioPlayer}>
              <div className={styles.audioLabel}>
                <svg
                  width="24"
                  height="24"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  aria-hidden="true"
                >
                  <path d="M3 10v4M7 6v12M11 3v18M15 7v10M19 5v14M23 10v4" />
                </svg>

                <span>
                  {item.alt_text || 'Audio'}
                </span>
              </div>

              <audio
                controls
                preload="none"
                src={item.signedUrl}
                onError={() => setError(true)}
                aria-label={
                  item.alt_text || 'Studio audio'
                }
              />
            </div>
          )}

          {item.media_type === 'video' && (
            <video
              controls
              playsInline
              preload="metadata"
              src={item.signedUrl}
              onError={() => setError(true)}
              aria-label={
                item.alt_text || 'Studio video'
              }
            />
          )}
        </div>
      ))}

      {error && (
        <button
          type="button"
          className={styles.secondary}
          onClick={retryMedia}
        >
          Reload media
        </button>
      )}
    </div>
  );
}
