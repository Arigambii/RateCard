'use client';

import {
  useEffect,
  useState,
} from 'react';

import Link from 'next/link';

import { supabase } from '../lib/supabase';

import {
  getSinglePost,
  type CollectionPost,
} from '../lib/studioCollections';

import StudioPostCard from './StudioPostCard';

import styles from './Studio.module.css';

export default function StudioPostView({
  postId,
}: {
  postId: string;
}) {
  return (
    <PostContent
      key={postId}
      postId={postId}
    />
  );
}

function PostContent({
  postId,
}: {
  postId: string;
}) {
  const [post, setPost] =
    useState<CollectionPost | null>(null);

  const [loading, setLoading] = useState(true);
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
          error: sessionError,
        } = await supabase.auth.getSession();

        if (sessionError) throw sessionError;

        const result = await getSinglePost(postId);

        const {
          data: { session: latest },
          error: latestError,
        } = await supabase.auth.getSession();

        if (latestError) throw latestError;

        if (
          !active ||
          current !== generation ||
          session?.user.id !== latest?.user.id ||
          session?.access_token !== latest?.access_token
        ) return;

        setPost(result);
        setError(false);

      } catch {
        if (
          active &&
          current === generation
        ) {
          setPost(null);
          setError(true);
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

        setPost(null);
        setLoading(true);

        scheduleLoad();
      }
    );

    function onVisibilityChange() {
      generation += 1;

      if (
        document.visibilityState === 'hidden'
      ) {
        window.clearTimeout(timer);
        setPost(null);
        setLoading(true);
      } else {
        scheduleLoad();
      }
    }

    // Revalidate access without replacing the
    // entire post during successful refreshes.

    const interval = window.setInterval(() => {
      if (
        document.visibilityState === 'visible'
      ) {
        scheduleLoad();
      }
    }, 30000);

    document.addEventListener(
      'visibilitychange',
      onVisibilityChange
    );

    return () => {
      active = false;
      generation += 1;

      subscription.unsubscribe();

      window.clearTimeout(timer);
      window.clearInterval(interval);

      document.removeEventListener(
        'visibilitychange',
        onVisibilityChange
      );
    };
  }, [postId, revision]);

  return (
    <main className={styles.standalonePost}>
      <header className={styles.standaloneHeader}>
        <Link
          href="/"
          className={styles.brandLink}
        >
          RateCard.
        </Link>

        <Link
          href="/dashboard"
          className={styles.secondary}
        >
          Home
        </Link>
      </header>

      <div className={styles.timeline}>
        {loading && (
          <p
            className={styles.empty}
            role="status"
          >
            Loading post...
          </p>
        )}

        {error && (
          <div className={styles.empty}>
            <p>Unable to load this post.</p>

            <button
              type="button"
              className={styles.secondary}
              onClick={() => {
                setLoading(true);
                setRevision((old) => old + 1);
              }}
            >
              Retry
            </button>
          </div>
        )}

        {!loading && !error && !post && (
          <div className={styles.empty}>
            <h3>This post is unavailable.</h3>

            <p>
              It may have been removed or its
              audience may be restricted.
            </p>

            <Link
              href="/login"
              className={styles.secondary}
            >
              Sign in
            </Link>
          </div>
        )}

        {post && (
          <StudioPostCard post={post} />
        )}
      </div>
    </main>
  );
}
