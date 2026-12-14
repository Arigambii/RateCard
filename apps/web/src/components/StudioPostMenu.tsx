'use client';

import { useEffect, useState } from 'react';

import ReportLink from './ReportLink';
import { supabase } from '../lib/supabase';
import {
  assertMutationSession,
  sessionMutation,
  type MutationSession,
} from '../lib/sessionMutation';
import {
  studioError,
  type OwnerPost,
  type TimelinePost,
} from '../lib/studio';

import styles from './Studio.module.css';

type Props = {
  post: TimelinePost;
  onRemoved: () => void;
  onEdit: (record: OwnerPost, session: MutationSession) => void;
};

type OwnerContext = {
  session: MutationSession;
  record: OwnerPost;
};

export default function StudioPostMenu({
  post,
  onRemoved,
  onEdit,
}: Props) {
  const [open, setOpen] = useState(false);
  const [owner, setOwner] = useState<OwnerContext | null>(null);
  const [checking, setChecking] = useState(false);
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirm, setConfirm] =
    useState<'archive' | 'delete' | null>(null);

  useEffect(() => {
    let active = true;

    const { data: { subscription } } =
      supabase.auth.onAuthStateChange((event) => {
        if (event === 'INITIAL_SESSION') return;

        setOwner(null);
        setChecked(false);
        setConfirm(null);
        setOpen(false);
      });

    async function checkOwnership() {
      if (!open) return;

      setChecking(true);
      setChecked(false);
      setOwner(null);
      setError('');

      try {
        const { data, error: authError } =
          await supabase.auth.getSession();

        if (authError) throw authError;

        if (!data.session) {
          if (active) setChecked(true);
          return;
        }

        const session: MutationSession = {
          user: { id: data.session.user.id },
          access_token: data.session.access_token,
        };

        const record = await sessionMutation<OwnerPost | null>(
          session,
          'get_owned_studio_post',
          { p_post_id: post.post_id },
        );

        if (
          record !== null &&
          (
            record.id !== post.post_id ||
            record.identity_id !== post.identity_id ||
            !Number.isInteger(record.version) ||
            record.version < 1
          )
        ) {
          throw new Error('Invalid owner post response.');
        }

        await assertMutationSession(session);

        if (!active) return;

        if (record) {
          setOwner({ session, record });
        }

        setChecked(true);
      } catch (failure) {
        if (active) setError(studioError(failure));
      } finally {
        if (active) setChecking(false);
      }
    }

    void checkOwnership();

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [open, post.post_id, post.identity_id]);

  async function removePost() {
    if (!owner || !confirm || busy) return;

    setBusy(true);
    setError('');

    try {
      await assertMutationSession(owner.session);

      if (confirm === 'delete') {
        const result = await sessionMutation<string>(
          owner.session,
          'delete_studio_post',
          {
            p_post_id: owner.record.id,
            p_expected_version: owner.record.version,
          },
        );

        if (result !== post.post_id) {
          throw new Error('Unexpected deletion response.');
        }
      } else {
        const result = await sessionMutation<OwnerPost>(
          owner.session,
          'set_studio_post_status',
          {
            p_post_id: owner.record.id,
            p_expected_version: owner.record.version,
            p_status: 'archived',
          },
        );

        if (
          result.id !== post.post_id ||
          result.status !== 'archived'
        ) {
          throw new Error('Unexpected archive response.');
        }
      }

      await assertMutationSession(owner.session);
      onRemoved();
    } catch (failure) {
      setError(studioError(failure));
      setConfirm(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.postMenu}>
      <button
        type="button"
        className={styles.postMenuToggle}
        aria-label="Post options"
        aria-expanded={open}
        disabled={busy}
        onClick={() => {
          setConfirm(null);
          setOpen(!open);
        }}
      >
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="currentColor"
          aria-hidden="true"
        >
          <circle cx="5" cy="12" r="1.7" />
          <circle cx="12" cy="12" r="1.7" />
          <circle cx="19" cy="12" r="1.7" />
        </svg>
      </button>

      {open && (
        <div className={styles.postMenuPanel}>
          {checking && <span>Loading options...</span>}

          {error && <span role="alert">{error}</span>}

          {checked && !checking && !confirm && (
            owner ? (
              <>
                {!owner.record.restricted_at &&
                  owner.record.status !== 'archived' && (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await assertMutationSession(owner.session);
                          onEdit(owner.record, owner.session);
                          setOpen(false);
                        } catch (failure) {
                          setError(studioError(failure));
                        }
                      }}
                    >
                      Edit post
                    </button>
                  )}
                <button
                  type="button"
                  onClick={() => setConfirm('archive')}
                >
                  Archive post
                </button>

                <button
                  type="button"
                  className={styles.postMenuDanger}
                  onClick={() => setConfirm('delete')}
                >
                  Delete post
                </button>
              </>
            ) : (
              <ReportLink
                type="studio_post"
                id={post.post_id}
              />
            )
          )}

          {confirm && (
            <>
              <strong>
                {confirm === 'delete'
                  ? 'Delete this post?'
                  : 'Archive this post?'}
              </strong>

              <span>
                {confirm === 'delete'
                  ? 'You cannot restore this post.'
                  : 'You can restore it later.'}
              </span>

              <button
                type="button"
                disabled={busy}
                className={
                  confirm === 'delete'
                    ? styles.postMenuDanger
                    : undefined
                }
                onClick={() => void removePost()}
              >
                {busy
                  ? 'Please wait...'
                  : confirm === 'delete'
                    ? 'Delete post'
                    : 'Archive post'}
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirm(null)}
              >
                Cancel
              </button>
            </>
          )}

          <button
            type="button"
            disabled={busy}
            onClick={() => setOpen(false)}
          >
            Close
          </button>
        </div>
      )}
    </div>
  );
}
