'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

import StudioPostMenu from './StudioPostMenu';
import StudioComposer from './StudioComposer';
import { supabase } from '../lib/supabase';
import {
  type MutationSession,
} from '../lib/sessionMutation';
import type { OwnerPost } from '../lib/studio';
import VerificationBadge from './VerificationBadge';
import StudioMedia from './StudioMedia';
import StudioEngagement from './StudioEngagement';

import {
  initials,
  audienceLabels,
  postTypes,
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

export default function StudioPost({
  post,
  onChanged,
}: {
  post: TimelinePost;
  onChanged?: () => void;
}) {
  const [removed, setRemoved] = useState(false);

  const [editing, setEditing] = useState<{
    record: OwnerPost;
    session: MutationSession;
  } | null>(null);

  useEffect(() => {
    const { data: { subscription } } =
      supabase.auth.onAuthStateChange((event, session) => {
        if (event === 'INITIAL_SESSION') return;

        setEditing((current) => {
          if (!current) return null;

          return (
            session?.user.id === current.session.user.id &&
            session?.access_token === current.session.access_token
          ) ? current : null;
        });
      });

    function onVisibilityChange() {
      if (document.visibilityState === 'hidden') {
        setEditing(null);
      }
    }

    document.addEventListener(
      'visibilitychange',
      onVisibilityChange,
    );

    return () => {
      subscription.unsubscribe();

      document.removeEventListener(
        'visibilitychange',
        onVisibilityChange,
      );
    };
  }, []);

  const profileUrl =
    `/u/${encodeURIComponent(post.author.handle)}?from=dashboard`;

  const category = postTypes.find(
    (item) => item.value === post.post_type
  );

  if (removed) return null;

  return (
    <article className={styles.post}>
      <Link href={profileUrl}>
        <Avatar
          key={post.author.avatar_url ?? post.identity_id}
          post={post}
        />
      </Link>

      <div className={styles.postContent}>
        <div className={styles.postHeaderRow}>
        <Link
          className={styles.author}
          href={profileUrl}
        >
          {post.author.display_name}

          <VerificationBadge
            tier={post.author.verification_tier}
          />
        </Link>

          <StudioPostMenu
            post={post}
            onRemoved={() => {
              setRemoved(true);
              setEditing(null);
              onChanged?.();
            }}
            onEdit={(record, session) => {
              setEditing({ record, session });
            }}
          />
        </div>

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

        {editing ? (
          <StudioComposer
            key={`${editing.record.id}:${editing.record.version}`}
            existing={editing.record}
            expectedSession={editing.session}
            onCancel={() => setEditing(null)}
            onComplete={() => {
              setEditing(null);
              onChanged?.();
            }}
          />
        ) : (
          <>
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

        <StudioEngagement postId={post.post_id} />
          </>
        )}
      </div>
    </article>
  );
}
