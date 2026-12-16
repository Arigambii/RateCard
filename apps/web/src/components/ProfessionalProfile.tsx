'use client';

import ReportLink from './ReportLink';


import ProfileContentTabs, {
  type ProfileTab,
} from './ProfileContentTabs';

import CreatorCampaignWorkspace from '../app/(workspace)/portfolio/CreatorCampaignWorkspace';

import {
  getMyCampaignClaims,
} from '../lib/campaignParticipation';

import {
  getMyManualCampaigns,
} from '../lib/manualCampaigns';
import PublicStudio from './PublicStudio';
import PublicCampaigns from './PublicCampaigns';
import { getPublicCreatorCampaigns } from '../lib/publicCreatorCampaigns';
import socialStyles from './SocialProfile.module.css';


import SocialRelationship from './SocialRelationship';

import PublicRateCard from './PublicRateCard';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';

import { supabase } from '../lib/supabase';
import {
  captureMediaSession,
  assertMediaSession,
  resolvePublicMediaUrls,
} from '../lib/publicMediaResolver';
import PublicPortfolio from './PublicPortfolio';
import PublicExternalPlatforms from './PublicExternalPlatforms';
import PublicProfileBackButton from './PublicProfileBackButton';
import VerificationBadge from './VerificationBadge';
import type { VerificationTier } from '../lib/verification';

type IdentityMedia = {
  media_type: 'avatar' | 'cover';
  storage_path: string;
  alt_text: string | null;
};

type SignedIdentityMedia = IdentityMedia & {
  signedUrl: string;
};

type Category = {
  id: string;
  name: string;
  kind: string;
};

type PublicProfile = {
  identity_id: string;
  handle: string;
  display_name: string;
  verification_tier?: VerificationTier;
  headline: string | null;
  bio: string | null;
  city: string | null;
  country_code: string | null;
  availability: string;
  categories: Category[];
};


const REFRESH_INTERVAL = 60000;

// ==================================================
// RETRIEVE PUBLIC IDENTITY MEDIA
// ==================================================

async function loadPublicIdentityMedia(
  handle: string,
  identityId: string,
  session: Awaited<ReturnType<typeof captureMediaSession>>,
): Promise<SignedIdentityMedia[]> {
  await assertMediaSession(session);

  const { data, error } = await supabase.rpc(
    'get_public_identity_media',
    { p_handle: handle },
  );

  if (error) throw error;

  await assertMediaSession(session);

  if (!Array.isArray(data)) {
    throw new Error('Invalid identity media response.');
  }

  const records = (data as IdentityMedia[]).filter(
    item =>
      (item.media_type === 'avatar' ||
        item.media_type === 'cover') &&
      typeof item.storage_path === 'string' &&
      item.storage_path.startsWith(
        `${identityId}/${item.media_type}/`
      )
  );

  const urls = await resolvePublicMediaUrls(
    'identity-media',
    records.map(item => item.storage_path),
    session,
  );

  await assertMediaSession(session);

  return records.flatMap(item => {
    const signedUrl = urls.get(item.storage_path);

    return signedUrl
      ? [{ ...item, signedUrl }]
      : [];
  });
}

// ==================================================
// PUBLIC PROFILE PAGE
// ==================================================

export default function ProfessionalProfile({
  ownerMode = false,
  ownerHandle,
}: {
  ownerMode?: boolean;
  ownerHandle?: string;
}) {
  const params = useParams<{ handle: string }>();
  const handle = ownerHandle ?? params.handle;

  const [activeTab, setActiveTab] =
    useState<ProfileTab>('studio');

  const [signedIn, setSignedIn] = useState(false);

  const [campaignCount, setCampaignCount] =
    useState<number | null>(null);

  const [campaignRevision, setCampaignRevision] =
    useState(0);

  useEffect(() => {
    let active = true;
    let generation = 0;
    let timer: number | undefined;

    async function loadCount() {
      const current = ++generation;

      try {
        const { data, error } =
          await supabase.auth.getSession();

        if (error) throw error;

        if (!ownerMode) {
          const expected = await captureMediaSession();
          const result = await getPublicCreatorCampaigns(
            handle, 1, 0, expected
          );

          if (
            active &&
            current === generation &&
            document.visibilityState === 'visible'
          ) {
            setCampaignCount(result.total);
          }

          return;
        }

        if (!data.session) throw new Error('Session unavailable.');

        const session = {
          user: { id: data.session.user.id },
          access_token: data.session.access_token,
        };

        // Retrieve the server-side total, not the
        // number of items on the current page.
        const [result, manualResult] = await Promise.all([
          getMyCampaignClaims(session, 1, 0),
          getMyManualCampaigns(session, 1, 0),
        ]);

        if (
          active &&
          current === generation &&
          document.visibilityState === 'visible'
        ) {
          setCampaignCount(
            result.total + manualResult.active_total,
          );
        }
      } catch {
        if (active && current === generation) {
          setCampaignCount(null);
        }
      }
    }

    function schedule() {
      generation += 1;
      window.clearTimeout(timer);

      if (document.visibilityState === 'visible') {
        timer = window.setTimeout(
          () => void loadCount(),
          50,
        );
      }
    }

    const { data: { subscription } } =
      supabase.auth.onAuthStateChange(event => {
        if (event === 'INITIAL_SESSION') return;

        setCampaignCount(null);
        schedule();
      });

    function visibilityChanged() {
      setCampaignCount(null);
      schedule();
    }

    document.addEventListener(
      'visibilitychange',
      visibilityChanged,
    );

    schedule();

    const interval = window.setInterval(schedule, 60000);

    return () => {
      window.clearInterval(interval);
      active = false;
      generation += 1;
      window.clearTimeout(timer);
      subscription.unsubscribe();

      document.removeEventListener(
        'visibilitychange',
        visibilityChanged,
      );
    };
  }, [ownerMode, handle, campaignRevision]);

  const [profile, setProfile] =
    useState<PublicProfile | null>(null);

  const [identityMedia, setIdentityMedia] =
    useState<SignedIdentityMedia[]>([]);

  const [loading, setLoading] =
    useState(true);

  const [error, setError] =
    useState('');

  const [shareMessage, setShareMessage] =
    useState('');

  const [refreshKey, setRefreshKey] =
    useState(0);

  // ==================================================
  // LOAD PUBLIC PROFESSIONAL PROFILE
  // ==================================================

  useEffect(() => {
    let mounted = true;
    let requestInProgress = false;

    async function loadProfile(
      initialLoad = false
    ) {
      if (
        !mounted ||
        requestInProgress
      ) {
        return;
      }

      requestInProgress = true;

      if (initialLoad) {
        setLoading(true);
        setProfile(null);
        setIdentityMedia([]);
        setShareMessage('');
      }

      setError('');

      try {
        const session = await captureMediaSession();

        if (mounted) setSignedIn(Boolean(session));

        const { data, error } =
          await supabase.rpc(
            'get_public_profile',
            {
              p_handle: handle,
            }
          );

        if (error) throw error;

        await assertMediaSession(session);

        if (!mounted) return;

        if (
          !Array.isArray(data) ||
          data.length === 0
        ) {
          setProfile(null);
          setIdentityMedia([]);
          return;
        }

        const record = data[0] as PublicProfile;

        const images =
          await loadPublicIdentityMedia(
            handle,
            record.identity_id,
            session,
          );

        await assertMediaSession(session);

        if (!mounted) return;

        setIdentityMedia(images);

        setProfile({
          ...record,

          categories: Array.isArray(
            record.categories
          )
            ? record.categories
            : [],
        });

      } catch {
        if (mounted) {
          setProfile(null);
          setIdentityMedia([]);

          setError(
            'Unable to retrieve this professional profile.'
          );
        }

      } finally {
        requestInProgress = false;

        if (mounted) {
          setLoading(false);
        }
      }
    }

    // Schedule the initial request outside the
    // synchronous effect execution.

    const initialTimer = window.setTimeout(() => {
      void loadProfile(true);
    }, 0);

    // Revalidate profile visibility and renew
    // signed image URLs every 60 seconds.

    const interval = window.setInterval(() => {
      void loadProfile();
    }, REFRESH_INTERVAL);

    // Revalidate when the visitor returns to the page.

    function handleVisibilityChange() {
      if (
        document.visibilityState === 'visible'
      ) {
        void loadProfile();
      }
    }

    document.addEventListener(
      'visibilitychange',
      handleVisibilityChange
    );

    return () => {
      mounted = false;

      window.clearTimeout(initialTimer);
      window.clearInterval(interval);

      document.removeEventListener(
        'visibilitychange',
        handleVisibilityChange
      );
    };

  }, [handle, refreshKey]);

  // ==================================================
  // PROFILE SHARING
  // ==================================================

  async function shareProfile() {
    try {
      await navigator.clipboard.writeText(
        window.location.href
      );

      setShareMessage(
        'Profile link copied.'
      );

    } catch {
      setShareMessage(
        'Copy the profile URL from your browser.'
      );
    }
  }

  // ==================================================
  // IMAGE ERROR HANDLING
  // ==================================================

  function markImageUnavailable(
    image: SignedIdentityMedia
  ) {
    setIdentityMedia((previous) =>
      previous.filter(
        (item) =>
          item.signedUrl !== image.signedUrl
      )
    );
  }

  // ==================================================
  // DISPLAY HELPERS
  // ==================================================

  function getAvailability(
    value: string
  ): string {
    switch (value) {
      case 'available':
        return 'Available for work';

      case 'open_to_collaborations':
        return 'Open to collaborations';

      case 'unavailable':
        return 'Currently unavailable';

      default:
        return 'Availability not specified';
    }
  }

  function getInitials(
    name: string
  ): string {
    return name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) =>
        part.charAt(0).toUpperCase()
      )
      .join('');
  }

  function getCountry(
    code: string | null
  ): string {
    if (!code) return '';

    try {
      return (
        new Intl.DisplayNames(['en'], {
          type: 'region',
        }).of(code.trim()) || code
      );

    } catch {
      return code;
    }
  }

  // ==================================================
  // LOADING SCREEN
  // ==================================================

  if (
    loading ||
    (
      profile &&
      profile.handle.toLowerCase() !==
        handle.toLowerCase()
    )
  ) {
    return (
      <main style={styles.container} className={socialStyles.profilePage}>

        {!ownerMode && (
        <header style={styles.header}>
          <PublicProfileBackButton />

          <Link
            href="/"
            style={styles.brand}
          >
            RateCard.
          </Link>

        </header>
      )}

        <section style={styles.emptyPage}>

          <p style={styles.description}>
            Loading professional profile...
          </p>

        </section>

      </main>
    );
  }

  // ==================================================
  // PRIVATE OR UNAVAILABLE PROFILE
  // ==================================================

  if (error || !profile) {
    return (
      <main style={styles.container} className={socialStyles.profilePage}>

        <header style={styles.header}>
          <PublicProfileBackButton />

          <Link
            href="/"
            style={styles.brand}
          >
            RateCard.
          </Link>

        </header>

        <section style={styles.emptyPage}>

          <h1 style={styles.name}>
            {error
              ? 'Something went wrong.'
              : 'Profile unavailable.'}
          </h1>

          <p style={styles.description}>
            {error ||
              'This profile does not exist or is not publicly available.'}
          </p>

          {error && (
            <button
              type="button"
              onClick={() =>
                setRefreshKey(
                  (previous) => previous + 1
                )
              }
              style={styles.secondaryButton}
            >
              Try again
            </button>
          )}

          <Link
            href="/"
            style={styles.textLink}
          >
            Return to RateCard
          </Link>

        </section>

      </main>
    );
  }

  // ==================================================
  // PREPARE PROFILE INFORMATION
  // ==================================================

  const location = [
    profile.city,
    getCountry(profile.country_code),
  ]
    .filter(Boolean)
    .join(', ');

  const professions =
    profile.categories.filter(
      (category) =>
        category.kind === 'profession'
    );

  const industries =
    profile.categories.filter(
      (category) =>
        category.kind === 'industry'
    );

  const avatar = identityMedia.find(
    (item) =>
      item.media_type === 'avatar' &&
      item.storage_path.startsWith(
        `${profile.identity_id}/avatar/`
      )
  );

  const cover = identityMedia.find(
    (item) =>
      item.media_type === 'cover' &&
      item.storage_path.startsWith(
        `${profile.identity_id}/cover/`
      )
  );

  const unavailable =
    profile.availability === 'unavailable';

  // ==================================================
  // PUBLIC PROFESSIONAL PROFILE
  // ==================================================

  return (
    <main style={styles.container} className={socialStyles.profilePage}>

      {/* Main navigation */}

      {!ownerMode && (<header style={styles.header}>
        <PublicProfileBackButton />

        <Link
          href="/"
          style={styles.brand}
        >
          RateCard.
        </Link>

        {!ownerMode && !signedIn && (
          <div style={styles.navigation}>

          <Link
            href="/login"
            style={styles.textLink}
          >
            Sign in
          </Link>

          <Link
            href="/register"
            style={styles.primaryButton}
          >
            Join RateCard
          </Link>

        </div>
        )}

      </header>)}

      <section style={styles.content} className={socialStyles.profileContent}>

        {/* Professional identity */}

        <div style={styles.profileCard} className={socialStyles.identityHeader}>

          {/* Cover image */}

          <div style={styles.cover} className={socialStyles.cover}>

            {cover ? (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                key={cover.signedUrl}
                src={cover.signedUrl}
                alt={
                  cover.alt_text ||
                  `${profile.display_name}'s cover image`
                }
                style={styles.coverImage}
                onError={() =>
                  markImageUnavailable(cover)
                }
              />
            ) : (
              <p style={styles.coverLabel}>
                THE INDEPENDENT ECONOMY
              </p>
            )}

          </div>

          <div style={styles.profileBody} className={`${socialStyles.identityBody} ${socialStyles.compactIdentity}`}>

            {/* Profile picture */}

            <div className={socialStyles.profileHeaderRow}>
<div style={styles.avatar}>

              {avatar ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  key={avatar.signedUrl}
                  src={avatar.signedUrl}
                  alt={
                    avatar.alt_text ||
                    `${profile.display_name}'s profile picture`
                  }
                  style={styles.avatarImage}
                  onError={() =>
                    markImageUnavailable(avatar)
                  }
                />
              ) : (
                getInitials(
                  profile.display_name
                )
              )}

            </div>

  <div className={socialStyles.headerActions}>
    {ownerMode && (
      <Link
        href="/profile/edit"
        className={socialStyles.editButton}
      >
        Edit profile
      </Link>
    )}

    <details className={socialStyles.profileMenu}>
      <summary aria-label="Profile options">
        <span aria-hidden="true">•••</span>
      </summary>

      <div className={socialStyles.menuPanel}>
        <button
                type="button"
                onClick={shareProfile}
                style={styles.secondaryButton}
              >
                Share profile
              </button>

        {ownerMode && (
          <>
            <Link href="/create">Manage posts</Link>
            <Link href="/saved">Saved posts</Link>
            <Link href="/network">My network</Link>
            <Link href={`/u/${encodeURIComponent(profile.handle)}?view=public`}>
              Preview profile
            </Link>
            <Link href="/profile/edit">
              Profile settings
            </Link>
          </>
        )}
      </div>
    </details>
  </div>
</div>

            {/* Professional details */}

            <div style={styles.profileTop}>

              <div
                style={{
                  flex: 1,
                  minWidth: 0,
                }}
              >

                <h1 style={styles.name}>
                  {profile.display_name}
            <VerificationBadge tier={profile.verification_tier} />
                </h1>

                <p style={styles.handle}>
                  @{profile.handle}
                </p>

{profile.headline && (
                  <p style={styles.headline}>
                    {profile.headline}
                  </p>
                )}

                {location && (
                  <p style={styles.location}>
                    {location}
                  </p>
                )}



                {profile.bio && (
                  <p style={styles.bio}>{profile.bio.trim()}</p>
                )}

              <>


                  <>
                  <>
                    <SocialRelationship
          key={profile.identity_id + '-social'}
          identityId={profile.identity_id}
          campaignCount={campaignCount}
          onCampaignsClick={
              () => {
                  setActiveTab('campaigns');

                  window.requestAnimationFrame(() => {
                    document
                      .getElementById('profile-sections')
                      ?.scrollIntoView({
                        behavior: 'smooth',
                        block: 'start',
                      });
                  });
                }
          }
        />

                    {!ownerMode && (
                      <ReportLink
                        type="identity"
                        id={profile.identity_id}
                        compact
                      />
                    )}
                  </>

                  {!ownerMode && (
                    <Link
                      href={`/messages?to=${encodeURIComponent(profile.handle)}`}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 7,
                        border: '1px solid #dce3da',
                        borderRadius: 24,
                        padding: '9px 16px',
                        color: '#183e2e',
                        textDecoration: 'none',
                        fontSize: 13,
                        fontWeight: 600,
                        background: 'white',
                        marginTop: 8,
                      }}
                    >
                      <svg
                        width="17"
                        height="17"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.7"
                        aria-hidden="true"
                      >
                        <rect
                          x="3" y="4"
                          width="18" height="16"
                          rx="3"
                        />
                        <path d="m3 6 9 7 9-7" />
                      </svg>

                      Message
                    </Link>
                  )}
                </>
                </>




              </div>



            </div>

            {shareMessage && (
              <p
                role="status"
                style={styles.shareMessage}
              >
                {shareMessage}
              </p>
            )}

          </div>

        </div>

        <div
          id="profile-sections"
          style={{ scrollMarginTop: 80 }}
        >
        <ProfileContentTabs
          key={profile.identity_id}
          activeTab={activeTab}
          onTabChange={setActiveTab}
          campaigns={
            ownerMode ? (
              <CreatorCampaignWorkspace
                key={profile.identity_id}
                onCountChange={() =>
                  setCampaignRevision(value => value + 1)
                }
              />
            ) : (
              <PublicCampaigns
                key={profile.identity_id}
                handle={profile.handle}
              />
            )
          }
          overview={
            <>
<div
                  style={{
                    ...styles.availability,

                    color: unavailable
                      ? '#526258'
                      : '#15803d',
                  }}
                >

                  <span
                    style={{
                      ...styles.statusDot,

                      backgroundColor:
                        unavailable
                          ? '#858d88'
                          : '#15803d',
                    }}
                  />

                  {getAvailability(
                    profile.availability
                  )}

                </div>
              {/* Professional biography */}



        {/* Professional expertise */}

        <section style={styles.card}>

          <h2 style={styles.sectionHeading}>
            Professional expertise
          </h2>

          {professions.length > 0 && (
            <>

              <h3 style={styles.label}>
                Professions
              </h3>

              <div style={styles.categoryGrid}>

                {professions.map(
                  (category) => (
                    <span
                      key={category.id}
                      style={styles.category}
                    >
                      {category.name}
                    </span>
                  )
                )}

              </div>

            </>
          )}

          {industries.length > 0 && (
            <>

              <h3 style={styles.label}>
                Industries
              </h3>

              <div style={styles.categoryGrid}>

                {industries.map(
                  (category) => (
                    <span
                      key={category.id}
                      style={styles.category}
                    >
                      {category.name}
                    </span>
                  )
                )}

              </div>

            </>
          )}

          {professions.length === 0 &&
            industries.length === 0 && (
              <p style={styles.description}>
                No professional classifications
                added yet.
              </p>
            )}

        </section>
            </>
          }
          studio={
            <>


              <PublicStudio
                handle={profile.handle}
                identityId={profile.identity_id}
                author={{
                  handle: profile.handle,
                  display_name: profile.display_name,
                  verification_tier: profile.verification_tier,
                  avatar_path: avatar?.storage_path ?? null,
                  avatar_url: avatar?.signedUrl ?? null,
                }}
              />
            </>
          }
          portfolio={
            <>
              {ownerMode && (
                <div className={socialStyles.tabOwnerActions}>
                  <Link
                    href="/portfolio"
                    className={socialStyles.editButton}
                  >
                    Manage portfolio
                  </Link>
                </div>
              )}

              <PublicPortfolio
          key={profile.identity_id}
          handle={profile.handle}
        />
            </>
          }
          platforms={
            <>
              {ownerMode && (
                <div className={socialStyles.tabOwnerActions}>
                  <Link
                    href="/profile/edit#platforms"
                    className={socialStyles.editButton}
                  >
                    Manage platforms
                  </Link>
                </div>
              )}

              <PublicExternalPlatforms
            key={profile.identity_id + '-platforms'}
            handle={profile.handle}
          />
            </>
          }
          rates={
            <>
              {ownerMode && (
                <div className={socialStyles.tabOwnerActions}>
                  <Link
                    href="/rate-card"
                    className={socialStyles.editButton}
                  >
                    Manage rate card
                  </Link>
                </div>
              )}

              <PublicRateCard
          key={profile.identity_id + '-rate-card'}
          handle={profile.handle}
        />
            </>
          }
        />
        </div>


        <>



        </>







        {/* Profile footer */}

        {!ownerMode && !signedIn && (
        <footer style={styles.footer}>

          <p style={styles.footerBrand}>
            RateCard.
          </p>

          <p>
            Discover people. Build relationships.
            Create opportunities.
          </p>

          <Link
            href="/register"
            style={styles.textLink}
          >
            Create your own professional identity
          </Link>

        </footer>
      )}

      </section>

    </main>
  );
}

// ==================================================
// PAGE STYLES
// ==================================================

const styles = {
  container: {
    minHeight: '100vh',
    backgroundColor: '#f6f5ef',
    color: '#18241e',
    padding: '24px',
  },

  header: {
    maxWidth: '1100px',
    margin: '0 auto',
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap' as const,
    gap: '16px',
    paddingBottom: '24px',
    borderBottom: '1px solid #d3d8d0',
  },

  brand: {
    fontSize: '28px',
    fontWeight: 700,
    color: '#18241e',
    textDecoration: 'none',
  },

  navigation: {
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap' as const,
    gap: '20px',
  },

  textLink: {
    fontSize: '14px',
    color: '#183e2e',
    textDecoration: 'underline',
  },

  primaryButton: {
    padding: '12px 20px',
    borderRadius: '8px',
    backgroundColor: '#183e2e',
    color: '#ffffff',
    textDecoration: 'none',
    fontSize: '14px',
    fontWeight: 600,
  },

  secondaryButton: {
    padding: '12px 18px',
    borderRadius: '8px',
    border: '1px solid #183e2e',
    backgroundColor: '#ffffff',
    color: '#183e2e',
    fontSize: '14px',
    fontWeight: 600,
    cursor: 'pointer',
  },

  content: {
    maxWidth: '900px',
    margin: '32px auto',
  },

  profileCard: {
    backgroundColor: '#ffffff',
    borderRadius: '18px',
    border: '1px solid #d3d8d0',
    overflow: 'hidden',
  },

  cover: {
    position: 'relative' as const,
    overflow: 'hidden' as const,
    height: '210px',
    background:
      'linear-gradient(120deg, #183e2e, #527260)',
    display: 'flex',
    alignItems: 'flex-end',
    justifyContent: 'flex-end',
    padding: '24px',
  },

  coverImage: {
    position: 'absolute' as const,
    inset: 0,
    width: '100%',
    height: '100%',
    objectFit: 'cover' as const,
    objectPosition: 'center',
    display: 'block',
  },

  coverLabel: {
    fontSize: '10px',
    letterSpacing: '3px',
    color: '#e3eae4',
  },

  profileBody: {
    padding: '28px',
  },

  avatar: {
    position: 'relative' as const,
    marginTop: '0',
    overflow: 'hidden' as const,
    width: '88px',
    height: '88px',
    borderRadius: '50%',
    border: '5px solid #ffffff',
    backgroundColor: '#dce7df',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    color: '#183e2e',
    fontSize: '38px',
    fontWeight: 600,
    marginBottom: '0',
  },

  avatarImage: {
    width: '100%',
    height: '100%',
    objectFit: 'cover' as const,
    objectPosition: 'center',
    display: 'block',
  },

  profileTop: {
    display: 'flex',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    flexWrap: 'wrap' as const,
    gap: '20px',
  },

  name: {
    fontSize: 'clamp(21px, 4vw, 25px)',
    fontWeight: 600,
    lineHeight: '1.2',
    overflowWrap: 'anywhere' as const,
  },

  handle: {
    color: '#858d88',
    fontSize: '14px',
    marginTop: '8px',
    overflowWrap: 'anywhere' as const,
  },

  headline: {
    fontSize: '14px',
    marginTop: '8px',
    lineHeight: '1.5',
    overflowWrap: 'anywhere' as const,
  },

  location: {
    fontSize: '14px',
    color: '#526258',
    marginTop: '8px',
    overflowWrap: 'anywhere' as const,
  },

  availability: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    fontSize: '14px',
    fontWeight: 500,
    marginTop: '18px',
  },

  statusDot: {
    height: '8px',
    width: '8px',
    flexShrink: 0,
    borderRadius: '50%',
  },

  shareMessage: {
    fontSize: '13px',
    color: '#526258',
    marginTop: '16px',
  },

  card: {
    backgroundColor: '#ffffff',
    border: '1px solid #d3d8d0',
    borderRadius: '16px',
    padding: '28px',
    marginTop: '20px',
  },

  sectionHeading: {
    fontSize: '22px',
    fontWeight: 600,
  },

  sectionHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap' as const,
    gap: '12px',
  },

  bio: {
    fontSize: '14px',
    color: '#18241e',
    lineHeight: '1.55',
    marginTop: '8px',
    whiteSpace: 'pre-wrap' as const,
    overflowWrap: 'anywhere' as const,
  },

  label: {
    fontSize: '13px',
    fontWeight: 600,
    color: '#526258',
    marginTop: '24px',
    marginBottom: '12px',
  },

  categoryGrid: {
    display: 'flex',
    flexWrap: 'wrap' as const,
    gap: '8px',
  },

  category: {
    padding: '9px 16px',
    borderRadius: '20px',
    backgroundColor: '#edf2ed',
    color: '#183e2e',
    fontSize: '13px',
    border: '1px solid #dce7df',
  },

  moduleLabel: {
    fontSize: '11px',
    color: '#526258',
    backgroundColor: '#edf2ed',
    padding: '6px 10px',
    borderRadius: '20px',
  },

  placeholder: {
    border: '1px dashed #d3d8d0',
    backgroundColor: '#fafaf7',
    borderRadius: '12px',
    padding: '36px 24px',
    marginTop: '20px',
    textAlign: 'center' as const,
  },

  description: {
    color: '#526258',
    fontSize: '15px',
    lineHeight: '1.7',
  },

  emptyPage: {
    maxWidth: '600px',
    margin: '100px auto',
    textAlign: 'center' as const,
    display: 'flex',
    flexDirection: 'column' as const,
    gap: '24px',
  },

  footer: {
    textAlign: 'center' as const,
    color: '#526258',
    fontSize: '13px',
    lineHeight: '2',
    padding: '40px 0',
  },

  footerBrand: {
    fontSize: '22px',
    fontWeight: 700,
    color: '#18241e',
  },
};
