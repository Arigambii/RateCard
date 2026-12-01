'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { supabase } from '../../lib/supabase';

type ApplicationUser = {
  id: string;
  status: string;
  created_at: string;
};

type ProfessionalProfile = {
  identity_id: string;
  headline: string | null;
  city: string | null;
  country_code: string | null;
  availability: string;
};

type Identity = {
  id: string;
  handle: string;
  display_name: string;
  bio: string | null;
  status: string;
  audience: string;
};

export default function DashboardPage() {
  const router = useRouter();

  const [email, setEmail] = useState('');
  const [account, setAccount] =
    useState<ApplicationUser | null>(null);

  const [profile, setProfile] =
    useState<ProfessionalProfile | null>(null);

  const [identity, setIdentity] =
    useState<Identity | null>(null);

  const [categoryCount, setCategoryCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState('');

  // Load authenticated account and professional profile.

  useEffect(() => {
    let mounted = true;

    async function loadDashboard() {
      try {
        const {
          data: { user },
          error: authError,
        } = await supabase.auth.getUser();

        if (!mounted) return;

        if (authError || !user) {
          router.replace('/login');
          return;
        }

        setEmail(user.email || '');

        const { data: userAccount, error: accountError } =
          await supabase
            .from('users')
            .select('id, status, created_at')
            .eq('auth_subject', user.id)
            .single();

        if (accountError || !userAccount) {
          throw new Error(
            'Unable to retrieve your RateCard account.'
          );
        }

        if (userAccount.status !== 'active') {
          throw new Error('Your account is not active.');
        }

        if (!mounted) return;

        setAccount(userAccount);

        // Retrieve the individual professional profile.

        const { data: profileData, error: profileError } =
          await supabase
            .from('individual_profiles')
            .select('*')
            .eq('user_id', userAccount.id)
            .maybeSingle();

        if (profileError) throw profileError;

        if (!mounted) return;

        if (profileData) {
          setProfile(profileData);

          const { data: identityData, error: identityError } =
            await supabase
              .from('identities')
              .select(
                'id, handle, display_name, bio, status, audience'
              )
              .eq('id', profileData.identity_id)
              .single();

          if (identityError) throw identityError;

          const { count, error: categoryError } =
            await supabase
              .from('identity_categories')
              .select('*', {
                count: 'exact',
                head: true,
              })
              .eq('identity_id', profileData.identity_id);

          if (categoryError) throw categoryError;

          if (!mounted) return;

          setIdentity(identityData);
          setCategoryCount(count || 0);
        }

      } catch (error) {
        if (mounted) {
          setError(
            error instanceof Error
              ? error.message
              : 'Unable to load your workspace.'
          );
        }
      } finally {
        if (mounted) {
          setLoading(false);
        }
      }
    }

    void loadDashboard();

    const { data: { subscription } } =
      supabase.auth.onAuthStateChange((event) => {
        if (event === 'SIGNED_OUT') {
          mounted = false;
          setAccount(null);
          setIdentity(null);
          setProfile(null);
          router.replace('/login');
        }
      });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };

  }, [router]);

  // Calculate professional profile completeness.

  function getCompleteness(): number {
    if (!identity || !profile) return 0;

    const fields = [
      Boolean(identity.handle),
      Boolean(identity.display_name?.trim()),
      Boolean(profile.headline?.trim()),
      Boolean(identity.bio?.trim()),
      Boolean(profile.city?.trim()),
      Boolean(profile.country_code?.trim()),
      categoryCount > 0,
      Boolean(profile.availability),
    ];

    return Math.round(
      (fields.filter(Boolean).length / fields.length) * 100
    );
  }

  // Sign out of the current device.

  async function handleLogout() {
    setSigningOut(true);
    setError('');

    try {
      const { error } = await supabase.auth.signOut({
        scope: 'local',
      });

      if (error) throw error;

      router.replace('/login');

    } catch {
      setError('Unable to sign out. Please try again.');
    } finally {
      setSigningOut(false);
    }
  }

  function getInitials(name: string) {
    return name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part.charAt(0).toUpperCase())
      .join('');
  }

  function getAvailability(value: string) {
    switch (value) {
      case 'available':
        return 'Available for work';
      case 'unavailable':
        return 'Currently unavailable';
      case 'open_to_collaborations':
        return 'Open to collaborations';
      default:
        return 'Not specified';
    }
  }

  const completeness = getCompleteness();

  const isPublic =
    identity?.status === 'published' &&
    identity?.audience === 'public';

  const modules = [
    {
      name: 'Portfolio',
      description: 'Showcase your projects and creative work.',
      icon: '01',
    },
    {
      name: 'Campaigns',
      description: 'Manage your commercial collaborations.',
      icon: '02',
    },
    {
      name: 'Rate card',
      description: 'Define your services and professional pricing.',
      icon: '03',
    },
    {
      name: 'Discover',
      description: 'Find entrepreneurs, creatives and brands.',
      icon: '04',
    },
    {
      name: 'Network',
      description: 'Build meaningful professional relationships.',
      icon: '05',
    },
    {
      name: 'Messages',
      description: 'Communicate with your professional network.',
      icon: '06',
    },
  ];

  if (loading) {
    return (
      <main style={styles.container}>
        <p>Loading your workspace...</p>
      </main>
    );
  }

  return (
    <main style={styles.container}>

      {/* Main navigation */}

      <header style={styles.header}>
        <div style={styles.navigation}>

          <Link href="/dashboard" style={styles.brand}>
            RateCard.
          </Link>

          <nav
            aria-label="Main navigation"
            style={styles.navLinks}
          >
            <Link
              href="/dashboard"
              style={styles.activeNav}
            >
              Home
            </Link>

            <Link
              href="/profile"
              style={styles.navLink}
            >
              My profile
            </Link>

            <span style={styles.disabledNav}>Discover</span>
            <span style={styles.disabledNav}>Network</span>
            <span style={styles.disabledNav}>Messages</span>
          </nav>

          <button
            onClick={handleLogout}
            disabled={signingOut}
            style={styles.secondaryButton}
          >
            {signingOut ? 'Signing out...' : 'Sign out'}
          </button>

        </div>
      </header>

      {error && (
        <p role="alert" style={styles.error}>
          {error}
        </p>
      )}

      {account && !error && (
        <section style={styles.content}>

          {/* Welcome section */}

          <p style={styles.eyebrow}>
            YOUR PROFESSIONAL WORKSPACE
          </p>

          <h1 style={styles.heading}>
            {identity
              ? `Welcome back, ${identity.display_name.split(' ')[0]}.`
              : 'Welcome to RateCard.'}
          </h1>

          <p style={styles.description}>
            Discover people. Build relationships.
            Create opportunities.
          </p>

          <div style={styles.dashboardGrid}>

            {/* Professional identity */}

            <section style={styles.card}>

              <h2 style={styles.cardHeading}>
                Your professional identity
              </h2>

              {identity && profile ? (
                <>

                  <div style={styles.profileSummary}>

                    <div style={styles.avatar}>
                      {getInitials(identity.display_name)}
                    </div>

                    <div style={{ minWidth: 0 }}>

                      <h3 style={styles.profileName}>
                        {identity.display_name}
                      </h3>

                      <p style={styles.handle}>
                        @{identity.handle}
                      </p>

                      <p style={styles.profileHeadline}>
                        {profile.headline ||
                          'No professional headline'}
                      </p>

                    </div>
                  </div>

                  <p style={styles.location}>
                    {[
                      profile.city,
                      profile.country_code,
                    ].filter(Boolean).join(', ')}
                  </p>

                  <p style={styles.availability}>
                    {getAvailability(profile.availability)}
                  </p>

                  <div style={styles.divider} />

                  <div style={styles.statusRow}>
                    <span style={styles.label}>
                      Profile status
                    </span>

                    <span
                      style={{
                        ...styles.statusBadge,
                        backgroundColor: isPublic
                          ? '#dcfce7'
                          : '#f0f1ed',
                        color: isPublic
                          ? '#166534'
                          : '#526258',
                      }}
                    >
                      {isPublic
                        ? 'Public'
                        : identity.status === 'archived'
                          ? 'Archived'
                          : identity.status === 'published'
                            ? 'Published - private'
                            : 'Private draft'}
                    </span>
                  </div>

                  <div style={styles.completenessRow}>

                    <span style={styles.label}>
                      Basic profile completeness
                    </span>

                    <strong>{completeness}%</strong>

                  </div>

                  <div
                    role="progressbar"
                    aria-label="Profile completeness"
                    aria-valuenow={completeness}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    style={styles.progressTrack}
                  >
                    <div
                      style={{
                        ...styles.progressFill,
                        width: `${completeness}%`,
                      }}
                    />
                  </div>

                  <div style={styles.actionRow}>

                    <Link
                      href="/profile"
                      style={styles.primaryButton}
                    >
                      Edit profile
                    </Link>

                    {isPublic && (
                      <Link
                        href={`/u/${identity.handle}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={styles.secondaryButton}
                      >
                        View public profile
                      </Link>
                    )}

                  </div>

                  {isPublic && (
                    <p style={styles.helper}>
                      Your professional profile is publicly
                      accessible.
                    </p>
                  )}

                </>
              ) : (
                <>

                  <h3 style={styles.emptyHeading}>
                    Introduce yourself to the world.
                  </h3>

                  <p style={styles.description}>
                    Create your professional identity,
                    showcase your capabilities and establish
                    your presence within the RateCard network.
                  </p>

                  <Link
                    href="/profile"
                    style={styles.primaryButton}
                  >
                    Create your profile
                  </Link>

                  <p style={styles.helper}>
                    Your profile remains private until you
                    choose to publish it.
                  </p>

                </>
              )}

            </section>

            {/* Account information */}

            <section style={styles.card}>

              <h2 style={styles.cardHeading}>
                Account information
              </h2>

              <p style={styles.label}>Email address</p>
              <p style={styles.value}>{email}</p>

              <p style={styles.label}>Account status</p>
              <p style={styles.activeStatus}>Active</p>

              <p style={styles.label}>Member since</p>
              <p style={styles.value}>
                {new Date(
                  account.created_at
                ).toLocaleDateString()}
              </p>

              <p style={styles.label}>
                Professional classifications
              </p>
              <p style={styles.value}>{categoryCount}</p>

            </section>

          </div>

          {/* Future platform functionality */}

          <section style={styles.modulesSection}>

            <h2 style={styles.sectionHeading}>
              Your workspace
            </h2>

            <p style={styles.description}>
              Everything you need to build and manage your
              professional presence.
            </p>

            <div style={styles.moduleGrid}>

              {modules.map((module) => (
                <article
                  key={module.name}
                  style={styles.moduleCard}
                >

                  <div style={styles.moduleTop}>

                    <span style={styles.moduleNumber}>
                      {module.icon}
                    </span>

                    <span style={styles.comingSoon}>
                      Coming soon
                    </span>

                  </div>

                  <h3 style={styles.moduleHeading}>
                    {module.name}
                  </h3>

                  <p style={styles.moduleDescription}>
                    {module.description}
                  </p>

                </article>
              ))}

            </div>

          </section>

          <footer style={styles.footer}>
            RateCard. | Development build 0.1.0
          </footer>

        </section>
      )}

    </main>
  );
}

const styles = {
  container: {
    minHeight: '100vh',
    backgroundColor: '#f6f5ef',
    color: '#18241e',
  },
  header: {
    backgroundColor: '#ffffff',
    borderBottom: '1px solid #d3d8d0',
    padding: '20px 24px',
  },
  navigation: {
    maxWidth: '1200px',
    margin: '0 auto',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap' as const,
    gap: '24px',
  },
  brand: {
    fontSize: '28px',
    fontWeight: 700,
    color: '#18241e',
    textDecoration: 'none',
  },
  navLinks: {
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap' as const,
    gap: '24px',
  },
  navLink: {
    fontSize: '14px',
    color: '#526258',
    textDecoration: 'none',
  },
  activeNav: {
    fontSize: '14px',
    color: '#183e2e',
    fontWeight: 700,
    textDecoration: 'none',
  },
  disabledNav: {
    fontSize: '14px',
    color: '#a0a8a2',
  },
  content: {
    maxWidth: '1200px',
    margin: '0 auto',
    padding: '48px 24px',
  },
  eyebrow: {
    fontSize: '11px',
    letterSpacing: '2px',
    fontWeight: 700,
    color: '#526258',
    marginBottom: '16px',
  },
  heading: {
    fontSize: 'clamp(30px, 5vw, 46px)',
    fontWeight: 600,
    lineHeight: '1.2',
    marginBottom: '12px',
  },
  description: {
    fontSize: '15px',
    lineHeight: '1.7',
    color: '#526258',
    marginBottom: '20px',
  },
  dashboardGrid: {
    display: 'grid',
    gridTemplateColumns:
      'repeat(auto-fit, minmax(min(100%, 350px), 1fr))',
    gap: '20px',
    marginTop: '32px',
  },
  card: {
    backgroundColor: '#ffffff',
    border: '1px solid #d3d8d0',
    borderRadius: '16px',
    padding: '28px',
    minWidth: 0,
  },
  cardHeading: {
    fontSize: '21px',
    fontWeight: 600,
    marginBottom: '24px',
  },
  profileSummary: {
    display: 'flex',
    alignItems: 'center',
    gap: '18px',
  },
  avatar: {
    flexShrink: 0,
    width: '76px',
    height: '76px',
    borderRadius: '50%',
    backgroundColor: '#dce7df',
    color: '#183e2e',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: '26px',
    fontWeight: 600,
  },
  profileName: {
    fontSize: '23px',
    fontWeight: 600,
    overflowWrap: 'anywhere' as const,
  },
  handle: {
    fontSize: '13px',
    color: '#858d88',
    marginTop: '4px',
  },
  profileHeadline: {
    fontSize: '14px',
    color: '#526258',
    marginTop: '8px',
    lineHeight: '1.5',
    overflowWrap: 'anywhere' as const,
  },
  location: {
    fontSize: '13px',
    color: '#526258',
    marginTop: '20px',
  },
  availability: {
    fontSize: '13px',
    color: '#526258',
    marginTop: '8px',
    fontWeight: 500,
  },
  divider: {
    borderTop: '1px solid #e3e8e2',
    margin: '24px 0',
  },
  statusRow: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: '24px',
  },
  statusBadge: {
    padding: '6px 12px',
    borderRadius: '20px',
    fontSize: '12px',
    fontWeight: 600,
  },
  completenessRow: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: '10px',
    fontSize: '14px',
  },
  progressTrack: {
    width: '100%',
    height: '8px',
    backgroundColor: '#e3e8e2',
    borderRadius: '10px',
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: '#183e2e',
    borderRadius: '10px',
  },
  actionRow: {
    display: 'flex',
    flexWrap: 'wrap' as const,
    gap: '12px',
    marginTop: '24px',
  },
  primaryButton: {
    display: 'inline-block',
    backgroundColor: '#183e2e',
    color: '#ffffff',
    padding: '12px 20px',
    borderRadius: '8px',
    textDecoration: 'none',
    fontSize: '14px',
    fontWeight: 600,
    textAlign: 'center' as const,
  },
  secondaryButton: {
    display: 'inline-block',
    backgroundColor: '#ffffff',
    color: '#183e2e',
    border: '1px solid #183e2e',
    borderRadius: '8px',
    padding: '12px 18px',
    fontSize: '13px',
    fontWeight: 600,
    textDecoration: 'none',
    cursor: 'pointer',
    textAlign: 'center' as const,
  },
  helper: {
    fontSize: '12px',
    color: '#526258',
    lineHeight: '1.6',
    marginTop: '16px',
  },
  emptyHeading: {
    fontSize: '26px',
    fontWeight: 600,
    marginBottom: '16px',
    lineHeight: '1.3',
  },
  label: {
    fontSize: '13px',
    color: '#526258',
    marginBottom: '6px',
  },
  value: {
    fontSize: '16px',
    marginBottom: '24px',
    overflowWrap: 'anywhere' as const,
  },
  activeStatus: {
    fontSize: '15px',
    color: '#15803d',
    fontWeight: 600,
    marginBottom: '24px',
  },
  modulesSection: {
    marginTop: '48px',
  },
  sectionHeading: {
    fontSize: '28px',
    fontWeight: 600,
    marginBottom: '12px',
  },
  moduleGrid: {
    display: 'grid',
    gridTemplateColumns:
      'repeat(auto-fit, minmax(min(100%, 280px), 1fr))',
    gap: '20px',
  },
  moduleCard: {
    backgroundColor: '#ffffff',
    border: '1px solid #d3d8d0',
    borderRadius: '14px',
    padding: '24px',
  },
  moduleTop: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: '24px',
  },
  moduleNumber: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: '40px',
    height: '40px',
    borderRadius: '10px',
    backgroundColor: '#edf2ed',
    color: '#183e2e',
    fontSize: '14px',
    fontWeight: 600,
  },
  comingSoon: {
    fontSize: '11px',
    color: '#858d88',
  },
  moduleHeading: {
    fontSize: '20px',
    fontWeight: 600,
    marginBottom: '10px',
  },
  moduleDescription: {
    fontSize: '14px',
    lineHeight: '1.6',
    color: '#526258',
  },
  footer: {
    borderTop: '1px solid #d3d8d0',
    marginTop: '40px',
    paddingTop: '24px',
    fontSize: '12px',
    color: '#858d88',
  },
  error: {
    maxWidth: '1200px',
    margin: '24px auto',
    padding: '16px',
    color: '#b91c1c',
    backgroundColor: '#fef2f2',
    borderRadius: '8px',
  },
};