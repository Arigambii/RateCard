'use client';

import {
  useEffect,
  useState,
} from 'react';

import Link from 'next/link';

import { supabase } from '../lib/supabase';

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

export default function StudioCollection() {
  const [posts, setPosts] =
    useState<SavedPost[]>([]);

  const [offset, setOffset] = useState(0);
  const [revision, setRevision] = useState(0);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let generation = 0;
    let timer: number | undefined;

    async function load() {
      const current = ++generation;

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
          current !== generation ||
          latest?.user.id !== session.user.id ||
          latest.access_token !== session.access_token
        ) return;

        setPosts(result);

      } catch (failure) {
        if (
          active &&
          current === generation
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
          current === generation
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
      (event) => {
        if (event === 'INITIAL_SESSION') return;

        generation += 1;

        setPosts([]);
        setLoading(true);
        setBusy(null);

        scheduleLoad();
      }
    );

    function onVisibilityChange() {
      generation += 1;

      if (
        document.visibilityState === 'hidden'
      ) {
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
      generation += 1;

      window.clearTimeout(timer);
      subscription.unsubscribe();

      document.removeEventListener(
        'visibilitychange',
        onVisibilityChange
      );
    };
  }, [offset, revision]);

  async function removeSaved(item: SavedPost) {
    if (busy || loading) return;

    setBusy(item.post_id);
    setError('');

    try {
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();

      if (sessionError || !session) {
        throw new Error('Sign in again.');
      }

      await setBookmark(item.post_id, false);

      const {
        data: { session: latest },
        error: latestError,
      } = await supabase.auth.getSession();

      if (latestError) throw latestError;

      if (
        session.user.id !== latest?.user.id
      ) return;

      if (posts.length === 1 && offset > 0) {
        setOffset(
          Math.max(0, offset - SAVED_PAGE_SIZE)
        );
      }

      setRevision((old) => old + 1);

    } catch {
      setError('Unable to remove saved post.');
    } finally {
      setBusy(null);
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
