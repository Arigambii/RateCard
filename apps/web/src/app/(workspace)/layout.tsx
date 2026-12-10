'use client';

import {
  useState,
  type ReactNode,
} from 'react';

import Link from 'next/link';

import {
  usePathname,
  useRouter,
} from 'next/navigation';

import { supabase } from '../../lib/supabase';

import styles from './workspace.module.css';

type IconName =
  | 'home'
  | 'discover'
  | 'create'
  | 'network'
  | 'profile';

const destinations: {
  label: string;
  href: string;
  icon: IconName;
}[] = [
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
    label: 'Create',
    href: '/create',
    icon: 'create',
  },
  {
    label: 'Network',
    href: '/network',
    icon: 'network',
  },
  {
    label: 'Profile',
    href: '/profile',
    icon: 'profile',
  },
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

    create: (
      <>
        <path d="M12 5v14" />
        <path d="M5 12h14" />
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

    profile: (
      <>
        <circle cx="12" cy="8" r="4" />
        <path d="M4 21v-2a8 8 0 0 1 16 0v2" />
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

  const [error, setError] = useState('');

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

  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <div className={styles.headerInner}>
          <Link
            className={styles.brand}
            href="/dashboard"
            aria-label="RateCard home"
          >
            RateCard.
          </Link>

          <div className={styles.headerActions}>
            <Link
              href="/rate-card"
              className={styles.headerLink}
            >
              Commercial workspace
            </Link>

            <button
              type="button"
              onClick={() => void logout()}
              disabled={signingOut}
              className={styles.logout}
            >
              {signingOut
                ? 'Signing out...'
                : 'Sign out'}
            </button>
          </div>
        </div>
      </header>

      <div className={styles.body}>
        <aside className={styles.sidebar}>
          <nav
            className={styles.navigation}
            aria-label="Main navigation"
          >
            {destinations.map((destination) => (
              <Link
                key={destination.href}
                href={destination.href}
                aria-current={
                  isActive(destination.href)
                    ? 'page'
                    : undefined
                }
                className={[
                  styles.navItem,
                  isActive(destination.href)
                    ? styles.active
                    : '',
                  destination.icon === 'create'
                    ? styles.createItem
                    : '',
                ].join(' ')}
              >
                <span className={styles.navIcon}>
                  <NavigationIcon
                    name={destination.icon}
                  />
                </span>

                <span>{destination.label}</span>
              </Link>
            ))}
          </nav>

          <div className={styles.workspaceLinks}>
            <p>YOUR WORKSPACE</p>

            <Link href="/portfolio">
              Portfolio
            </Link>

            <Link href="/rate-card">
              My rate card
            </Link>

            <Link href="/profile">
              Edit professional profile
            </Link>
          </div>

          <p className={styles.tagline}>
            Show your work.
            <br />
            Know your worth.
          </p>
        </aside>

        <div className={styles.content}>
          {error && (
            <p
              role="alert"
              className={styles.error}
            >
              {error}
            </p>
          )}

          {children}
        </div>
      </div>
    </div>
  );
}
