'use client';

import {
  useEffect,
  useRef,
  useState,
} from 'react';

import Link from 'next/link';

import { supabase } from '../lib/supabase';

import {
  classifySessionTransition,
  sameSession,
  type SessionIdentity,
} from '../lib/sessionLifecycle';

import type {
  MutationSession,
} from '../lib/sessionMutation';

import {
  getSavedPosts,
  SAVED_PAGE_SIZE,
  type SavedPost,
} from '../lib/studioCollections';

import {
  setBookmark,
} from '../lib/studioEngagement';

import StudioPostCard from './StudioPostCard';

import styles from './Studio.module.css';

function isDocumentHidden(): boolean {
  return document.visibilityState === 'hidden';
}

export default function StudioCollection() {
  const generation = useRef(0);
  const mounted = useRef(false);
  const operation = useRef(false);

  const validatedSession =
    useRef<MutationSession | null>(null);

  const [renderedSession, setRenderedSession] =
    useState<MutationSession | null>(null);

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
      generation.current += 1;
      validatedSession.current = null;
    };
  }, []);
  const [posts, setPosts] =
    useState<SavedPost[]>([]);

  const [offset, setOffset] = useState(0);
  const [revision, setRevision] = useState(0);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let observedSession: SessionIdentity = null;
    let timer: number | undefined;

    generation.current += 1;
    validatedSession.current = null;

    async function load() {
      if (!active || isDocumentHidden()) return;

      const current = ++generation.current;

      validatedSession.current = null;
      setRenderedSession(null);

      setLoading(true);
      setPosts([]);
      setError('');

      try {
        const {
          data: { session },
          error: sessionError,
        } = await supabase.auth.getSession();

        if (sessionError || !session) {
          throw new Error(
            'Sign in to view your saved posts.'
          );
        }

        const result = await getSavedPosts(offset);

        const {
          data: { session: latest },
          error: latestError,
        } = await supabase.auth.getSession();

        if (latestError) throw latestError;

        if (
          !active ||
          current !== generation.current ||
          latest?.user.id !== session.user.id ||
          latest.access_token !== session.access_token
        ) return;

        if (isDocumentHidden()) return;

        const binding: MutationSession = {
          user: { id: session.user.id },
          access_token: session.access_token,
        };

        validatedSession.current = binding;
        setRenderedSession(binding);

        setPosts(result);

      } catch (failure) {
        if (
          active &&
          current === generation.current
        ) {
          setPosts([]);

          setError(
            failure &&
            typeof failure === 'object' &&
            'message' in failure
              ? String(failure.message)
              : 'Unable to retrieve saved posts.'
          );
        }
      } finally {
        if (
          active &&
          current === generation.current
        ) {
          setLoading(false);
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
    } = supabase.auth.onAuthStateChange(
      (event, session) => {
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

        generation.current += 1;
        validatedSession.current = null;
        setRenderedSession(null);

        setPosts([]);
        setLoading(true);

        if (!isDocumentHidden()) {
          scheduleLoad();
        }
      }
    );

    function onVisibilityChange() {
      generation.current += 1;
      validatedSession.current = null;
      setRenderedSession(null);

      if (isDocumentHidden()) {
        window.clearTimeout(timer);
        setPosts([]);
        setLoading(true);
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
      generation.current += 1;
      validatedSession.current = null;

      window.clearTimeout(timer);
      subscription.unsubscribe();

      document.removeEventListener(
        'visibilitychange',
        onVisibilityChange
      );
    };
  }, [offset, revision]);

  async function removeSaved(item: SavedPost) {
    if (
      operation.current ||
      busy ||
      loading ||
      !mounted.current ||
      !renderedSession ||
      renderedSession !== validatedSession.current ||
      isDocumentHidden()
    ) return;

    const expected = renderedSession;
    const current = generation.current;

    operation.current = true;

    setBusy(item.post_id);
    setError('');

    try {
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();

      if (
        sessionError ||
        !session ||
        !sameSession(expected, session)
      ) {
        throw new Error('Session changed. Refresh and try again.');
      }

      if (
        !mounted.current ||
        current !== generation.current ||
        expected !== validatedSession.current ||
        isDocumentHidden()
      ) return;

      await setBookmark(expected, item.post_id, false);

      const {
        data: { session: latest },
        error: latestError,
      } = await supabase.auth.getSession();

      if (latestError) throw latestError;

      if (
        !mounted.current ||
        current !== generation.current ||
        !sameSession(expected, latest) ||
        expected !== validatedSession.current ||
        isDocumentHidden()
      ) return;

      validatedSession.current = null;
      setRenderedSession(null);

      if (posts.length === 1 && offset > 0) {
        setOffset(
          Math.max(0, offset - SAVED_PAGE_SIZE)
        );
      }

      setRevision((old) => old + 1);

    } catch {
      if (
        mounted.current &&
        current === generation.current &&
        expected === validatedSession.current
      ) {
        setError('Unable to remove saved post. Refresh before trying again.');
      }
    } finally {
      operation.current = false;

      if (mounted.current) {
        setBusy(null);
      }
    }
  }

  return (
    <main className={styles.timeline}>
      <div className={styles.collectionHeader}>
        <Link
          href="/dashboard"
          className={styles.timestampLink}
          aria-label="Back to Home"
        >
          {'\u2190'}
        </Link>

        <div>
          <h1>Saved</h1>
          <p>Only you can see your saved posts.</p>
        </div>

        <button
          type="button"
          className={styles.textButton}
          disabled={loading || busy !== null}
          onClick={() =>
            setRevision((old) => old + 1)
          }
        >
          Refresh
        </button>
      </div>

      {loading && (
        <p className={styles.empty} role="status">
          Loading saved posts...
        </p>
      )}

      {error && (
        <p
          className={styles.error}
          role="alert"
        >
          {error}
        </p>
      )}

      {!loading && !error && posts.length === 0 && (
        <div className={styles.empty}>
          <h3>
            {offset === 0
              ? 'Keep what inspires you.'
              : 'No more saved posts.'}
          </h3>

          <p>
            {offset === 0
              ? 'Bookmark creative work, ideas and conversations to revisit them here.'
              : 'Return to your previous saved posts.'}
          </p>

          <Link
            href="/dashboard"
            className={styles.secondary}
          >
            Explore Studio
          </Link>
        </div>
      )}

      {posts.map((item) => (
        <div key={item.post_id}>
          <StudioPostCard post={item.post} />

          <div className={styles.savedRow}>
            <span>
              Saved {new Date(
                item.saved_at
              ).toLocaleDateString()}
            </span>

            <button
              type="button"
              className={styles.textButton}
              disabled={busy !== null}
              onClick={() =>
                void removeSaved(item)
              }
            >
              {busy === item.post_id
                ? 'Removing...'
                : 'Remove from saved'}
            </button>
          </div>
        </div>
      ))}

      {!loading &&
        (offset > 0 ||
          posts.length === SAVED_PAGE_SIZE) && (
          <div className={styles.collectionPagination}>
            <button
              type="button"
              className={styles.secondary}
              disabled={offset === 0 || busy !== null}
              onClick={() =>
                setOffset(
                  Math.max(
                    0,
                    offset - SAVED_PAGE_SIZE
                  )
                )
              }
            >
              Previous
            </button>

            <button
              type="button"
              className={styles.secondary}
              disabled={
                busy !== null ||
                posts.length < SAVED_PAGE_SIZE ||
                offset + SAVED_PAGE_SIZE > 10000
              }
              onClick={() =>
                setOffset(
                  offset + SAVED_PAGE_SIZE
                )
              }
            >
              Next
            </button>
          </div>
        )}
    </main>
  );
}
