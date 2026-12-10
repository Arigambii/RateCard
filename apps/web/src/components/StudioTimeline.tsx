'use client';

import ReportLink from './ReportLink';


import {
  useEffect,
  useRef,
  useState,
} from 'react';

import Link from 'next/link';

import { supabase } from '../lib/supabase';
import VerificationBadge from './VerificationBadge';
import StudioComposer from './StudioComposer';
import StudioMedia from './StudioMedia';
import StudioEngagement from './StudioEngagement';

import {
  getTimeline,
  initials,
  studioError,
  audienceLabels,
  postTypes,
  PAGE_SIZE,
  type Feed,
  type TimelinePost,
} from '../lib/studio';

import styles from './Studio.module.css';

function Avatar({
  post,
}: {
  post: TimelinePost;
}) {
  const [failed, setFailed] = useState(false);

  return (
    <div className={styles.avatar}>
      {post.author.avatar_url && !failed ? (
        // Signed media must not enter a shared image cache.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={post.author.avatar_url}
          alt=""
          loading="lazy"
          onError={() => setFailed(true)}
        />
      ) : (
        initials(post.author.display_name)
      )}
    </div>
  );
}

function TimelineEntry({
  post,
}: {
  post: TimelinePost;
}) {
  const profileUrl =
    `/u/${encodeURIComponent(post.author.handle)}?from=dashboard`;

  const category = postTypes.find(
    (item) => item.value === post.post_type
  );

  return (
    <article className={styles.post}>
      <Link href={profileUrl}>
        <Avatar
          key={post.author.avatar_url ?? post.identity_id}
          post={post}
        />
      </Link>

      <div className={styles.postContent}>
        <Link
          className={styles.author}
          href={profileUrl}
        >
          {post.author.display_name}

          <VerificationBadge
            tier={post.author.verification_tier}
          />
        </Link>

        <div className={styles.meta}>
          @{post.author.handle}
          {' / '}
          <time dateTime={post.published_at}>
            {new Date(
              post.published_at
            ).toLocaleString()}
          </time>

          {post.edited_at && ' / Edited'}

          {post.audience !== 'public' && (
            <>
              {' / '}
              {audienceLabels[post.audience]}
            </>
          )}
        </div>

        {post.post_type !== 'general' && category && (
          <span className={styles.category}>
            {category.label}
          </span>
        )}

        {post.body && (
          <p className={styles.body}>
            {post.body}
          </p>
        )}

        <StudioMedia postId={post.post_id} />

        <>
                  <StudioEngagement postId={post.post_id} />

                  <div style={{
                    display: 'flex',
                    justifyContent: 'flex-end',
                    paddingTop: 4,
                  }}>
                    <ReportLink
                      type="studio_post"
                      id={post.post_id}
                      compact
                    />
                  </div>
                </>
      </div>
    </article>
  );
}

export default function StudioTimeline() {
  const [feed, setFeed] = useState<Feed>('explore');

  const [posts, setPosts] =
    useState<TimelinePost[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [hasMore, setHasMore] = useState(false);
  const [revision, setRevision] = useState(0);
  const [authKey, setAuthKey] = useState(0);
  const [composerReady, setComposerReady] = useState(false);
  const [notice, setNotice] = useState('');

  const generation = useRef(0);
  const mounted = useRef(false);
  const loadingMore = useRef(false);

  useEffect(() => {
    mounted.current = true;

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'INITIAL_SESSION') return;

      generation.current += 1;
      setPosts([]);
      setNotice('');
      setComposerReady(false);
      setLoading(true);
      setAuthKey((old) => old + 1);
      setRevision((old) => old + 1);
    });

    return () => {
      mounted.current = false;
      generation.current += 1;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    const current = ++generation.current;

    let active = true;

    async function load() {
      setLoading(true);
      setPosts([]);
      setError('');
      setHasMore(false);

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

        const data = await getTimeline(feed);

        const {
          data: { session: latest },
          error: latestError,
        } = await supabase.auth.getSession();

        if (latestError) throw latestError;

        if (
          !active ||
          current !== generation.current ||
          session.user.id !== latest?.user.id ||
          session.access_token !== latest?.access_token
        ) return;

        setPosts(data);
        setHasMore(data.length === PAGE_SIZE);
        setComposerReady(true);

      } catch (failure) {
        if (
          active &&
          current === generation.current
        ) {
          setPosts([]);
          setComposerReady(false);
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
  }, [feed, revision]);

  useEffect(() => {
    function refresh() {
      generation.current += 1;
      setPosts([]);
      setLoading(true);
      setRevision((old) => old + 1);
    }

    function onVisibilityChange() {
      if (document.visibilityState === 'hidden') {
        generation.current += 1;
        setPosts([]);
        setLoading(true);
      } else {
        refresh();
      }
    }



    window.addEventListener('focus', refresh);

    document.addEventListener(
      'visibilitychange',
      onVisibilityChange
    );

    return () => {

      window.removeEventListener('focus', refresh);

      document.removeEventListener(
        'visibilitychange',
        onVisibilityChange
      );
    };
  }, []);

  function changeFeed(next: Feed) {
    if (next === feed) return;

    generation.current += 1;

    setPosts([]);
    setLoading(true);
    setHasMore(false);
    setFeed(next);
  }

  async function loadMore() {
    if (
      loadingMore.current ||
      loading ||
      !hasMore ||
      !posts.length
    ) return;

    loadingMore.current = true;

    const current = generation.current;

    setLoading(true);
    setError('');

    try {
      const data = await getTimeline(
        feed,
        posts[posts.length - 1]
      );

      if (
        !mounted.current ||
        current !== generation.current
      ) return;

      setPosts((old) => {
        const known = new Set(
          old.map((post) => post.post_id)
        );

        return [
          ...old,
          ...data.filter(
            (post) => !known.has(post.post_id)
          ),
        ];
      });

      setHasMore(data.length === PAGE_SIZE);

    } catch (failure) {
      if (
        mounted.current &&
        current === generation.current
      ) {
        setPosts([]);
        setHasMore(false);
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
    <main className={styles.timeline}>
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
          onClick={() => {
            generation.current += 1;
            setRevision((old) => old + 1);
          }}
        >
          Refresh feed
        </button>
      </div>

      {composerReady && (
        <StudioComposer
          key={authKey}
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

            setRevision((old) => old + 1);
          }}
        />
      )}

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
              setRevision((old) => old + 1)
            }
          >
            Retry
          </button>
        </div>
      )}

      {!loading && !error && posts.length === 0 && (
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

      {posts.map((post) => (
        <TimelineEntry
          key={post.post_id}
          post={post}
        />
      ))}

      {loading && (
        <p
          role="status"
          className={styles.empty}
        >
          Loading...
        </p>
      )}

      {!loading && hasMore && (
        <div className={styles.loadMore}>
          <button
            className={styles.secondary}
            onClick={() => void loadMore()}
          >
            Load more
          </button>
        </div>
      )}
    </main>
  );
}
