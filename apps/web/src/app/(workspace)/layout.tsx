'use client';

import {
  useEffect,
  useState,
  type ReactNode,
} from 'react';

import Link from 'next/link';

import {
  usePathname,
  useRouter,
} from 'next/navigation';

import { supabase } from '../../lib/supabase';

import {
  getUnreadCount,
  NOTIFICATION_EVENT,
} from '../../lib/notifications';

import {
  getUnreadMessageCount,
  MESSAGE_EVENT,
} from '../../lib/directMessaging';

import styles from './navigation.module.css';

type IconName =
  | 'home'
  | 'discover'
  | 'notifications'
  | 'messages'
  | 'network'
  | 'saved'
  | 'profile'
  | 'create'
  | 'more'
  | 'logout'
  | 'opportunities'
  | 'settings';

type Destination = {
  label: string;
  href: string;
  icon: IconName;
};

const destinations: Destination[] = [
  {
    label: 'Home',
    href: '/dashboard',
    icon: 'home',
  },
  {
    label: 'Discover',
    href: '/discover',
    icon: 'discover',
  },
  {
    label: 'Notifications',
    href: '/notifications',
    icon: 'notifications',
  },
  {
    label: 'Messages',
    href: '/messages',
    icon: 'messages',
  },
  {
    label: 'Network',
    href: '/network',
    icon: 'network',
  },
  {
    label: 'Saved',
    href: '/saved',
    icon: 'saved',
  },
  {
    label: 'Profile',
    href: '/profile',
    icon: 'profile',
  },
  {
    label: 'Opportunities',
    href: '/opportunities',
    icon: 'opportunities',
  },
];

const settingsDestination: Destination = {
  label: 'Settings',
  href: '/settings',
  icon: 'settings',
};

const desktopDestinations = [
  ...destinations.filter(
    (item) =>
      item.icon !== 'saved' &&
      item.icon !== 'profile'
  ),
  ...destinations.filter(
    (item) =>
      item.icon === 'saved' ||
      item.icon === 'profile'
  ),
];

const mobileDestinations: Destination[] = [
  destinations[0],
  destinations[1],
  {
    label: 'Create',
    href: '/dashboard#compose',
    icon: 'create',
  },
  destinations[4],
  destinations[6],
];

function NavigationIcon({
  name,
}: {
  name: IconName;
}) {

  const paths: Record<IconName, ReactNode> = {

    home: (
      <>
        <path d="m3 10 9-7 9 7" />
        <path d="M5 9v12h14V9" />
        <path d="M9 21v-7h6v7" />
      </>
    ),

    discover: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="m16 8-2.5 5.5L8 16l2.5-5.5L16 8Z" />
      </>
    ),

    notifications: (
      <>
        <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
        <path d="M10 21h4" />
      </>
    ),

    messages: (
      <>
        <rect
          x="3" y="4"
          width="18" height="16"
          rx="3"
        />
        <path d="m3 6 9 7 9-7" />
      </>
    ),

    network: (
      <>
        <circle cx="9" cy="8" r="3" />
        <path d="M2 21v-3a7 7 0 0 1 14 0v3" />
        <path d="M16 5a3 3 0 0 1 0 6" />
        <path d="M22 21v-3a6 6 0 0 0-4-5" />
      </>
    ),

    opportunities: (
      <>
        <rect
          x="3" y="7"
          width="18" height="14"
          rx="2"
        />
        <path d="M8 7V3h8v4M3 13h18M10 13v3h4v-3" />
      </>
    ),

    saved: (
      <path d="M6 3h12v18l-6-4-6 4V3Z" />
    ),

    profile: (
      <>
        <circle cx="12" cy="8" r="4" />
        <path d="M4 21v-2a8 8 0 0 1 16 0v2" />
      </>
    ),

    create: (
      <>
        <path d="M12 5v14" />
        <path d="M5 12h14" />
      </>
    ),

    more: (
      <>
        <circle cx="5" cy="12" r="1" />
        <circle cx="12" cy="12" r="1" />
        <circle cx="19" cy="12" r="1" />
      </>
    ),

    settings: (
      <>
        <path d="M12 2h2l.7 2.8 2 .9 2.5-1.4 1.5 1.5-1.4 2.5.9 2L23 11v2l-2.8.7-.9 2 1.4 2.5-1.5 1.5-2.5-1.4-2 .9L14 22h-2l-.7-2.8-2-.9-2.5 1.4-1.5-1.5 1.4-2.5-.9-2L3 13v-2l2.8-.7.9-2-1.4-2.5 1.5-1.5 2.5 1.4 2-.9L12 2Z" />
        <circle cx="13" cy="12" r="3" />
      </>
    ),

    logout: (
      <>
        <path d="M10 4H4v16h6M10 12h11M17 8l4 4-4 4" />
      </>
    ),

  };

  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}

export default function WorkspaceLayout({
  children,
}: {
  children: ReactNode;
}) {

  const pathname = usePathname();
  const router = useRouter();

  const [signingOut, setSigningOut] =
    useState(false);

  const [error, setError] =
    useState('');

  const [notifications, setNotifications] =
    useState(0);

  const [messages, setMessages] =
    useState(0);

  useEffect(() => {

    let active = true;
    let generation = 0;
    let timer: number | undefined;

    async function refresh() {

      const current = ++generation;

      try {

        const {
          data: { session },
          error: authError,
        } = await supabase.auth.getSession();

        if (authError) throw authError;

        if (!session) {

          if (active) {
            setNotifications(0);
            setMessages(0);
          }

          return;

        }

        const results =
          await Promise.allSettled([
            getUnreadCount(),
            getUnreadMessageCount(),
          ]);

        const {
          data: { session: latest },
        } = await supabase.auth.getSession();

        if (
          !active ||
          current !== generation ||
          latest?.user.id !== session.user.id ||
          latest.access_token !==
            session.access_token
        ) return;

        setNotifications(
          results[0].status === 'fulfilled'
            ? results[0].value
            : 0
        );

        setMessages(
          results[1].status === 'fulfilled'
            ? results[1].value
            : 0
        );

      } catch {

        if (
          active &&
          current === generation
        ) {
          setNotifications(0);
          setMessages(0);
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

        setNotifications(0);
        setMessages(0);

        schedule();

      }
    );

    const interval = window.setInterval(() => {

      if (
        document.visibilityState === 'visible'
      ) {
        schedule();
      }

    }, 15000);

    window.addEventListener(
      NOTIFICATION_EVENT,
      schedule
    );

    window.addEventListener(
      MESSAGE_EVENT,
      schedule
    );

    window.addEventListener(
      'focus',
      schedule
    );

    return () => {

      active = false;
      generation += 1;

      subscription.unsubscribe();

      window.clearTimeout(timer);
      window.clearInterval(interval);

      window.removeEventListener(
        NOTIFICATION_EVENT,
        schedule
      );

      window.removeEventListener(
        MESSAGE_EVENT,
        schedule
      );

      window.removeEventListener(
        'focus',
        schedule
      );

    };

  }, []);

  function isActive(href: string) {

    if (href === '/profile') {

      return (
        pathname === '/profile' ||
        pathname.startsWith('/profile/') ||
        pathname === '/rate-card' ||
        pathname.startsWith('/rate-card/') ||
        pathname === '/portfolio' ||
        pathname.startsWith('/portfolio/')
      );

    }

    return (
      pathname === href ||
      pathname.startsWith(`${href}/`)
    );

  }

  async function logout() {

    if (signingOut) return;

    setSigningOut(true);
    setError('');

    try {

      const { error: signOutError } =
        await supabase.auth.signOut({
          scope: 'local',
        });

      if (signOutError) throw signOutError;

      router.replace('/login');
      router.refresh();

    } catch {

      setError(
        'Unable to sign out. Please try again.'
      );

    } finally {

      setSigningOut(false);

    }

  }

  function countFor(icon: IconName) {

    if (icon === 'notifications') {
      return notifications;
    }

    if (icon === 'messages') {
      return messages;
    }

    return 0;

  }

  function openCreate() {
    if (pathname === '/dashboard') {
      window.dispatchEvent(new Event('ratecard:compose'));
    } else {
      router.push('/dashboard#compose');
    }
  }

  function renderDestination(
    destination: Destination,
    mobile = false
  ) {

    if (destination.icon === 'create') {
      return (
        <button
          key="create-action"
          type="button"
          aria-label="Create post"
          onClick={openCreate}
          className={`${styles.mobileItem} ${styles.mobileCreate}`}
        >
          <span className={styles.navIcon}>
            <NavigationIcon name="create" />
          </span>
          <span className={styles.navLabel}>Create</span>
        </button>
      );
    }

    const count =
      countFor(destination.icon);

    return (

      <Link
        key={destination.href}
        href={destination.href}
        aria-current={
          isActive(destination.href)
            ? 'page'
            : undefined
        }
        aria-label={
          count > 0
            ? `${destination.label}, ${
                count > 99 ? '99+' : count
              } unread`
            : destination.label
        }
        className={[
          mobile
            ? styles.mobileItem
            : styles.navItem,

          isActive(destination.href)
            ? styles.active
            : '',

        ].join(' ')}
      >

        <span className={styles.navIcon}>
          <NavigationIcon
            name={destination.icon}
          />
        </span>

        <span className={styles.navLabel}>
          {destination.label}
        </span>

        {count > 0 && (
          <span className={styles.badge}>
            {count > 99 ? '99+' : count}
          </span>
        )}

      </Link>

    );

  }

  function renderAccountMenu(
    mobile = false
  ) {

    return (
      <details
        key={`${pathname}:${mobile}`}
        className={
          mobile
            ? styles.mobileAccount
            : styles.account
        }
      >

        <summary
          aria-label="Account menu"
        >

          <NavigationIcon
            name={mobile ? 'more' : 'profile'}
          />

          {!mobile && (
            <>
              <span>My account</span>
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
                className={styles.accountChevron}
                aria-hidden="true"
              >
                <path d="m6 15 6-6 6 6" />
              </svg>
            </>
          )}

        </summary>

        <div className={styles.accountMenu}>

          <Link href="/profile">
            My profile
          </Link>



          <Link href="/organisations">
            My organisations
          </Link>

          <Link href="/profile/edit">
            Edit profile
          </Link>

          <Link href="/opportunities">
            Opportunities
          </Link>

          <Link href="/saved">
            Saved posts
          </Link>

          <Link href="/create">
            Manage posts and drafts
          </Link>

          <Link href="/portfolio">
            My portfolio
          </Link>

          <Link href="/rate-card">
            My rate card
          </Link>

          <button
            type="button"
            disabled={signingOut}
            onClick={() => void logout()}
          >
            <NavigationIcon name="logout" />

            {signingOut
              ? 'Signing out...'
              : 'Sign out'}
          </button>

        </div>

      </details>
    );

  }

  return (
    <div className={styles.shell}>

      <header className={styles.mobileHeader}>

        <Link
          href="/dashboard"
          className={styles.brand}
        >
          RateCard.
        </Link>

        <div className={styles.headerActions}>

          {destinations
            .filter((item) =>
              item.icon === 'notifications' ||
              item.icon === 'messages'
            )
            .map((item) =>
              renderDestination(item, true)
            )}

          {renderDestination(settingsDestination, true)}

          {renderAccountMenu(true)}

        </div>

      </header>

      <div className={styles.body}>

        <aside className={styles.sidebar}>

          <Link
            href="/dashboard"
            className={styles.brand}
          >
            RateCard.
          </Link>

          <nav
            className={styles.navigation}
            aria-label="Main navigation"
          >

            {desktopDestinations.map((item) =>
              renderDestination(item)
            )}

          </nav>

          <button
            type="button"
            onClick={openCreate}
            className={styles.createButton}
          >
            <NavigationIcon name="create" />

            <span>Create</span>
          </button>

          <div className={styles.sidebarBottom}>

            <div className={styles.utilityNavigation}>
              {renderDestination(settingsDestination)}
            </div>

            {renderAccountMenu()}

          </div>

        </aside>

        <div className={styles.content}>

          {error && (
            <p
              className={styles.error}
              role="alert"
            >
              {error}
            </p>
          )}

          {children}

        </div>

      </div>

      <nav
        className={styles.mobileNavigation}
        aria-label="Mobile navigation"
      >

        {mobileDestinations.map((item) =>
          renderDestination(item, true)
        )}

      </nav>

    </div>
  );
}
