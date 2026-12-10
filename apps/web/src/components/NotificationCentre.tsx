'use client';

import {
  useEffect,
  useRef,
  useState,
} from 'react';

import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { supabase } from '../lib/supabase';

import VerificationBadge from './VerificationBadge';

import {
  getNotifications,
  markRead,
  markAllRead,
  announceNotificationChange,
  safeNotificationRoute,
  NOTIFICATION_PAGE_SIZE,
  type ActivityNotification,
  type NotificationFilter,
  type NotificationKind,
} from '../lib/notifications';

import styles from './Notifications.module.css';

const filters: {
  value: NotificationFilter;
  label: string;
}[] = [
  { value: 'all', label: 'All' },
  { value: 'unread', label: 'Unread' },
  { value: 'network', label: 'Network' },
  { value: 'activity', label: 'Activity' },
  { value: 'commercial', label: 'Commercial' },
];

function EventIcon({
  kind,
}: {
  kind: NotificationKind;
}) {

  let path =
    'M21 11.5a8.5 8.5 0 0 1-8.5 8.5 9 9 0 0 1-4-.9L3 21l1.9-5.5A8.5 8.5 0 1 1 21 11.5Z';

  if (
    kind === 'follow' ||
    kind.startsWith('connection')
  ) {
    path =
      'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM19 8v6M16 11h6';
  }

  if (kind === 'post_reaction') {
    path =
      'M20.8 4.6a5.5 5.5 0 0 0-7.8 0l-1 1-1-1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z';
  }

  if (kind.startsWith('rate_card')) {
    path =
      'M3 7h18v14H3zM8 7V3h8v4M3 12h18M10 12v3h4v-3';
  }

  return (
    <svg
      viewBox="0 0 24 24"
      width="17"
      height="17"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={path} />
    </svg>
  );
}

function relativeTime(value: string) {

  const seconds = Math.max(
    0,
    Math.floor(
      (Date.now() - new Date(value).getTime())
      / 1000
    )
  );

  if (seconds < 60) return 'Just now';

  const minutes = Math.floor(seconds / 60);

  if (minutes < 60) return `${minutes}m`;

  const hours = Math.floor(minutes / 60);

  if (hours < 24) return `${hours}h`;

  const days = Math.floor(hours / 24);

  if (days < 7) return `${days}d`;

  return new Date(value).toLocaleDateString();
}

export default function NotificationCentre() {

  const router = useRouter();

  const [filter, setFilter] =
    useState<NotificationFilter>('all');

  const [items, setItems] =
    useState<ActivityNotification[]>([]);

  const [offset, setOffset] = useState(0);
  const [revision, setRevision] = useState(0);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const mounted = useRef(false);
  const generation = useRef(0);
  const operation = useRef(false);
  const viewer = useRef<string | null>(null);

  useEffect(() => {

    mounted.current = true;

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(
      (event, session) => {

        if (event === 'INITIAL_SESSION') return;

        generation.current += 1;

        viewer.current = null;

        setItems([]);
        setLoading(true);
        setError('');
        setOffset(0);

        if (session) {
          setRevision((old) => old + 1);
        } else {
          setLoading(false);
          setError('Please sign in again.');
        }

      }
    );

    return () => {
      mounted.current = false;
      generation.current += 1;
      viewer.current = null;

      subscription.unsubscribe();
    };

  }, []);

  useEffect(() => {

    let active = true;

    let timer: number | undefined;

    async function load(
      showLoading: boolean
    ) {

      const current = ++generation.current;

      if (showLoading) {
        setLoading(true);
        setItems([]);
      }

      try {

        const {
          data: { session },
          error: sessionError,
        } = await supabase.auth.getSession();

        if (sessionError || !session) {
          throw new Error('Please sign in again.');
        }

        const result =
          await getNotifications(
            filter,
            offset
          );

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

        viewer.current = session.user.id;

        setItems(result);
        setError('');

      } catch (failure) {

        if (
          active &&
          current === generation.current
        ) {

          setItems([]);

          setError(
            failure &&
            typeof failure === 'object' &&
            'message' in failure
              ? String(failure.message)
              : 'Unable to load notifications.'
          );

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

    function schedule(
      showLoading = false
    ) {

      window.clearTimeout(timer);

      timer = window.setTimeout(() => {
        if (
          active &&
          !operation.current
        ) {
          void load(showLoading);
        }
      }, 0);

    }

    schedule(true);

    function onVisibilityChange() {

      if (
        document.visibilityState === 'hidden'
      ) {

        generation.current += 1;

        window.clearTimeout(timer);

        viewer.current = null;

        setItems([]);
        setLoading(true);

      } else {

        schedule(true);

      }

    }

    const interval = window.setInterval(() => {

      if (
        document.visibilityState === 'visible' &&
        !operation.current
      ) {
        schedule();
      }

    }, 30000);

    document.addEventListener(
      'visibilitychange',
      onVisibilityChange
    );

    return () => {

      active = false;
      generation.current += 1;

      window.clearTimeout(timer);
      window.clearInterval(interval);

      document.removeEventListener(
        'visibilitychange',
        onVisibilityChange
      );

    };

  }, [filter, offset, revision]);

  async function mutate(
    item?: ActivityNotification
  ) {

    if (
      operation.current ||
      loading ||
      !viewer.current
    ) return;

    operation.current = true;

    setBusy(true);
    setError('');

    const expectedViewer = viewer.current;

    const current = ++generation.current;

    try {

      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();

      if (
        sessionError ||
        session?.user.id !== expectedViewer ||
        current !== generation.current
      ) {
        throw new Error('Your session changed.');
      }

      if (item) {

        const success = await markRead(item.id);

        if (!success) {
          throw new Error(
            'Notification unavailable.'
          );
        }

      } else {

        await markAllRead();

      }

      const {
        data: { session: latest },
        error: latestError,
      } = await supabase.auth.getSession();

      if (latestError) throw latestError;

      if (
        !mounted.current ||
        generation.current !== current ||
        latest?.user.id !== expectedViewer ||
        viewer.current !== expectedViewer
      ) return;

      announceNotificationChange();

      const now = new Date().toISOString();

      setItems((previous) => {

        const updated = previous.map(
          (notification) => ({

            ...notification,

            read_at:
              !item || item.id === notification.id
                ? notification.read_at ?? now
                : notification.read_at,

          })
        );

        return filter === 'unread'
          ? updated.filter(
              (notification) => !notification.read_at
            )
          : updated;

      });

      if (item) {

        router.push(
          safeNotificationRoute(item.route)
        );

      } else {

        setOffset(0);
        setRevision((old) => old + 1);

      }

    } catch (failure) {

      if (
        mounted.current &&
        generation.current === current
      ) {

        setError(
          failure &&
          typeof failure === 'object' &&
          'message' in failure
            ? String(failure.message)
            : 'Unable to update notification.'
        );

      }

    } finally {

      operation.current = false;

      if (mounted.current) {
        setBusy(false);

        // Reconcile if visibility or authentication
        // changed while a mutation was in progress.
        if (generation.current !== current) {
          setRevision((old) => old + 1);
        }
      }

    }

  }

  return (
    <main className={styles.page}>

      <header className={styles.heading}>

        <h1>Notifications</h1>

        <button
          type="button"
          disabled={busy || loading}
          className={styles.textButton}
          onClick={() => void mutate()}
        >
          Mark all as read
        </button>

      </header>

      <nav
        className={styles.tabs}
        aria-label="Notification filters"
      >

        {filters.map((item) => (

          <button
            type="button"
            key={item.value}
            disabled={busy}
            aria-pressed={
              filter === item.value
            }
            className={
              filter === item.value
                ? styles.activeTab
                : styles.tab
            }
            onClick={() => {

              if (filter === item.value) return;

              generation.current += 1;

              setItems([]);
              setLoading(true);
              setOffset(0);
              setFilter(item.value);

            }}
          >
            {item.label}
          </button>

        ))}

      </nav>

      {error && (

        <div className={styles.empty}>

          <p role="alert">{error}</p>

          <button
            type="button"
            className={styles.textButton}
            disabled={busy}
            onClick={() =>
              setRevision((old) => old + 1)
            }
          >
            Retry
          </button>

        </div>

      )}

      {loading && (

        <p
          className={styles.empty}
          role="status"
        >
          Loading activity...
        </p>

      )}

      {!loading &&
        !error &&
        items.length === 0 && (

          <div className={styles.empty}>

            <h2>
              {offset > 0
                ? 'No more notifications.'
                : filter === 'unread'
                  ? 'You are all caught up.'
                  : 'Nothing new here yet.'}
            </h2>

            <p>
              Your professional and creative
              activity will appear here.
            </p>

            <Link
              href="/discover"
              className={styles.discoverLink}
            >
              Discover professionals
            </Link>

          </div>

        )}

      {items.map((item) => (

        <button
          type="button"
          key={item.id}
          disabled={busy}
          className={
            item.read_at
              ? styles.notification
              : styles.unreadNotification
          }
          onClick={() => void mutate(item)}
        >

          <div className={styles.identity}>

            <div className={styles.avatar}>

              {item.actor.avatarUrl ? (

                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={item.actor.avatarUrl}
                  alt=""
                />

              ) : (

                item.actor.display_name
                  .trim()
                  .charAt(0)
                  .toUpperCase()

              )}

            </div>

            <div className={styles.eventIcon}>
              <EventIcon kind={item.kind} />
            </div>

          </div>

          <div className={styles.content}>

            <div className={styles.message}>

              <strong>
                {item.actor.display_name}
              </strong>

              <VerificationBadge
                tier={item.actor.verification_tier}
              />

              {' '}

              {item.message}

            </div>

            <time
              className={styles.timestamp}
              dateTime={item.created_at}
            >
              {relativeTime(item.created_at)}
            </time>

          </div>

          {!item.read_at && (
            <span
              className={styles.unreadDot}
              aria-label="Unread"
            />
          )}

        </button>

      ))}

      {!loading &&
        (
          offset > 0 ||
          items.length === NOTIFICATION_PAGE_SIZE
        ) && (

          <div className={styles.pagination}>

            <button
              type="button"
              disabled={offset === 0 || busy}
              onClick={() =>
                setOffset(
                  Math.max(
                    0,
                    offset - NOTIFICATION_PAGE_SIZE
                  )
                )
              }
            >
              Previous
            </button>

            <button
              type="button"
              disabled={
                busy ||
                items.length <
                  NOTIFICATION_PAGE_SIZE ||
                offset + NOTIFICATION_PAGE_SIZE > 10000
              }
              onClick={() =>
                setOffset(
                  offset + NOTIFICATION_PAGE_SIZE
                )
              }
            >
              Next
            </button>

          </div>

        )}

    </main>
  );
}
