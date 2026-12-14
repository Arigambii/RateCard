'use client';

import StudioPost from './StudioPost';


import {
  useCallback,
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

import StudioComposer from './StudioComposer';



import {
  getTimeline,
  revalidateStudioTimeline,
  studioError,
  PAGE_SIZE,
  type Feed,
  type TimelinePost,
} from '../lib/studio';

import styles from './Studio.module.css';

export default function StudioTimeline() {
  const [feed, setFeed] = useState<Feed>('explore');
  const [posts, setPosts] = useState<TimelinePost[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [hasMore, setHasMore] = useState(false);
  const [revision, setRevision] = useState(0);
  const [authKey, setAuthKey] = useState(0);
  const [composerReady, setComposerReady] = useState(false);
  const [notice, setNotice] = useState('');

  const [timelineConcealed, setTimelineConcealed] =
    useState(true);

  const generation = useRef(0);
  const mounted = useRef(false);
  const loadingMore = useRef(false);
  const concealed = useRef(true);

  const retainedPosts = useRef<TimelinePost[]>([]);
  const retainedHasMore = useRef(false);
  const validatedSession = useRef<SessionIdentity>(null);

  const refreshMode = useRef<'initial' | 'revalidate'>(
    'initial'
  );

  function isHidden() {
    return document.visibilityState === 'hidden';
  }

  const concealTimeline = useCallback(() => {
    concealed.current = true;
    validatedSession.current = null;
    setTimelineConcealed(true);
  }, []);

  function revealTimeline() {
    concealed.current = false;
    setTimelineConcealed(false);
  }

  function replacePosts(next: TimelinePost[]) {
    retainedPosts.current = next;
    setPosts(next);
  }

  function updateHasMore(next: boolean) {
    retainedHasMore.current = next;
    setHasMore(next);
  }

  const requestRefresh = useCallback((
    mode: 'initial' | 'revalidate' = 'revalidate'
  ) => {
    generation.current += 1;
    concealTimeline();
    refreshMode.current = mode;
    setLoading(true);
    setRevision((old) => old + 1);
  }, [concealTimeline]);

  useEffect(() => {
    mounted.current = true;

    let observedSession: SessionIdentity = null;
    let timer: number | undefined;

    function scheduleRefresh() {
      window.clearTimeout(timer);

      if (isHidden()) return;

      timer = window.setTimeout(() => {
        if (!mounted.current || isHidden()) return;

        requestRefresh(
          retainedPosts.current.length
            ? 'revalidate'
            : 'initial'
        );
      }, 50);
    }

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

      generation.current += 1;
      concealTimeline();

      if (
        transition === 'account-changed' ||
        transition === 'signed-out'
      ) {
        replacePosts([]);
        updateHasMore(false);
        setNotice('');
        setComposerReady(false);
        setAuthKey((old) => old + 1);
        refreshMode.current = 'initial';
      }

      setLoading(true);
      scheduleRefresh();
    });

    function onVisibilityChange() {
      generation.current += 1;
      concealTimeline();
      window.clearTimeout(timer);

      if (isHidden()) {
        setLoading(true);
        return;
      }

      scheduleRefresh();
    }

    document.addEventListener(
      'visibilitychange',
      onVisibilityChange
    );

    return () => {
      mounted.current = false;
      generation.current += 1;
      validatedSession.current = null;

      window.clearTimeout(timer);
      subscription.unsubscribe();

      document.removeEventListener(
        'visibilitychange',
        onVisibilityChange
      );
    };
  }, [concealTimeline, requestRefresh]);

  useEffect(() => {
    const current = ++generation.current;
    let active = true;

    async function load() {
      if (!active || isHidden()) return;

      concealTimeline();
      setLoading(true);
      setError('');

      const previous = retainedPosts.current;
      const previousHasMore = retainedHasMore.current;

      const revalidating =
        refreshMode.current === 'revalidate' &&
        previous.length > 0;

      try {
        const {
          data: { session },
          error: sessionError,
        } = await supabase.auth.getSession();

        if (sessionError) throw sessionError;

        if (!session) {
          throw new Error(
            'Sign in to access your timeline.'
          );
        }

        const data = revalidating
          ? await revalidateStudioTimeline(
              feed,
              previous.map((post) => post.post_id)
            )
          : await getTimeline(feed);

        const {
          data: { session: latest },
          error: latestError,
        } = await supabase.auth.getSession();

        if (latestError) throw latestError;

        if (
          !active ||
          !mounted.current ||
          isHidden() ||
          current !== generation.current ||
          !sameSession(session, latest)
        ) return;

        replacePosts(data);

        updateHasMore(
          revalidating && data.length > 0
            ? previousHasMore
            : !revalidating && data.length === PAGE_SIZE
        );

        validatedSession.current = {
          user: { id: session.user.id },
          access_token: session.access_token,
        };

        setComposerReady(true);
        revealTimeline();

      } catch (failure) {
        if (
          active &&
          current === generation.current
        ) {
          concealTimeline();
          setError(studioError(failure));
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

    const timer = window.setTimeout(() => {
      void load();
    }, 0);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [feed, revision, concealTimeline]);

  function changeFeed(next: Feed) {
    if (next === feed) return;

    generation.current += 1;
    concealTimeline();

    replacePosts([]);
    updateHasMore(false);

    refreshMode.current = 'initial';

    setLoading(true);
    setFeed(next);
  }

  async function loadMore() {
    const expected = validatedSession.current;

    if (
      loadingMore.current ||
      loading ||
      concealed.current ||
      isHidden() ||
      !expected ||
      !retainedHasMore.current ||
      !retainedPosts.current.length
    ) return;

    loadingMore.current = true;

    const current = generation.current;
    const previous = retainedPosts.current;
    const cursor = previous[previous.length - 1];

    setLoading(true);
    setError('');

    try {
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();

      if (sessionError) throw sessionError;

      if (
        !mounted.current ||
        current !== generation.current ||
        concealed.current ||
        isHidden() ||
        !sameSession(expected, session)
      ) return;

      const data = await getTimeline(feed, cursor);

      const {
        data: { session: latest },
        error: latestError,
      } = await supabase.auth.getSession();

      if (latestError) throw latestError;

      if (
        !mounted.current ||
        current !== generation.current ||
        concealed.current ||
        isHidden() ||
        !sameSession(expected, latest)
      ) return;

      const known = new Set(
        retainedPosts.current.map((post) => post.post_id)
      );

      replacePosts([
        ...retainedPosts.current,
        ...data.filter((post) => !known.has(post.post_id)),
      ]);

      updateHasMore(data.length === PAGE_SIZE);

    } catch (failure) {
      if (
        mounted.current &&
        current === generation.current
      ) {
        concealTimeline();
        setError(studioError(failure));
      }
    } finally {
      loadingMore.current = false;

      if (
        mounted.current &&
        current === generation.current
      ) {
        setLoading(false);
      }
    }
  }

  return (
    <main className={`${styles.timeline} ${styles.timelineWithComposer}`}>
      <nav
        className={styles.tabs}
        aria-label="Home timelines"
      >
        {(['explore', 'following'] as const).map(
          (item) => (
            <button
              key={item}
              type="button"
              aria-pressed={feed === item}
              className={
                feed === item
                  ? styles.activeTab
                  : styles.tab
              }
              onClick={() => changeFeed(item)}
            >
              {item === 'explore'
                ? 'Explore'
                : 'Following'}
            </button>
          )
        )}
      </nav>

      <div className={styles.feedRefresh}>
        <Link
          href="/saved"
          className={styles.savedShortcut}
        >
          <svg
            width="17"
            height="17"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            aria-hidden="true"
          >
            <path d="M6 3h12v18l-6-4-6 4V3Z" />
          </svg>
          Saved
        </Link>
        <button
          type="button"
          className={styles.textButton}
          disabled={loading}
          onClick={() => requestRefresh('initial')}
        >
          Refresh feed
        </button>
      </div>

      {notice && (
        <div className={styles.manage}>
          <p
            role="status"
            className={styles.notice}
          >
            {notice}
          </p>
        </div>
      )}

      {error && (
        <div className={styles.manage}>
          <p
            role="alert"
            className={styles.error}
          >
            {error}
          </p>

          <Link
            href="/profile"
            className={styles.secondary}
          >
            My profile
          </Link>

          <button
            className={styles.textButton}
            onClick={() =>
              requestRefresh(
                retainedPosts.current.length
                  ? 'revalidate'
                  : 'initial'
              )
            }
          >
            Retry
          </button>
        </div>
      )}

      {!timelineConcealed && !loading && !error && posts.length === 0 && (
        <section className={styles.empty}>
          <h3>
            {feed === 'following'
              ? 'Your community starts here.'
              : 'Start the conversation.'}
          </h3>

          <p>
            {feed === 'following'
              ? 'Follow professionals to see their creative activity here.'
              : 'Share an idea, experiment or creative update.'}
          </p>

          <Link
            href="/discover"
            className={styles.secondary}
          >
            Discover people
          </Link>
        </section>
      )}

      <div
        inert={timelineConcealed}
        aria-hidden={timelineConcealed}
        aria-busy={loading}
        style={{
          visibility: timelineConcealed
            ? 'hidden'
            : undefined,
        }}
      >
        {posts.map((post) => (
          <StudioPost
            key={post.post_id}
            post={post}
            onChanged={() => requestRefresh('revalidate')}
          />
        ))}
      </div>

      {loading && (
        <p
          role="status"
          className={styles.empty}
        >
          Loading...
        </p>
      )}

      {!timelineConcealed && !loading && hasMore && (
        <div className={styles.loadMore}>
          <button
            className={styles.secondary}
            onClick={() => void loadMore()}
          >
            Load more
          </button>
        </div>
      )}
      {composerReady && (
        <div
          className={styles.composerDock}
          inert={timelineConcealed}
          aria-hidden={timelineConcealed}
          style={{
            visibility: timelineConcealed
              ? 'hidden'
              : undefined,
          }}
        >
        <StudioComposer
          key={authKey}
          compact
          onComplete={(post) => {
            setNotice(
              post.status === 'draft'
                ? 'Draft saved. Manage it in Create.'
                : 'Your post has been published.'
            );

            if (
              post.status === 'published' &&
              post.audience !== 'public'
            ) {
              changeFeed('following');
            }

            requestRefresh('initial');
          }}
        />
        </div>
      )}

    </main>
  );
}
