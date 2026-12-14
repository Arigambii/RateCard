'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';

import Link from 'next/link';

import { supabase } from '../../../lib/supabase';

import {
  getNetwork,
  getBlockedIdentities,
  manageConnection,
  setFollow,
  setBlock,
  socialError,
  NETWORK_PAGE_SIZE,
  type NetworkView,
  type NetworkPerson,
  type BlockedPerson,
  type ConnectionAction,
} from '../../../lib/socialGraph';

import {
  getCurrentIdentity,
} from '../../../lib/rateCards';

import {
  getRelationship,
  type Relationship,
} from '../../../lib/socialGraph';

import styles from '../../../components/SocialGraph.module.css';

type View = NetworkView | 'blocked';

const tabs: {
  key: View;
  label: string;
}[] = [
  { key: 'connections', label: 'Connections' },
  { key: 'followers', label: 'Followers' },
  { key: 'following', label: 'Following' },
  { key: 'incoming', label: 'Incoming requests' },
  { key: 'outgoing', label: 'Sent requests' },
  { key: 'blocked', label: 'Blocked accounts' },
];

function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('');
}

type Snapshot = {
  people: NetworkPerson[];
  blocked: BlockedPerson[];
  stats: Relationship | null;
};

const emptySnapshot: Snapshot = {
  people: [],
  blocked: [],
  stats: null,
};

export default function NetworkPage() {
  const [view, setView] =
    useState<View>('connections');

  const [offset, setOffset] = useState(0);

  const [snapshot, setSnapshot] =
    useState<Snapshot>(emptySnapshot);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const generation = useRef(0);
  const authGeneration = useRef(0);
  const operation = useRef(false);
  const mounted = useRef(false);

  const refresh = useCallback(async (
    targetView: View,
    targetOffset: number
  ) => {
    const current = ++generation.current;

    setLoading(true);
    setError('');
    setSnapshot(emptySnapshot);

    try {
      const identityId = await getCurrentIdentity();

      if (!identityId) {
        throw new Error(
          'Create your professional profile before using Network.'
        );
      }

      const [records, stats] = await Promise.all([
        targetView === 'blocked'
          ? getBlockedIdentities(targetOffset)
          : getNetwork(targetView, targetOffset),

        getRelationship(identityId),
      ]);

      if (
        !mounted.current ||
        generation.current !== current
      ) return;

      setSnapshot({
        people: targetView === 'blocked'
          ? []
          : records as NetworkPerson[],

        blocked: targetView === 'blocked'
          ? records as BlockedPerson[]
          : [],

        stats,
      });

    } catch (failure) {
      if (
        mounted.current &&
        current === generation.current
      ) {
        setSnapshot(emptySnapshot);
        setError(socialError(failure));
      }
    } finally {
      if (
        mounted.current &&
        current === generation.current
      ) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    mounted.current = true;

    const timer = window.setTimeout(() => {
      const requestedView =
        new URLSearchParams(window.location.search)
          .get('view');

      if (
        requestedView === 'followers' ||
        requestedView === 'following' ||
        requestedView === 'connections' ||
        requestedView === 'incoming' ||
        requestedView === 'outgoing' ||
        requestedView === 'blocked'
      ) {
        setView(requestedView);
      }
    }, 0);

    return () => {
      mounted.current = false;
      generation.current += 1;
      authGeneration.current += 1;

      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    let authTimer: number | undefined;

    const initialTimer = window.setTimeout(() => {
      void refresh(view, offset);
    }, 0);

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'INITIAL_SESSION') return;

      generation.current += 1;
      authGeneration.current += 1;

      setSnapshot(emptySnapshot);
      setLoading(true);
      setMessage('');

      window.clearTimeout(authTimer);

      authTimer = window.setTimeout(() => {
        void refresh(view, offset);
      }, 0);
    });

    function onFocus() {
      if (!operation.current) {
        void refresh(view, offset);
      }
    }

    window.addEventListener('focus', onFocus);

    return () => {
      generation.current += 1;

      subscription.unsubscribe();

      window.clearTimeout(initialTimer);
      window.clearTimeout(authTimer);

      window.removeEventListener('focus', onFocus);
    };
  }, [view, offset, refresh]);

  async function mutate(
    action: () => Promise<unknown>,
    success: string
  ) {
    if (operation.current || loading) return;

    operation.current = true;
    const auth = authGeneration.current;

    generation.current += 1;

    setBusy(true);
    setError('');
    setMessage('');

    try {
      await action();

      if (
        !mounted.current ||
        auth !== authGeneration.current
      ) return;

      setMessage(success);

      await refresh(view, offset);

    } catch (failure) {
      if (
        mounted.current &&
        auth === authGeneration.current
      ) {
        setError(socialError(failure));
      }
    } finally {
      operation.current = false;

      if (mounted.current) setBusy(false);
    }
  }

  function changeView(nextView: View) {
    generation.current += 1;

    setSnapshot(emptySnapshot);
    setLoading(true);
    setError('');
    setMessage('');
    setOffset(0);
    setView(nextView);
  }

  function changePage(nextOffset: number) {
    generation.current += 1;

    setSnapshot(emptySnapshot);
    setLoading(true);
    setOffset(nextOffset);
  }

  function changeConnection(
    person: NetworkPerson,
    action: ConnectionAction
  ) {
    if (
      !person.connection_id ||
      person.version === null
    ) return;

    void mutate(
      () => manageConnection(
        person.connection_id!,
        person.version!,
        action
      ),
      'Professional relationship updated.'
    );
  }

  const recordCount = view === 'blocked'
    ? snapshot.blocked.length
    : snapshot.people.length;

  return (
    <div className={styles.page}>
      <h1 className={styles.title}>
        Your network.
      </h1>

      <p className={styles.meta}>
        Build meaningful relationships with professionals
        across different creative disciplines.
      </p>

      {snapshot.stats && (
        <section className={styles.panel}>
          <div className={styles.stats}>
            <div>
              <strong>
                {snapshot.stats.followers_count}
              </strong>
              <span>Followers</span>
            </div>

            <div>
              <strong>
                {snapshot.stats.following_count}
              </strong>
              <span>Following</span>
            </div>

            <div>
              <strong>
                {snapshot.stats.connections_count}
              </strong>
              <span>Connections</span>
            </div>
          </div>
        </section>
      )}

      <div className={styles.actions}>
        <Link
          href="/discover"
          className={styles.primary}
        >
          Discover professionals
        </Link>

        <button
          type="button"
          className={styles.secondary}
          disabled={busy || loading}
          onClick={() => void refresh(view, offset)}
        >
          Refresh network
        </button>
      </div>

      <nav
        className={styles.tabs}
        aria-label="Network views"
      >
        {tabs.map((tab) => (
          <button
            key={tab.key}
            type="button"
            aria-pressed={view === tab.key}
            disabled={busy}
            className={
              view === tab.key
                ? styles.primary
                : styles.secondary
            }
            onClick={() => {
              if (view !== tab.key) {
                changeView(tab.key);
              }
            }}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}

      {message && (
        <p role="status" className={styles.notice}>
          {message}
        </p>
      )}

      {loading && (
        <p role="status" className={styles.meta}>
          Loading your network...
        </p>
      )}

      {!loading && !error && recordCount === 0 && (
        <div className={styles.notice}>
          No records in this network view.
        </div>
      )}

      {!loading && snapshot.people.map((person) => (
        <article
          key={person.identity_id}
          className={styles.person}
        >
          <div className={styles.avatar}>
            {initials(person.display_name)}
          </div>

          <div className={styles.personInfo}>
            <Link
              href={`/u/${encodeURIComponent(person.handle)}?from=network`}
              className={styles.link}
            >
              {person.display_name}
            </Link>

            <p className={styles.meta}>
              @{person.handle}
            </p>

            {person.headline && (
              <p className={styles.meta}>
                {person.headline}
              </p>
            )}
          </div>

          <div className={styles.actions}>
            {view === 'incoming' && (
              <>
                <button
                  disabled={busy}
                  className={styles.primary}
                  onClick={() =>
                    changeConnection(person, 'accept')
                  }
                >
                  Accept
                </button>

                <button
                  disabled={busy}
                  className={styles.secondary}
                  onClick={() =>
                    changeConnection(person, 'decline')
                  }
                >
                  Decline
                </button>
              </>
            )}

            {view === 'outgoing' && (
              <button
                disabled={busy}
                className={styles.secondary}
                onClick={() =>
                  changeConnection(person, 'cancel')
                }
              >
                Cancel request
              </button>
            )}

            {view === 'connections' && (
              <button
                disabled={busy}
                className={styles.secondary}
                onClick={() => {
                  if (window.confirm(
                    `Disconnect from ${person.display_name}?`
                  )) {
                    changeConnection(person, 'disconnect');
                  }
                }}
              >
                Disconnect
              </button>
            )}

            {view === 'following' && (
              <button
                disabled={busy}
                className={styles.secondary}
                onClick={() =>
                  void mutate(
                    () => setFollow(
                      person.identity_id,
                      false
                    ),
                    'Professional unfollowed.'
                  )
                }
              >
                Unfollow
              </button>
            )}

            <Link
              className={styles.secondary}
              href={`/u/${encodeURIComponent(person.handle)}?from=network`}
            >
              View profile
            </Link>
          </div>
        </article>
      ))}

      {!loading && view === 'blocked' && (
        <>
          <p className={styles.meta}>
            Unblocking does not restore previous follows,
            connections or commercial access grants.
          </p>

          {snapshot.blocked.map((person) => (
            <article
              key={person.identity_id}
              className={styles.person}
            >
              <div className={styles.avatar}>
                {initials(person.display_name)}
              </div>

              <div className={styles.personInfo}>
                <strong>{person.display_name}</strong>

                <p className={styles.meta}>
                  Blocked{' '}
                  {new Date(
                    person.blocked_at
                  ).toLocaleDateString()}
                </p>
              </div>

              <button
                className={styles.secondary}
                disabled={busy}
                onClick={() => {
                  if (!window.confirm(
                    `Unblock ${person.display_name}?`
                  )) return;

                  void mutate(
                    () => setBlock(
                      person.identity_id,
                      false
                    ),
                    'Account unblocked.'
                  );
                }}
              >
                Unblock
              </button>
            </article>
          ))}
        </>
      )}

      {!loading && (
        <div className={styles.pagination}>
          <button
            className={styles.secondary}
            disabled={busy || offset === 0}
            onClick={() =>
              changePage(
                Math.max(0, offset - NETWORK_PAGE_SIZE)
              )
            }
          >
            Previous
          </button>

          <span className={styles.meta}>
            Page {Math.floor(
              offset / NETWORK_PAGE_SIZE
            ) + 1}
          </span>

          <button
            className={styles.secondary}
            disabled={
              busy ||
              recordCount < NETWORK_PAGE_SIZE ||
              offset + NETWORK_PAGE_SIZE > 10000
            }
            onClick={() =>
              changePage(offset + NETWORK_PAGE_SIZE)
            }
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
}
