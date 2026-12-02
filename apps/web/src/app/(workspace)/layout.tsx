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

type NavigationItem = {
  label: string;
  href: string;
  available: boolean;
};

const navigationItems: NavigationItem[] = [
  {
    label: 'Home',
    href: '/dashboard',
    available: true,
  },
  {
    label: 'My profile',
    href: '/profile',
    available: true,
  },
  {
    label: 'Portfolio',
    href: '/portfolio',
    available: true,
  },
  {
    label: 'Discover',
    href: '/discover',
    available: false,
  },
  {
    label: 'Network',
    href: '/network',
    available: false,
  },
  {
    label: 'Messages',
    href: '/messages',
    available: false,
  },
];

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

  // ==================================================
  // ACTIVE NAVIGATION
  // ==================================================

  function isActive(href: string): boolean {
    return (
      pathname === href ||
      pathname.startsWith(`${href}/`)
    );
  }

  // ==================================================
  // CENTRALISED SIGN OUT
  // ==================================================

  async function handleLogout() {
    if (signingOut) return;

    setSigningOut(true);
    setError('');

    try {
      const { error: signOutError } =
        await supabase.auth.signOut({
          scope: 'local',
        });

      if (signOutError) {
        throw signOutError;
      }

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

  // ==================================================
  // PERSISTENT APPLICATION SHELL
  // ==================================================

  return (
    <div style={styles.workspace}>

      <header style={styles.header}>

        <div style={styles.headerContent}>

          {/* Brand and account controls */}

          <div style={styles.brandRow}>

            <Link
              href="/dashboard"
              style={styles.brand}
              aria-label="RateCard home"
            >
              RateCard.
            </Link>

            <button
              type="button"
              onClick={handleLogout}
              disabled={signingOut}
              style={{
                ...styles.signOutButton,

                opacity: signingOut
                  ? 0.6
                  : 1,
              }}
            >
              {signingOut
                ? 'Signing out...'
                : 'Sign out'}
            </button>

          </div>

          {/* Persistent navigation */}

          <nav
            aria-label="Main navigation"
            style={styles.navigation}
          >

            {navigationItems.map((item) => {

              const active =
                isActive(item.href);

              if (!item.available) {
                return (
                  <span
                    key={item.href}
                    aria-disabled="true"
                    title="Coming soon"
                    style={styles.disabledLink}
                  >
                    {item.label}
                  </span>
                );
              }

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={
                    active
                      ? 'page'
                      : undefined
                  }
                  style={{
                    ...styles.navLink,

                    color: active
                      ? '#183e2e'
                      : '#526258',

                    fontWeight: active
                      ? 700
                      : 500,

                    borderBottomColor: active
                      ? '#183e2e'
                      : 'transparent',
                  }}
                >
                  {item.label}
                </Link>
              );
            })}

          </nav>

        </div>

      </header>

      {/* Application-level error messages */}

      {error && (
        <div
          role="alert"
          style={styles.errorContainer}
        >
          <p style={styles.errorMessage}>
            {error}
          </p>

          <button
            type="button"
            onClick={() => setError('')}
            style={styles.dismissButton}
          >
            Dismiss
          </button>

        </div>
      )}

      {/* Only this area changes during navigation */}

      <div style={styles.pageContent}>
        {children}
      </div>

    </div>
  );
}

// ==================================================
// APPLICATION SHELL STYLES
// ==================================================

const styles = {
  workspace: {
    minHeight: '100vh',
    backgroundColor: '#f6f5ef',
    color: '#18241e',
  },

  header: {
    position: 'sticky' as const,
    top: 0,
    zIndex: 100,
    backgroundColor: '#ffffff',
    borderBottom: '1px solid #d3d8d0',
    boxShadow: '0 2px 8px rgba(24, 36, 30, 0.04)',
  },

  headerContent: {
    width: '100%',
    maxWidth: '1200px',
    margin: '0 auto',
    padding: '0 24px',
    boxSizing: 'border-box' as const,
  },

  brandRow: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '16px',
    minHeight: '76px',
  },

  brand: {
    fontSize: '28px',
    fontWeight: 700,
    letterSpacing: '-1px',
    color: '#183e2e',
    textDecoration: 'none',
    flexShrink: 0,
  },

  signOutButton: {
    backgroundColor: '#ffffff',
    color: '#183e2e',
    border: '1px solid #183e2e',
    borderRadius: '8px',
    padding: '10px 16px',
    fontSize: '13px',
    fontWeight: 600,
    cursor: 'pointer',
    fontFamily: 'inherit',
    whiteSpace: 'nowrap' as const,
  },

  navigation: {
    display: 'flex',
    alignItems: 'stretch',
    gap: '28px',
    overflowX: 'auto' as const,
    whiteSpace: 'nowrap' as const,
    scrollbarWidth: 'thin' as const,
  },

  navLink: {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '16px 4px',
    minHeight: '48px',
    boxSizing: 'border-box' as const,
    fontSize: '14px',
    textDecoration: 'none',
    borderBottomWidth: '3px',
    borderBottomStyle: 'solid' as const,
    flexShrink: 0,
    transition:
      'color 150ms ease, border-color 150ms ease',
  },

  disabledLink: {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '16px 4px',
    minHeight: '48px',
    boxSizing: 'border-box' as const,
    borderBottom: '3px solid transparent',
    fontSize: '14px',
    fontWeight: 500,
    color: '#a0a8a2',
    cursor: 'default',
    flexShrink: 0,
  },

  pageContent: {
    width: '100%',
    minWidth: 0,
    minHeight: 'calc(100vh - 130px)',
  },

  errorContainer: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap' as const,
    gap: '12px',
    maxWidth: '1200px',
    margin: '16px auto',
    padding: '16px',
    backgroundColor: '#fef2f2',
    border: '1px solid #fecaca',
    borderRadius: '8px',
  },

  errorMessage: {
    fontSize: '14px',
    color: '#b91c1c',
  },

  dismissButton: {
    backgroundColor: 'transparent',
    color: '#b91c1c',
    border: '1px solid #b91c1c',
    borderRadius: '6px',
    padding: '8px 12px',
    fontSize: '12px',
    cursor: 'pointer',
  },
};