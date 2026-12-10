'use client';

import ReportLink from './ReportLink';


import {
  useEffect,
  useState,
} from 'react';

import { supabase } from '../lib/supabase';
import StudioMedia from './StudioMedia';
import StudioEngagement from './StudioEngagement';

import styles from './SocialProfile.module.css';

type Post = {
  post_id: string;
  identity_id: string;
  body: string;
  post_type: string;
  audience: 'public' | 'connections' | 'private';
  published_at: string;
  edited_at: string | null;
};

const PAGE_SIZE = 24;

const labels: Record<string, string> = {
  general: '',
  work_in_progress: 'Work in progress',
  experiment: 'Experiment',
  inspiration: 'Inspiration',
  achievement: 'Achievement',
  question: 'Question',
};

export default function PublicStudio({
  handle,
}: {
  handle: string;
}) {
  return (
    <StudioContent
      key={handle}
      handle={handle}
    />
  );
}

function StudioContent({
  handle,
}: {
  handle: string;
}) {
  const [posts, setPosts] =
    useState<Post[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [offset, setOffset] = useState(0);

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

        if (sessionError) throw sessionError;

        const { data, error: rpcError } =
          await supabase.rpc(
            'get_profile_studio',
            {
              p_handle: handle,
              p_limit: PAGE_SIZE,
              p_offset: offset,
            }
          );

        if (rpcError) throw rpcError;

        const {
          data: { session: latestSession },
          error: latestError,
        } = await supabase.auth.getSession();

        if (latestError) throw latestError;

        if (!active || current !== generation) {
          return;
        }

        if (
          session?.user.id !== latestSession?.user.id ||
          session?.access_token !== latestSession?.access_token
        ) {
          return;
        }

        if (!Array.isArray(data)) {
          throw new Error('Invalid Studio response.');
        }

        setPosts(data as Post[]);

      } catch {
        if (active && current === generation) {
          setPosts([]);
          setError(
            'Studio content is temporarily unavailable.'
          );
        }
      } finally {
        if (active && current === generation) {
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
    } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'INITIAL_SESSION') return;

      generation += 1;

      setPosts([]);
      setError('');
      setLoading(true);

      scheduleLoad();
    });

    function onVisibilityChange() {
      generation += 1;

      if (document.visibilityState === 'hidden') {
        window.clearTimeout(timer);
        setPosts([]);
        setLoading(true);
      } else {
        scheduleLoad();
      }
    }

    function onFocus() {
      if (document.visibilityState === 'visible') {
        scheduleLoad();
      }
    }

    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        scheduleLoad();
      }
    }, 30000);

    document.addEventListener(
      'visibilitychange',
      onVisibilityChange
    );

    window.addEventListener('focus', onFocus);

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

      window.removeEventListener('focus', onFocus);
    };
  }, [handle, offset]);

  if (loading) {
    return (
      <p className={styles.studioEmpty} role="status">
        Loading Studio...
      </p>
    );
  }

  if (error) {
    return (
      <p className={styles.studioEmpty} role="alert">
        {error}
      </p>
    );
  }

  return (
    <div>
      {posts.length === 0 && (
        <div className={styles.studioEmpty}>
          <strong>No posts yet.</strong>

          <p>
            Creative thoughts, experiments and
            updates will appear here.
          </p>
        </div>
      )}

      {posts.map((post) => (
        <article
          key={post.post_id}
          className={styles.studioPost}
        >
          <div className={styles.postMeta}>
            <span>@{handle}</span>

            <time dateTime={post.published_at}>
              {new Date(
                post.published_at
              ).toLocaleDateString()}
            </time>

            {post.edited_at && (
              <span>Edited</span>
            )}

            {post.audience !== 'public' && (
              <span>
                {post.audience === 'private'
                  ? 'Only me'
                  : 'Connections'}
              </span>
            )}
          </div>

          {labels[post.post_type] && (
            <span className={styles.postCategory}>
              {labels[post.post_type]}
            </span>
          )}

          {post.body && (
            <p className={styles.postBody}>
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
        </article>
      ))}

      {(offset > 0 || posts.length === PAGE_SIZE) && (
        <div className={styles.studioPagination}>
          <button
            type="button"
            disabled={offset === 0}
            onClick={() => {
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
            type="button"
            disabled={
              posts.length < PAGE_SIZE ||
              offset + PAGE_SIZE > 10000
            }
            onClick={() => {
              setPosts([]);
              setLoading(true);
              setOffset(offset + PAGE_SIZE);
            }}
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
}
