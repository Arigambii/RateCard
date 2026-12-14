'use client';

import {
  useEffect,
  useRef,
  useState,
} from 'react';

import { supabase } from '../lib/supabase';

import {
  classifySessionTransition,
  type SessionIdentity,
} from '../lib/sessionLifecycle';

import {
  getPostMedia,
  resolveStudioMedia,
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

  const [mediaConcealed, setMediaConcealed] =
    useState(true);

  const mediaContainer = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    let generation = 0;
    let timer: number | undefined;

    function isHidden() {
      return document.visibilityState === 'hidden';
    }

    function concealMedia() {
      setMediaConcealed(true);

      mediaContainer.current
        ?.querySelectorAll<HTMLMediaElement>('audio, video')
        .forEach((element) => element.pause());
    }

    async function load() {
      if (!active || isHidden()) return;

      const current = ++generation;

      concealMedia();

      try {
        const {
          data: { session },
          error: authError,
        } = await supabase.auth.getSession();

        if (authError) throw authError;

        const records =
          await getPostMedia([postId]);

        const signed = await resolveStudioMedia(
          records.filter(record => record.post_id === postId),
          session,
        );

        const {
          data: { session: latest },
          error: latestError,
        } = await supabase.auth.getSession();

        if (latestError) throw latestError;

        if (
          !active ||
          isHidden() ||
          generation !== current ||
          session?.user.id !== latest?.user.id ||
          session?.access_token !== latest?.access_token
        ) return;

        const available = signed;

        setMedia(available);
        setError(
          records.length !== available.length
        );
        setMediaConcealed(false);

      } catch {
        if (
          active &&
          generation === current
        ) {
          setMedia([]);
          setError(true);
          setMediaConcealed(false);
        }
      }
    }

    function scheduleLoad() {
      generation += 1;
      window.clearTimeout(timer);

      concealMedia();

      if (isHidden()) return;

      timer = window.setTimeout(() => {
        if (active && !isHidden()) void load();
      }, 50);
    }

    scheduleLoad();

    let observedSession: SessionIdentity = null;

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      const transition = classifySessionTransition(
        observedSession,
        session,
        event,
      );

      observedSession =
        event === 'SIGNED_OUT' ? null : session;

      if (
        transition === 'initial' ||
        (
          transition === 'unchanged' &&
          event === 'SIGNED_IN'
        )
      ) return;

      generation += 1;
      concealMedia();

      if (
        transition === 'account-changed' ||
        transition === 'signed-out'
      ) {
        setMedia([]);
        setError(false);
      }

      scheduleLoad();
    });

    function onVisibilityChange() {
      if (
        document.visibilityState === 'hidden'
      ) {
        generation += 1;
        window.clearTimeout(timer);
        concealMedia();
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
    setMediaConcealed(true);
    setError(false);
    setRevision((old) => old + 1);
  }

  if (!media.length && !error) {
    return null;
  }

  const visualCount = media.filter(
    (item) =>
      item.media_type === 'image' ||
      item.media_type === 'video'
  ).length;

  const multiVisual = visualCount > 1;

  return (
    <div
      ref={mediaContainer}
      className={[
        styles.mediaCollection,
        multiVisual ? styles.mediaGrid : '',
      ].filter(Boolean).join(' ')}
      inert={mediaConcealed}
      aria-hidden={mediaConcealed}
      style={{
        visibility: mediaConcealed
          ? 'hidden'
          : undefined,
      }}
    >
      {media.map((item) => (
        <div
          key={item.media_id}
          className={[
            styles.mediaItem,
            item.media_type === 'audio'
              ? styles.mediaAudioItem
              : styles.mediaVisualItem,
          ].join(' ')}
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
