'use client';

import HomeProfileAvatar from '../../../components/HomeProfileAvatar';

import VerificationBadge from '../../../components/VerificationBadge';
import {
  normalizeVerificationTier,
  type VerificationTier,
} from '../../../lib/verification';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';

import { supabase } from '../../../lib/supabase';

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

type WorkspaceModule = {
  name: string;
  description: string;
  icon: string;
  available: boolean;
  href?: string;
};

const modules: WorkspaceModule[] = [
  {
    name: 'Portfolio',
    description:
      'Showcase your projects and creative work.',
    icon: '01',
    available: true,
    href: '/portfolio',
  },
  {
    name: 'Campaigns',
    description:
      'Manage your commercial collaborations.',
    icon: '02',
    available: false,
  },
  {
    name: 'Rate card',
    description:
      'Define your services and professional pricing.',
    icon: '03',
    available: false,
  },
  {
    name: 'Discover',
    description:
      'Find entrepreneurs, creatives and brands.',
    icon: '04',
    available: false,
  },
  {
    name: 'Network',
    description:
      'Build meaningful professional relationships.',
    icon: '05',
    available: false,
  },
  {
    name: 'Messages',
    description:
      'Communicate with your professional network.',
    icon: '06',
    available: false,
  },
];

export default function DashboardPage() {
  const router = useRouter();

  const [email, setEmail] = useState('');

  const [account, setAccount] =
    useState<ApplicationUser | null>(null);

  const [profile, setProfile] =
    useState<ProfessionalProfile | null>(null);

  const [identity, setIdentity] =
    useState<Identity | null>(null);

  const [verificationTier, setVerificationTier] =
    useState<VerificationTier>("none");

  const [categoryCount, setCategoryCount] =
    useState(0);

  const [loading, setLoading] =
    useState(true);

  const [error, setError] =
    useState('');

  // ==================================================
  // LOAD AUTHENTICATED DASHBOARD
  // ==================================================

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

        const {
          data: userAccount,
          error: accountError,
        } = await supabase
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
          throw new Error(
            'Your account is not active.'
          );
        }

        if (!mounted) return;

        setAccount(userAccount);

        const {
          data: profileData,
          error: profileError,
        } = await supabase
          .from('individual_profiles')
          .select('*')
          .eq('user_id', userAccount.id)
          .maybeSingle();

        if (profileError) {
          throw profileError;
        }

        if (!mounted) return;

        if (profileData) {
          setProfile(profileData);

          const {
            data: identityData,
            error: identityError,
          } = await supabase
            .from('identities')
            .select(
              'id, handle, display_name, bio, status, audience'
            )
            .eq('id', profileData.identity_id)
            .single();

          if (identityError) {
            throw identityError;
          }

          const {
            count,
            error: categoryError,
          } = await supabase
            .from('identity_categories')
            .select('*', {
              count: 'exact',
              head: true,
            })
            .eq(
              'identity_id',
              profileData.identity_id
            );

          if (categoryError) {
            throw categoryError;
          }

          if (!mounted) return;

          const {
            data: verificationData,
            error: verificationError,
          } = await supabase.rpc(
            'get_my_identity_verification',
            {
              p_identity_id: identityData.id,
            }
          );

          if (!mounted) return;

          setVerificationTier(
            verificationError
              ? 'none'
              : normalizeVerificationTier(
                  verificationData
                )
          );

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

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(
      (event) => {
        if (event === 'SIGNED_OUT') {
          mounted = false;

          setEmail('');
          setAccount(null);
          setIdentity(null);
          setVerificationTier('none');
          setProfile(null);
          setCategoryCount(0);

          router.replace('/login');
        }
      }
    );

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };

  }, [router]);

  // ==================================================
  // PROFILE COMPLETENESS
  // ==================================================

  function getCompleteness(): number {
    if (!identity || !profile) {
      return 0;
    }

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
      (fields.filter(Boolean).length /
        fields.length) *
        100
    );
  }

  // ==================================================
  // DISPLAY HELPERS
  // ==================================================

  function getInitials(name: string) {
    return name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) =>
        part.charAt(0).toUpperCase()
      )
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

  const hasProfile = Boolean(
    identity && profile
  );

  const isPublic =
    identity?.status === 'published' &&
    identity?.audience === 'public';

  // ==================================================
  // LOADING STATE
  // ==================================================

  if (loading) {
    return (
      <main style={styles.container}>

        <p style={styles.loading}>
          Loading your workspace...
        </p>

      </main>
    );
  }

  // ==================================================
  // DASHBOARD CONTENT
  // Navigation is provided by the workspace layout.
  // ==================================================

  return (
    <main style={styles.container}>

      {error && (
        <p
          role="alert"
          style={styles.error}
        >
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

                    <HomeProfileAvatar
  key={identity.id}
  identityId={identity.id}
  displayName={identity.display_name}
  initials={getInitials(identity.display_name)}
  size={70}
/>

                    <div style={{ minWidth: 0 }}>

                      <h3 style={styles.profileName}>
                        {identity.display_name}
                        <VerificationBadge
                          tier={verificationTier}
                          size={22}
                        />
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
                    ]
                      .filter(Boolean)
                      .join(', ')}
                  </p>

                  <p style={styles.availability}>
                    {getAvailability(
                      profile.availability
                    )}
                  </p>

                  <div style={styles.divider} />

                  {/* Publication status */}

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

                  {/* Profile completeness */}

                  <div style={styles.completenessRow}>

                    <span style={styles.label}>
                      Basic profile completeness
                    </span>

                    <strong>
                      {completeness}%
                    </strong>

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

                  {/* Professional profile actions */}

                  <div style={styles.actionRow}>

                    <Link
                      href="/profile"
                      style={styles.primaryButton}
                    >
                      Edit profile
                    </Link>

                    <Link
                      href="/portfolio"
                      style={styles.secondaryButton}
                    >
                      Manage portfolio
                    </Link>

                    {isPublic && (
                      <Link
                        href={`/u/${identity.handle}?from=dashboard`}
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
                      Your professional profile is
                      publicly accessible.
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
                    showcase your capabilities and
                    establish your presence within
                    the RateCard network.
                  </p>

                  <Link
                    href="/profile"
                    style={styles.primaryButton}
                  >
                    Create your profile
                  </Link>

                  <p style={styles.helper}>
                    Your profile remains private
                    until you choose to publish it.
                  </p>

                </>
              )}

            </section>

            {/* Account information */}

            <section style={styles.card}>

              <h2 style={styles.cardHeading}>
                Account information
              </h2>

              <p style={styles.label}>
                Email address
              </p>

              <p style={styles.value}>
                {email}
              </p>

              <p style={styles.label}>
                Account status
              </p>

              <p style={styles.activeStatus}>
                Active
              </p>

              <p style={styles.label}>
                Member since
              </p>

              <p style={styles.value}>
                {new Date(
                  account.created_at
                ).toLocaleDateString()}
              </p>

              <p style={styles.label}>
                Professional classifications
              </p>

              <p style={styles.value}>
                {categoryCount}
              </p>

            </section>

          </div>

          {/* Workspace modules */}

          <section style={styles.modulesSection}>

            <h2 style={styles.sectionHeading}>
              Your workspace
            </h2>

            <p style={styles.description}>
              Everything you need to build and
              manage your professional presence.
            </p>

            <div style={styles.moduleGrid}>

              {modules.map((module) => (

                <article
                  key={module.name}
                  style={{
                    ...styles.moduleCard,

                    border: module.available
                      ? '1px solid #9ab1a2'
                      : '1px solid #d3d8d0',
                  }}
                >

                  <div style={styles.moduleTop}>

                    <span style={styles.moduleNumber}>
                      {module.icon}
                    </span>

                    {module.available ? (
                      <span style={styles.moduleAvailable}>
                        Available
                      </span>
                    ) : (
                      <span style={styles.comingSoon}>
                        Coming soon
                      </span>
                    )}

                  </div>

                  <h3 style={styles.moduleHeading}>
                    {module.name}
                  </h3>

                  <p style={styles.moduleDescription}>
                    {module.description}
                  </p>

                  {module.available &&
                    module.href && (

                      <div style={styles.moduleActions}>

                        {hasProfile ? (
                          <Link
                            href={module.href}
                            style={styles.primaryButton}
                          >
                            Manage portfolio
                          </Link>
                        ) : (
                          <>

                            <p style={styles.helper}>
                              Create your professional
                              profile before adding
                              portfolio projects.
                            </p>

                            <Link
                              href="/profile"
                              style={styles.secondaryButton}
                            >
                              Create profile
                            </Link>

                          </>
                        )}

                      </div>

                    )}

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

// ==================================================
// DASHBOARD STYLES
// ==================================================

const styles = {
  container: {
    backgroundColor: '#f6f5ef',
    color: '#18241e',
    width: '100%',
    minWidth: 0,
  },

  loading: {
    padding: '24px',
    color: '#526258',
    fontSize: '15px',
  },

  content: {
    maxWidth: '1200px',
    margin: '0 auto',
    padding: '40px 24px',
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
    gap: '12px',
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
    gap: '12px',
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
    borderRadius: '14px',
    padding: '24px',
    minWidth: 0,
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

  moduleAvailable: {
    fontSize: '11px',
    color: '#15803d',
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

  moduleActions: {
    display: 'flex',
    flexDirection: 'column' as const,
    alignItems: 'flex-start',
    gap: '12px',
    marginTop: '20px',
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
