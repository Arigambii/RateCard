'use client';

import StudioPost from './StudioPost';
import type { TimelinePost } from '../lib/studio';


import {
  useEffect,
  useState,
} from 'react';

import { supabase } from '../lib/supabase';



import styles from './SocialProfile.module.css';

type Post = Omit<TimelinePost, 'author'>;

type ProfileAuthor = TimelinePost['author'];

type Props = {
  handle: string;
  identityId: string;
  author: ProfileAuthor;
};

const PAGE_SIZE = 24;



export default function PublicStudio(props: Props) {
  return (
    <StudioContent
      key={`${props.identityId}:${props.handle}`}
      {...props}
    />
  );
}
function StudioContent({
  handle,
  identityId,
  author,
}: Props) {
  const [posts, setPosts] =
    useState<Post[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [offset, setOffset] = useState(0);
  const [revision, setRevision] = useState(0);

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

        setPosts(
          (data as Post[]).filter(
            (post) => post.identity_id === identityId
          )
        );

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
  }, [handle, identityId, offset, revision]);

  if (loading) {
    return (
      <p className={styles.studioEmpty} role="status">
        Loading posts...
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
        <StudioPost
          key={post.post_id}
          onChanged={() => setRevision((value) => value + 1)}
          post={{
            ...post,
            author,
          }}
        />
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
