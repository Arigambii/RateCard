'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';

import Link from 'next/link';

import { supabase } from '../lib/supabase';

import {
  getRelationship,
  manageConnection,
  requestConnection,
  setBlock,
  setFollow,
  socialError,
  type ConnectionAction,
  type Relationship,
} from '../lib/socialGraph';

import styles from './SocialGraph.module.css';

type State = {
  relationship: Relationship | null;
  authenticated: boolean;
  loading: boolean;
  error: string;
};

const initialState: State = {
  relationship: null,
  authenticated: false,
  loading: true,
  error: '',
};

type RelationshipProps = {
  identityId: string;
  campaignCount?: number | null;
  onCampaignsClick?: () => void;
};

export default function SocialRelationship(
  props: RelationshipProps
) {
  return (
    <RelationshipControls
      key={props.identityId}
      {...props}
    />
  );
}

function RelationshipControls({
  identityId,
  campaignCount,
  onCampaignsClick,
}: RelationshipProps) {
  const [state, setState] =
    useState<State>(initialState);

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');

  const operation = useRef(false);
  const mounted = useRef(false);
  const generation = useRef(0);
  const authGeneration = useRef(0);

  const refresh = useCallback(async () => {
    const current = ++generation.current;

    try {
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();

      if (sessionError) throw sessionError;

      const relationship = session
        ? await getRelationship(identityId)
        : null;

      const {
        data: { session: currentSession },
        error: currentSessionError,
      } = await supabase.auth.getSession();

      if (currentSessionError) throw currentSessionError;

      if (
        !mounted.current ||
        current !== generation.current
      ) return;

      if (
        session?.user.id !== currentSession?.user.id ||
        session?.access_token !== currentSession?.access_token
      ) {
        setState(initialState);
        return;
      }

      setState({
        relationship,
        authenticated: Boolean(session),
        loading: false,
        error: '',
      });

    } catch (failure) {
      if (
        !mounted.current ||
        current !== generation.current
      ) return;

      setState({
        relationship: null,
        authenticated: false,
        loading: false,
        error: socialError(failure),
      });
    }
  }, [identityId]);

  useEffect(() => {
    mounted.current = true;

    let authTimer: number | undefined;

    const initialTimer = window.setTimeout(() => {
      void refresh();
    }, 0);

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'INITIAL_SESSION') return;

      generation.current += 1;
      authGeneration.current += 1;

      setState(initialState);
      setFeedback('');

      window.clearTimeout(authTimer);

      authTimer = window.setTimeout(() => {
        void refresh();
      }, 0);
    });

    function onFocus() {
      if (!operation.current) void refresh();
    }

    const interval = window.setInterval(() => {
      if (
        document.visibilityState === 'visible' &&
        !operation.current
      ) {
        void refresh();
      }
    }, 30000);

    window.addEventListener('focus', onFocus);

    return () => {
      mounted.current = false;
      generation.current += 1;
      authGeneration.current += 1;

      subscription.unsubscribe();

      window.clearTimeout(initialTimer);
      window.clearTimeout(authTimer);
      window.clearInterval(interval);

      window.removeEventListener('focus', onFocus);
    };
  }, [refresh]);

  async function mutate(
    action: () => Promise<unknown>,
    message: string,
    redirect = false
  ) {
    if (operation.current || !state.relationship) return;

    operation.current = true;
    const auth = authGeneration.current;

    generation.current += 1;

    setBusy(true);
    setFeedback('');

    setState((old) => ({
      ...old,
      error: '',
    }));

    try {
      await action();

      if (
        !mounted.current ||
        auth !== authGeneration.current
      ) return;

      if (redirect) {
        window.location.assign('/network?view=blocked');
        return;
      }

      setFeedback(message);

      await refresh();

    } catch (failure) {
      if (
        mounted.current &&
        auth === authGeneration.current
      ) {
        setState((old) => ({
          ...old,
          error: socialError(failure),
        }));
      }
    } finally {
      operation.current = false;

      if (mounted.current) setBusy(false);
    }
  }

  function connectionAction(action: ConnectionAction) {
    const relationship = state.relationship;

    if (
      !relationship?.connection_id ||
      relationship.connection_version === null
    ) return;

    void mutate(
      () => manageConnection(
        relationship.connection_id!,
        relationship.connection_version!,
        action
      ),
      'Relationship updated.'
    );
  }

  if (state.loading) return null;

  if (!state.relationship) {
    if (state.error) {
      return (
        <section className={styles.panel}>
          <p className={styles.meta}>
            Social relationships are currently unavailable.
          </p>

          <button
            className={styles.secondary}
            onClick={() => void refresh()}
          >
            Refresh
          </button>
        </section>
      );
    }

    if (!state.authenticated) {
      return (
        <section className={styles.panel}>
          <Link
            href="/login"
            className={styles.link}
          >
            Sign in to follow or connect
          </Link>
        </section>
      );
    }

    return null;
  }

  const relationship = state.relationship;

  return (
    <section
      className={styles.relationshipHeader} style={{ padding: 0, margin: "8px 0 0", border: 0 }}
      aria-label="Professional relationships"
    >
      <div className={styles.stats} style={{ display: "flex", justifyContent: "flex-start", flexWrap: "wrap", gap: "6px 16px", margin: 0 }}>
        <div>
          {relationship.is_self ? (
            <Link
              href="/network?view=followers"
              style={{
                display: 'flex',
                flexDirection: 'column',
                color: 'inherit',
                textDecoration: 'none',
              }}
            >
              <strong>{relationship.followers_count.toLocaleString()}</strong>
              <span>Followers</span>
            </Link>
          ) : (
            <>
              <strong>{relationship.followers_count.toLocaleString()}</strong>
              <span>Followers</span>
            </>
          )}
        </div>

        <div>
          {relationship.is_self ? (
            <Link
              href="/network?view=following"
              style={{
                display: 'flex',
                flexDirection: 'column',
                color: 'inherit',
                textDecoration: 'none',
              }}
            >
              <strong>{relationship.following_count.toLocaleString()}</strong>
              <span>Following</span>
            </Link>
          ) : (
            <>
              <strong>{relationship.following_count.toLocaleString()}</strong>
              <span>Following</span>
            </>
          )}
        </div>

        <div>
          {relationship.is_self ? (
            <Link
              href="/network?view=connections"
              style={{
                display: 'flex',
                flexDirection: 'column',
                color: 'inherit',
                textDecoration: 'none',
              }}
            >
              <strong>{relationship.connections_count.toLocaleString()}</strong>
              <span>Connections</span>
            </Link>
          ) : (
            <>
              <strong>{relationship.connections_count.toLocaleString()}</strong>
              <span>Connections</span>
            </>
          )}
        </div>
        {relationship.is_self && onCampaignsClick && (
          <div>
            <button
              type="button"
              onClick={onCampaignsClick}
              style={{
                display: 'flex',
                flexDirection: 'row',
                alignItems: 'baseline',
                gap: 4,
                whiteSpace: 'nowrap',
                padding: 0,
                border: 0,
                background: 'transparent',
                color: 'inherit',
                font: 'inherit',
                cursor: 'pointer',
              }}
            >
              <strong>
                {campaignCount == null
                  ? '—'
                  : campaignCount.toLocaleString()}
              </strong>
              <span>Campaigns</span>
            </button>
          </div>
        )}
      </div>

      {state.error && (
        <p role="alert" className={styles.error}>
          {state.error}
        </p>
      )}

      {feedback && (
        <p role="status" className={styles.notice}>
          {feedback}
        </p>
      )}

      {!relationship.is_self && (
        <div className={styles.actions}>
          <button
            type="button"
            disabled={busy}
            className={
              relationship.viewer_follows
                ? styles.secondary
                : styles.primary
            }
            onClick={() =>
              void mutate(
                () => setFollow(
                  identityId,
                  !relationship.viewer_follows
                ),
                relationship.viewer_follows
                  ? 'Unfollowed.'
                  : 'You are now following this professional.'
              )
            }
          >
            {relationship.viewer_follows
              ? 'Unfollow'
              : '+ Follow'}
          </button>

          {relationship.connection_status === 'none' && (
            <button
              type="button"
              disabled={busy}
              className={styles.secondary}
              onClick={() =>
                void mutate(
                  () => requestConnection(identityId),
                  'Connection request sent.'
                )
              }
            >
              Connect
            </button>
          )}

          {relationship.connection_status ===
            'outgoing_pending' && (
              <button
                type="button"
                disabled={busy}
                className={styles.secondary}
                onClick={() => connectionAction('cancel')}
              >
                Cancel connection request
              </button>
            )}

          {relationship.connection_status ===
            'incoming_pending' && (
              <>
                <button
                  type="button"
                  disabled={busy}
                  className={styles.primary}
                  onClick={() => connectionAction('accept')}
                >
                  Accept connection
                </button>

                <button
                  type="button"
                  disabled={busy}
                  className={styles.secondary}
                  onClick={() => connectionAction('decline')}
                >
                  Decline
                </button>
              </>
            )}

          {relationship.connection_status ===
            'connected' && (
              <button
                type="button"
                disabled={busy}
                className={styles.secondary}
                onClick={() => {
                  if (window.confirm(
                    'Remove this professional connection?'
                  )) {
                    connectionAction('disconnect');
                  }
                }}
              >
                Disconnect
              </button>
            )}

          <button
            type="button"
            disabled={busy}
            className={styles.danger}
            onClick={() => {
              if (!window.confirm(
                'Block this account? Existing follows, connections and commercial access grants between you will be removed.'
              )) return;

              void mutate(
                () => setBlock(identityId, true),
                'Account blocked.',
                true
              );
            }}
          >
            Block
          </button>
        </div>
      )}

      {busy && (
        <p role="status" className={styles.meta}>
          Updating relationship...
        </p>
      )}


    </section>
  );
}
