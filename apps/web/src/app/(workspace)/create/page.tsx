'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';

import Link from 'next/link';

import { supabase } from '../../../lib/supabase';
import StudioComposer from '../../../components/StudioComposer';

import {
  getMyPosts,
  setPostStatus,
  studioError,
  audienceLabels,
  PAGE_SIZE,
  type OwnerPost,
  type PostStatus,
} from '../../../lib/studio';

import styles from '../../../components/Studio.module.css';

type Filter = 'all' | PostStatus;

const filters: {
  value: Filter;
  label: string;
}[] = [
  { value: 'all', label: 'All posts' },
  { value: 'published', label: 'Published' },
  { value: 'draft', label: 'Drafts' },
  { value: 'archived', label: 'Archived' },
];

export default function CreatePage() {
  const [filter, setFilter] =
    useState<Filter>('all');

  const [posts, setPosts] =
    useState<OwnerPost[]>([]);

  const [editing, setEditing] =
    useState<OwnerPost | null>(null);

  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [ready, setReady] = useState(false);
  const [authKey, setAuthKey] = useState(0);

  const generation = useRef(0);
  const mounted = useRef(false);
  const operation = useRef(false);

  const refresh = useCallback(async () => {
    const current = ++generation.current;

    setLoading(true);
    setPosts([]);
    setError('');

    try {
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();

      if (sessionError) throw sessionError;

      if (!session) {
        throw new Error('Sign in to manage Studio.');
      }

      const data = await getMyPosts(
        filter === 'all' ? null : filter,
        offset
      );

      const {
        data: { session: latest },
        error: latestError,
      } = await supabase.auth.getSession();

      if (latestError) throw latestError;

      if (
        !mounted.current ||
        generation.current !== current ||
        session.user.id !== latest?.user.id ||
        session.access_token !== latest?.access_token
      ) return;

      setPosts(data);
      setReady(true);

    } catch (failure) {
      if (
        mounted.current &&
        generation.current === current
      ) {
        setReady(false);
        setPosts([]);
        setEditing(null);
        setError(studioError(failure));
      }
    } finally {
      if (
        mounted.current &&
        generation.current === current
      ) {
        setLoading(false);
      }
    }
  }, [filter, offset]);

  useEffect(() => {
    mounted.current = true;

    let authTimer: number | undefined;

    const timer = window.setTimeout(() => {
      void refresh();
    }, 0);

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'INITIAL_SESSION') return;

      generation.current += 1;

      setReady(false);
      setPosts([]);
      setEditing(null);
      setNotice('');
      setAuthKey((old) => old + 1);

      window.clearTimeout(authTimer);

      authTimer = window.setTimeout(() => {
        void refresh();
      }, 0);
    });

    function onFocus() {
      if (!operation.current) void refresh();
    }

    window.addEventListener('focus', onFocus);

    return () => {
      mounted.current = false;
      generation.current += 1;

      subscription.unsubscribe();

      window.clearTimeout(timer);
      window.clearTimeout(authTimer);

      window.removeEventListener('focus', onFocus);
    };
  }, [refresh]);

  async function updateStatus(
    post: OwnerPost,
    status: PostStatus
  ) {
    if (operation.current || busy) return;

    if (
      status === 'archived' &&
      !window.confirm('Archive this Studio post?')
    ) return;

    operation.current = true;

    const current = ++generation.current;

    setBusy(true);
    setError('');
    setNotice('');

    try {
      await setPostStatus(post, status);

      if (
        !mounted.current ||
        current !== generation.current
      ) return;

      setNotice(
        status === 'published'
          ? 'Post published.'
          : status === 'archived'
            ? 'Post archived.'
            : 'Post restored to drafts.'
      );

      await refresh();

    } catch (failure) {
      if (
        mounted.current &&
        current === generation.current
      ) {
        setError(studioError(failure));
      }
    } finally {
      operation.current = false;

      if (mounted.current) setBusy(false);
    }
  }

  return (
    <main className={styles.workspace}>
      <h1 className={styles.heading}>
        Create
      </h1>

      {ready && (
        <StudioComposer
          key={`new-${authKey}`}
          onComplete={(post) => {
            setNotice(
              post.status === 'draft'
                ? 'Draft saved.'
                : 'Post published.'
            );

            void refresh();
          }}
        />
      )}

      <div className={styles.manage}>
        <div className={styles.actions}>
          <Link
            href="/portfolio"
            className={styles.secondary}
          >
            Manage portfolio
          </Link>

          <Link
            href="/rate-card"
            className={styles.textButton}
          >
            Manage rate card
          </Link>
        </div>
      </div>

      <nav
        className={styles.tabs}
        aria-label="Studio post filters"
      >
        {filters.map((item) => (
          <button
            key={item.value}
            className={
              filter === item.value
                ? styles.activeTab
                : styles.tab
            }
            aria-pressed={filter === item.value}
            disabled={busy}
            onClick={() => {
              if (filter === item.value) return;

              generation.current += 1;

              setPosts([]);
              setEditing(null);
              setLoading(true);
              setFilter(item.value);
              setOffset(0);
            }}
          >
            {item.label}
          </button>
        ))}
      </nav>

      {notice && (
        <div className={styles.manage}>
          <p role="status" className={styles.notice}>
            {notice}
          </p>
        </div>
      )}

      {error && (
        <div className={styles.manage}>
          <p role="alert" className={styles.error}>
            {error}
          </p>

          <button
            className={styles.secondary}
            onClick={() => void refresh()}
          >
            Refresh
          </button>
        </div>
      )}

      {loading && (
        <p className={styles.empty} role="status">
          Loading your Studio...
        </p>
      )}

      {!loading && !error && posts.length === 0 && (
        <div className={styles.empty}>
          Nothing here yet.
        </div>
      )}

      {posts.map((post) => (
        <div key={post.id}>
          {editing?.id === post.id ? (
            <StudioComposer
              key={`${post.id}-${post.version}-${authKey}`}
              existing={editing}
              onCancel={() => setEditing(null)}
              onComplete={() => {
                setEditing(null);
                setNotice('Changes saved.');
                void refresh();
              }}
            />
          ) : (
            <article className={styles.post}>
              <div className={styles.postContent}>
                <div className={styles.meta}>
                  {post.status.toUpperCase()}
                  {' / '}
                  {audienceLabels[post.audience]}
                  {' / '}
                  {new Date(
                    post.created_at
                  ).toLocaleDateString()}
                </div>

                {post.restricted_at && (
                  <p className={styles.error}>
                    This post is restricted.
                  </p>
                )}

                <p className={styles.body}>
                  {post.body}
                </p>

                <div className={styles.actions}>
                  {!post.restricted_at &&
                    post.status !== 'archived' && (
                      <button
                        className={styles.secondary}
                        disabled={busy}
                        onClick={() => setEditing(post)}
                      >
                        Edit
                      </button>
                    )}

                  {!post.restricted_at &&
                    post.status === 'draft' && (
                      <button
                        className={styles.primary}
                        disabled={busy}
                        onClick={() =>
                          void updateStatus(
                            post,
                            'published'
                          )
                        }
                      >
                        Publish
                      </button>
                    )}

                  {post.status !== 'archived' ? (
                    <button
                      className={styles.textButton}
                      disabled={busy}
                      onClick={() =>
                        void updateStatus(
                          post,
                          'archived'
                        )
                      }
                    >
                      Archive
                    </button>
                  ) : (
                    <button
                      className={styles.secondary}
                      disabled={busy}
                      onClick={() =>
                        void updateStatus(
                          post,
                          'draft'
                        )
                      }
                    >
                      Restore draft
                    </button>
                  )}
                </div>
              </div>
            </article>
          )}
        </div>
      ))}

      {!loading &&
        (offset > 0 || posts.length === PAGE_SIZE) && (
          <div className={styles.loadMore}>
            <div
              className={styles.actions}
              style={{ justifyContent: 'center' }}
            >
              <button
                className={styles.secondary}
                disabled={busy || offset === 0}
                onClick={() => {
                  setEditing(null);
                  setPosts([]);
                  setLoading(true);

                  setOffset(
                    Math.max(0, offset - PAGE_SIZE)
                  );
                }}
              >
                Previous
              </button>

              <button
                className={styles.secondary}
                disabled={
                  busy ||
                  posts.length < PAGE_SIZE ||
                  offset + PAGE_SIZE > 10000
                }
                onClick={() => {
                  setEditing(null);
                  setPosts([]);
                  setLoading(true);

                  setOffset(offset + PAGE_SIZE);
                }}
              >
                Next
              </button>
            </div>
          </div>
        )}
    </main>
  );
}
