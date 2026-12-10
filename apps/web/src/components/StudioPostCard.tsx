'use client';

import ReportLink from './ReportLink';


import Link from 'next/link';

import VerificationBadge from './VerificationBadge';
import StudioMedia from './StudioMedia';
import StudioEngagement from './StudioEngagement';

import {
  initials,
  audienceLabels,
  postTypes,
} from '../lib/studio';

import type {
  CollectionPost,
} from '../lib/studioCollections';

import styles from './Studio.module.css';

export default function StudioPostCard({
  post,
}: {
  post: CollectionPost;
}) {
  const profileUrl =
    `/u/${encodeURIComponent(post.handle)}`;

  const category = postTypes.find(
    (item) => item.value === post.post_type
  );

  return (
    <article className={styles.post}>
      <Link href={profileUrl}>
        <div className={styles.avatar}>
          {post.avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={post.avatarUrl}
              alt=""
              loading="lazy"
            />
          ) : initials(post.display_name)}
        </div>
      </Link>

      <div className={styles.postContent}>
        <Link
          className={styles.author}
          href={profileUrl}
        >
          {post.display_name}

          {post.verification_tier != null && (
            <VerificationBadge
              tier={post.verification_tier}
            />
          )}
        </Link>

        <div className={styles.meta}>
          @{post.handle}
          {' / '}

          <Link
            href={`/post/${post.post_id}`}
            className={styles.timestampLink}
          >
            <time dateTime={post.published_at}>
              {new Date(
                post.published_at
              ).toLocaleString()}
            </time>
          </Link>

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
