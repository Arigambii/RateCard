'use client';

import {
  useEffect,
  useRef,
  useState,
} from 'react';

import Link from 'next/link';

import { supabase } from '../lib/supabase';

import type {
  MutationSession,
} from '../lib/sessionMutation';

import {
  classifySessionTransition,
  sameSession,
  type SessionIdentity,
} from '../lib/sessionLifecycle';
import VerificationBadge from './VerificationBadge';
import StudioShareButton from './StudioShareButton';

import {
  getEngagement,
  setReaction,
  setBookmark,
  getComments,
  addComment,
  removeComment,
  reactions,
  type Reaction,
  type Engagement,
  type StudioComment,
  type StudioReplyTarget,
  revalidateStudioReplyTarget,
} from '../lib/studioEngagement';

import styles from './StudioEngagement.module.css';

function isDocumentHidden(): boolean {
  return document.visibilityState === 'hidden';
}

function Symbol({
  name,
  filled = false,
}: {
  name: Reaction | 'comment' | 'bookmark';
  filled?: boolean;
}) {
  const paths: Record<typeof name, string> = {
    appreciate:
      'M20.8 4.6a5.5 5.5 0 0 0-7.8 0l-1 1-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21l7.8-7.6 1-1a5.5 5.5 0 0 0 0-7.8Z',
    inspired:
      'M9 18h6M10 22h4M9 15a6 6 0 1 1 6 0v3H9z',
    impressive:
      'M12 22c-4 0-7-3-7-7 0-3 2-5 4-7 0 3 1 4 2 4 0-5 3-8 4-10 0 4 4 7 4 13 0 4-3 7-7 7Z',
    collaborate:
      'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM17 8h6M20 5v6',
    comment:
      'M21 11.5a8.5 8.5 0 0 1-8.5 8.5 9 9 0 0 1-4-.9L3 21l1.9-5.5A8.5 8.5 0 1 1 21 11.5Z',
    bookmark:
      'M6 3h12v18l-6-4-6 4V3Z',
  };

  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}

export default function StudioEngagement({
  postId,
}: {
  postId: string;
}) {
  return (
    <EngagementControls
      key={postId}
      postId={postId}
    />
  );
}

function EngagementControls({
  postId,
}: {
  postId: string;
}) {
  const [summary, setSummary] =
    useState<Engagement | null>(null);

  const [comments, setComments] =
    useState<StudioComment[]>([]);

  const [replies, setReplies] =
    useState<Record<string, StudioComment[]>>({});

  const [showComments, setShowComments] =
    useState(false);

  const [showReactions, setShowReactions] =
    useState(false);

  const [body, setBody] = useState('');

  const [replyParentId, setReplyParentId] =
    useState<string | null>(null);

  const replyParentRef = useRef<string | null>(null);

  const [replyTo, setReplyTo] =
    useState<StudioReplyTarget | null>(null);

  function clearReplyTarget() {
    replyParentRef.current = null;
    setReplyParentId(null);
    setReplyTo(null);
  }

  const [offset, setOffset] = useState(0);

  const [revision, setRevision] = useState(0);

  const [busy, setBusy] = useState(false);

  const [error, setError] = useState('');

  const generation = useRef(0);

  const mounted = useRef(false);

  const operation = useRef(false);

  const validatedSession =
    useRef<MutationSession | null>(null);

  const [renderedSession, setRenderedSession] =
    useState<MutationSession | null>(null);

  useEffect(() => {
    mounted.current = true;

    let observedSession: SessionIdentity = null;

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
      validatedSession.current = null;
      setRenderedSession(null);

      setSummary(null);
      setComments([]);
      setReplies({});
      setReplyTo(null);
      setShowReactions(false);

      if (
        transition === 'account-changed' ||
        transition === 'signed-out'
      ) {
        replyParentRef.current = null;
        setReplyParentId(null);
        setBody('');
        setShowComments(false);
        setOffset(0);
      }

      setRevision((old) => old + 1);
    });

    function onVisibilityChange() {
      if (isDocumentHidden()) {
        generation.current += 1;
        validatedSession.current = null;
        setRenderedSession(null);
        setSummary(null);
        setComments([]);
        setReplies({});
        setReplyTo(null);
      } else {
        setRevision((old) => old + 1);
      }
    }

    document.addEventListener(
      'visibilitychange',
      onVisibilityChange
    );

    return () => {
      mounted.current = false;
      generation.current += 1;
      validatedSession.current = null;

      subscription.unsubscribe();

      document.removeEventListener(
        'visibilitychange',
        onVisibilityChange
      );
    };
  }, []);

  useEffect(() => {
    let active = true;

    const current = ++generation.current;
    validatedSession.current = null;

    async function load() {
      if (!active || isDocumentHidden()) return;

      setReplyTo(null);

      try {
        const {
          data: { session },
          error: sessionError,
        } = await supabase.auth.getSession();

        if (sessionError) throw sessionError;

        const data = await getEngagement(postId);

        const result =
          data && showComments
            ? await getComments(postId, null, offset)
            : [];

        const intendedParent = replyParentRef.current;

        const target =
          session && data?.can_interact && intendedParent
            ? await revalidateStudioReplyTarget(
                session,
                postId,
                intendedParent
              )
            : null;

        const {
          data: { session: latest },
          error: latestError,
        } = await supabase.auth.getSession();

        if (latestError) throw latestError;

        if (
          !active ||
          isDocumentHidden() ||
          intendedParent !== replyParentRef.current ||
          current !== generation.current ||
          session?.user.id !== latest?.user.id ||
          session?.access_token !== latest?.access_token
        ) return;

        const binding: MutationSession | null =
          session && data
            ? {
                user: { id: session.user.id },
                access_token: session.access_token,
              }
            : null;

        validatedSession.current = binding;
        setRenderedSession(binding);

        setSummary(data);
        setComments(result);
        setReplyTo(target);
        setError('');

      } catch {
        if (
          active &&
          current === generation.current
        ) {
          setSummary(null);
          setComments([]);
          setReplies({});
          setReplyTo(null);
          setError('Unable to load interactions.');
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

  }, [postId, showComments, offset, revision]);

  async function mutate(
    action: (session: MutationSession) => Promise<unknown>,
    after?: () => void
  ) {
    if (
      operation.current ||
      !mounted.current ||
      !renderedSession ||
      renderedSession !== validatedSession.current ||
      isDocumentHidden()
    ) return;

    const expected = renderedSession;

    operation.current = true;
    setBusy(true);
    setError('');

    const current = generation.current;

    try {
      const {
        data: { session },
        error: authError,
      } = await supabase.auth.getSession();

      if (
        authError ||
        !session ||
        !sameSession(expected, session)
      ) {
        throw new Error('Session changed. Refresh and try again.');
      }

      if (
        !mounted.current ||
        current !== generation.current
      ) return;

      if (
        expected !== validatedSession.current ||
        isDocumentHidden()
      ) return;

      await action(expected);

      const {
        data: { session: latest },
        error: latestError,
      } = await supabase.auth.getSession();

      if (latestError) throw latestError;

      if (
        !mounted.current ||
        current !== generation.current ||
        !sameSession(expected, latest) ||
        expected !== validatedSession.current
      ) return;

      validatedSession.current = null;
      setRenderedSession(null);

      after?.();

      setReplies({});
      setRevision((old) => old + 1);

    } catch (failure) {
      if (
        mounted.current &&
        current === generation.current
      ) {
        setError(
          failure &&
          typeof failure === 'object' &&
          'message' in failure
            ? String(failure.message)
            : 'Unable to complete this action.'
        );
      }
    } finally {
      operation.current = false;

      if (mounted.current) {
        setBusy(false);
      }
    }
  }

  function chooseReaction(value: Reaction) {
    if (!summary?.can_interact) return;

    const next =
      summary.viewer_reaction === value
        ? null
        : value;

    void mutate(
      (session) => setReaction(session, postId, next),
      () => setShowReactions(false)
    );
  }

  async function loadReplies(commentId: string) {
    const current = generation.current;

    try {
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();

      if (sessionError) throw sessionError;

      const data =
        await getComments(postId, commentId);

      const {
        data: { session: latest },
        error: latestError,
      } = await supabase.auth.getSession();

      if (latestError) throw latestError;

      if (
        mounted.current &&
        current === generation.current &&
        session?.user.id === latest?.user.id &&
        session?.access_token === latest?.access_token
      ) {
        setReplies((old) => ({
          ...old,
          [commentId]: data,
        }));
      }

    } catch {
      if (
        mounted.current &&
        current === generation.current
      ) {
        setError('Unable to load replies.');
      }
    }
  }

  function submitComment() {
    if (!summary?.can_interact) return;

    const parentId = replyParentRef.current;

    if (parentId !== replyParentId) return;

    if (parentId && replyTo?.comment_id !== parentId) {
      setError('Reply target must be revalidated.');
      return;
    }

    const current = generation.current;
    const draft = body;

    void mutate(
      async (session) => {
        if (parentId) {
          let target: StudioReplyTarget | null;

          try {
            target = await revalidateStudioReplyTarget(
              session,
              postId,
              parentId
            );
          } catch (failure) {
            if (
              mounted.current &&
              current === generation.current
            ) {
              setReplyTo(null);
            }

            throw failure;
          }

          if (
            !mounted.current ||
            current !== generation.current ||
            session !== validatedSession.current ||
            parentId !== replyParentRef.current ||
            isDocumentHidden()
          ) {
            throw new Error('Reply context changed.');
          }

          if (!target) {
            setReplyTo(null);
            throw new Error('Reply target is no longer available.');
          }
        }

        return addComment(
          session,
          postId,
          draft,
          parentId
        );
      },
      () => {
        setBody('');
        clearReplyTarget();
      }
    );
  }

  function selectReplyTarget(comment: StudioComment) {
    if (
      operation.current ||
      !renderedSession ||
      renderedSession !== validatedSession.current ||
      isDocumentHidden()
    ) return;

    if (replyParentRef.current === comment.comment_id) return;

    if (
      body.trim() &&
      !window.confirm('Use your current draft for this reply?')
    ) return;

    generation.current += 1;
    validatedSession.current = null;
    setRenderedSession(null);

    replyParentRef.current = comment.comment_id;
    setReplyParentId(comment.comment_id);
    setReplyTo(null);
    setRevision((old) => old + 1);
  }

  function renderComment(
    comment: StudioComment,
    isReply = false
  ) {
    return (
      <div
        className={
          isReply
            ? styles.reply
            : styles.comment
        }
        key={comment.comment_id}
      >
        <div className={styles.commentAvatar}>
          {comment.display_name
            .trim()
            .charAt(0)
            .toUpperCase()}
        </div>

        <div className={styles.commentContent}>
          <Link
            className={styles.author}
            href={`/u/${encodeURIComponent(comment.handle)}`}
          >
            {comment.display_name}

            <VerificationBadge
              tier={comment.verification_tier}
            />
          </Link>

          <span className={styles.date}>
            {new Date(
              comment.created_at
            ).toLocaleString()}
          </span>

          <p>{comment.body}</p>

          <div className={styles.commentActions}>
            {!isReply && summary?.can_interact && (
              <button
                type="button"
                disabled={busy}
                onClick={() => selectReplyTarget(comment)}
              >
                Reply
              </button>
            )}

            {comment.can_remove && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  if (
                    window.confirm(
                      'Remove this comment?'
                    )
                  ) {
                    void mutate((session) =>
                      removeComment(session, comment.comment_id)
                    );
                  }
                }}
              >
                Remove
              </button>
            )}

            {!isReply && comment.reply_count > 0 && (
              <button
                type="button"
                onClick={() =>
                  void loadReplies(comment.comment_id)
                }
              >
                {comment.reply_count} replies
              </button>
            )}
          </div>

          {!isReply &&
            replies[comment.comment_id]?.map(
              (reply) => renderComment(reply, true)
            )}
        </div>
      </div>
    );
  }

  if (!summary) {
    return error ? (
      <p className={styles.error}>{error}</p>
    ) : null;
  }

  const total = Object.values(
    summary.counts
  ).reduce((sum, value) => sum + value, 0);

  return (
    <div className={styles.engagement}>

      <div className={styles.counts}>
        {total > 0 && (
          <span>
            {total.toLocaleString()} reactions
          </span>
        )}

        {summary.comment_count > 0 && (
          <button
            type="button"
            onClick={() =>
              setShowComments((old) => !old)
            }
          >
            {summary.comment_count} comments
          </button>
        )}
      </div>

      <div className={styles.toolbar}>

        <div className={styles.reactionWrapper}>
          <button
            type="button"
            disabled={busy || !summary.can_interact}
            aria-label="Choose reaction"
            aria-expanded={showReactions}
            className={
              summary.viewer_reaction
                ? styles.selected
                : styles.action
            }
            onClick={() =>
              setShowReactions((old) => !old)
            }
          >
            <Symbol
              name={
                summary.viewer_reaction ??
                'appreciate'
              }
            />

            {summary.viewer_reaction
              ? reactions.find((item) =>
                  item.value === summary.viewer_reaction
                )?.label
              : 'React'}
          </button>

          {showReactions && (
            <div className={styles.reactionPicker}>
              {reactions.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  disabled={busy}
                  aria-pressed={
                    summary.viewer_reaction === item.value
                  }
                  onClick={() =>
                    chooseReaction(item.value)
                  }
                >
                  <Symbol name={item.value} />

                  {item.label}

                  {summary.counts[item.value] > 0 && (
                    <small>
                      {summary.counts[item.value]}
                    </small>
                  )}
                </button>
              ))}

              {summary.viewer_reaction && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void mutate(
                      (session) => setReaction(session, postId, null),
                      () => setShowReactions(false)
                    )
                  }
                >
                  Remove reaction
                </button>
              )}
            </div>
          )}
        </div>

        <button
          type="button"
          className={styles.action}
          aria-expanded={showComments}
          onClick={() =>
            setShowComments((old) => !old)
          }
        >
          <Symbol name="comment" />
          Comment
        </button>

        <StudioShareButton postId={postId} />

        <button
          type="button"
          disabled={busy || !summary.can_bookmark}
          className={
            summary.viewer_saved
              ? styles.selected
              : styles.action
          }
          aria-label={
            summary.viewer_saved
              ? 'Remove bookmark'
              : 'Bookmark post'
          }
          aria-pressed={summary.viewer_saved}
          onClick={() =>
            void mutate((session) =>
              setBookmark(
                session,
                postId,
                !summary.viewer_saved
              )
            )
          }
        >
          <Symbol
            name="bookmark"
            filled={summary.viewer_saved}
          />
        </button>
      </div>

      {error && (
        <p
          className={styles.error}
          role="alert"
        >
          {error}
        </p>
      )}

      {showComments && (
        <section className={styles.comments}>

          {comments.map((item) =>
            renderComment(item)
          )}

          {comments.length === 0 && offset === 0 && (
            <p className={styles.empty}>
              Start the conversation.
            </p>
          )}

          {(offset > 0 || comments.length === 30) && (
            <div className={styles.pagination}>
              <button
                type="button"
                disabled={offset === 0}
                onClick={() => {
                  if (operation.current) return;

                  generation.current += 1;
                  validatedSession.current = null;
                  setRenderedSession(null);

                  setComments([]);
                  setReplies({});
                  setReplyTo(null);

                  setOffset((old) =>
                    Math.max(0, old - 30)
                  );
                }}
              >
                Previous
              </button>

              <button
                type="button"
                disabled={
                  comments.length < 30 ||
                  offset + 30 > 10000
                }
                onClick={() => {
                  if (operation.current) return;

                  generation.current += 1;
                  validatedSession.current = null;
                  setRenderedSession(null);

                  setComments([]);
                  setReplies({});
                  setReplyTo(null);

                  setOffset((old) => old + 30);
                }}
              >
                Next
              </button>
            </div>
          )}

          {summary.can_interact && (
            <form
              className={styles.commentComposer}
              onSubmit={(event) => {
                event.preventDefault();
                submitComment();
              }}
            >
              {replyParentId && (
                <div className={styles.replyTarget}>
                  {replyTo?.comment_id === replyParentId
                    ? `Replying to ${replyTo.display_name}`
                    : 'Reply target unavailable or awaiting validation.'}

                  {!replyTo && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        if (operation.current) return;

                        generation.current += 1;
                        validatedSession.current = null;
                        setRenderedSession(null);
                        setRevision((old) => old + 1);
                      }}
                    >
                      Revalidate
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      if (operation.current) return;

                      if (
                        body.trim() &&
                        !window.confirm(
                          'Keep this draft as a new standalone comment?'
                        )
                      ) return;

                      generation.current += 1;
                      validatedSession.current = null;
                      setRenderedSession(null);
                      clearReplyTarget();
                      setRevision((old) => old + 1);
                    }}
                  >
                    Post as new comment
                  </button>
                </div>
              )}

              <div className={styles.inputRow}>
                <textarea
                  aria-label="Write a comment"
                  placeholder="Join the conversation..."
                  rows={2}
                  maxLength={4000}
                  value={body}
                  disabled={busy}
                  onChange={(event) =>
                    setBody(event.target.value)
                  }
                />

                <button
                  type="submit"
                  className={styles.submit}
                  disabled={
                    busy ||
                    !renderedSession ||
                    (
                      replyParentId !== null &&
                      replyTo?.comment_id !== replyParentId
                    ) ||
                    !body.trim() ||
                    Array.from(body.trim()).length > 2000
                  }
                >
                  {replyParentId ? 'Reply' : 'Comment'}
                </button>
              </div>
            </form>
          )}
        </section>
      )}
    </div>
  );
}
