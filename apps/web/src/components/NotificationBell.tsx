'use client';

import {
  useEffect,
  useState,
} from 'react';

import Link from 'next/link';

import { supabase } from '../lib/supabase';

import {
  getUnreadCount,
  NOTIFICATION_EVENT,
} from '../lib/notifications';

import styles from './Notifications.module.css';

export default function NotificationBell() {
  const [count, setCount] = useState(0);

  useEffect(() => {
    let active = true;
    let generation = 0;
    let timer: number | undefined;

    async function refresh() {
      const current = ++generation;

      try {
        const {
          data: { session },
          error: sessionError,
        } = await supabase.auth.getSession();

        if (sessionError) throw sessionError;

        if (!session) {
          if (active && current === generation) {
            setCount(0);
          }

          return;
        }

        const result = await getUnreadCount();

        const {
          data: { session: latest },
          error: latestError,
        } = await supabase.auth.getSession();

        if (latestError) throw latestError;

        if (
          active &&
          current === generation &&
          session.user.id === latest?.user.id &&
          session.access_token === latest?.access_token
        ) {
          setCount(result);
        }

      } catch {
        if (
          active &&
          current === generation
        ) {
          setCount(0);
        }
      }
    }

    function schedule() {
      window.clearTimeout(timer);

      timer = window.setTimeout(() => {
        if (active) void refresh();
      }, 0);
    }

    schedule();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(
      (event) => {
        if (event === 'INITIAL_SESSION') return;

        generation += 1;
        setCount(0);

        schedule();
      }
    );

    const interval = window.setInterval(() => {
      if (
        document.visibilityState === 'visible'
      ) {
        schedule();
      }
    }, 20000);

    function onVisibilityChange() {
      if (
        document.visibilityState === 'visible'
      ) {
        schedule();
      }
    }

    window.addEventListener('focus', schedule);

    window.addEventListener(
      NOTIFICATION_EVENT,
      schedule
    );

    document.addEventListener(
      'visibilitychange',
      onVisibilityChange
    );

    return () => {
      active = false;
      generation += 1;

      subscription.unsubscribe();

      window.clearTimeout(timer);
      window.clearInterval(interval);

      window.removeEventListener(
        'focus',
        schedule
      );

      window.removeEventListener(
        NOTIFICATION_EVENT,
        schedule
      );

      document.removeEventListener(
        'visibilitychange',
        onVisibilityChange
      );
    };
  }, []);

  return (
    <Link
      href="/notifications"
      className={styles.bell}
      aria-label={
        count > 99
          ? 'Notifications, 99 or more unread'
          : `Notifications, ${count} unread`
      }
    >
      <svg
        width="23"
        height="23"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" />
      </svg>

      {count > 0 && (
        <span
          className={styles.unreadBadge}
          aria-hidden="true"
        >
          {count > 99 ? '99+' : count}
        </span>
      )}
    </Link>
  );
}
