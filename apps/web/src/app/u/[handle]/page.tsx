'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { supabase } from '../../../lib/supabase';

type Category = {
  id: string;
  name: string;
  kind: string;
};

type PublicProfile = {
  identity_id: string;
  handle: string;
  display_name: string;
  headline: string | null;
  bio: string | null;
  city: string | null;
  country_code: string | null;
  availability: string;
  categories: Category[];
};

export default function PublicProfilePage() {
  const params = useParams<{ handle: string }>();
  const handle = params.handle;

  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [shareMessage, setShareMessage] = useState('');

  useEffect(() => {
    let mounted = true;

    async function loadProfile() {
      setLoading(true);
      setError('');
      setProfile(null);

      try {
        const { data, error } = await supabase.rpc(
          'get_public_profile',
          { p_handle: handle }
        );

        if (error) throw error;

        if (!mounted) return;

        if (!data || data.length === 0) {
          setProfile(null);
          return;
        }

        setProfile(data[0]);

      } catch {
        if (mounted) {
          setError('Unable to retrieve this professional profile.');
        }
      } finally {
        if (mounted) {
          setLoading(false);
        }
      }
    }

    void loadProfile();

    return () => {
      mounted = false;
    };
  }, [handle]);

  async function shareProfile() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setShareMessage('Profile link copied.');
    } catch {
      setShareMessage('Copy the profile URL from your browser.');
    }
  }

  function getAvailability(value: string) {
    switch (value) {
      case 'available':
        return 'Available for work';
      case 'open_to_collaborations':
        return 'Open to collaborations';
      case 'unavailable':
        return 'Currently unavailable';
      default:
        return '';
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

  function getCountry(code: string | null) {
    if (!code) return '';

    try {
      return new Intl.DisplayNames(['en'], {
        type: 'region',
      }).of(code.trim()) || code;
    } catch {
      return code;
    }
  }

  if (loading) {
    return (
      <main style={styles.container}>
        <p>Loading professional profile...</p>
      </main>
    );
  }

  if (error || !profile) {
    return (
      <main style={styles.container}>
        <header style={styles.header}>
          <Link href="/" style={styles.brand}>
            RateCard.
          </Link>
        </header>

        <section style={styles.emptyPage}>
          <h1 style={styles.name}>
            {error ? 'Something went wrong.' : 'Profile unavailable.'}
          </h1>

          <p style={styles.description}>
            {error ||
              'This profile does not exist or is not publicly available.'}
          </p>

          <Link href="/" style={styles.textLink}>
            Return to RateCard
          </Link>
        </section>
      </main>
    );
  }

  const location = [
    profile.city,
    getCountry(profile.country_code),
  ].filter(Boolean).join(', ');

  const professions = profile.categories.filter(
    (category) => category.kind === 'profession'
  );

  const industries = profile.categories.filter(
    (category) => category.kind === 'industry'
  );

  return (
    <main style={styles.container}>

      {/* Navigation */}

      <header style={styles.header}>
        <Link href="/" style={styles.brand}>
          RateCard.
        </Link>

        <div style={styles.navigation}>
          <Link href="/login" style={styles.textLink}>
            Sign in
          </Link>

          <Link href="/register" style={styles.primaryButton}>
            Join RateCard
          </Link>
        </div>
      </header>

      <section style={styles.content}>

        {/* Profile header */}

        <div style={styles.profileCard}>

          <div style={styles.cover}>
            <p style={styles.coverLabel}>
              THE INDEPENDENT ECONOMY
            </p>
          </div>

          <div style={styles.profileBody}>

            <div style={styles.avatar}>
              {getInitials(profile.display_name)}
            </div>

            <div style={styles.profileTop}>

              <div style={{ flex: 1, minWidth: 0 }}>

                <h1 style={styles.name}>
                  {profile.display_name}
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

                <div
                  style={{
                    ...styles.availability,
                    color:
                      profile.availability === 'unavailable'
                        ? '#526258'
                        : '#15803d',
                  }}
                >
                  <span
                    style={{
                      ...styles.statusDot,
                      backgroundColor:
                        profile.availability === 'unavailable'
                          ? '#858d88'
                          : '#15803d',
                    }}
                  />

                  {getAvailability(profile.availability)}
                </div>

              </div>

              <button
                onClick={shareProfile}
                style={styles.secondaryButton}
              >
                Share profile
              </button>

            </div>

            {shareMessage && (
              <p role="status" style={styles.shareMessage}>
                {shareMessage}
              </p>
            )}

          </div>
        </div>

        {/* About */}

        <section style={styles.card}>

          <h2 style={styles.sectionHeading}>About</h2>

          <p style={styles.bio}>
            {profile.bio ||
              'This professional has not added a biography yet.'}
          </p>

        </section>

        {/* Professional classifications */}

        <section style={styles.card}>

          <h2 style={styles.sectionHeading}>
            Professional expertise
          </h2>

          {professions.length > 0 && (
            <>
              <h3 style={styles.label}>Professions</h3>

              <div style={styles.categoryGrid}>
                {professions.map((category) => (
                  <span key={category.id} style={styles.category}>
                    {category.name}
                  </span>
                ))}
              </div>
            </>
          )}

          {industries.length > 0 && (
            <>
              <h3 style={styles.label}>Industries</h3>

              <div style={styles.categoryGrid}>
                {industries.map((category) => (
                  <span key={category.id} style={styles.category}>
                    {category.name}
                  </span>
                ))}
              </div>
            </>
          )}

          {professions.length === 0 &&
            industries.length === 0 && (
              <p style={styles.description}>
                No professional classifications added yet.
              </p>
            )}

        </section>

        {/* Future portfolio module */}

        <section style={styles.card}>
          <div style={styles.sectionHeader}>
            <h2 style={styles.sectionHeading}>
              Portfolio
            </h2>
            <span style={styles.moduleLabel}>
              Coming soon
            </span>
          </div>

          <div style={styles.placeholder}>
            <h3 style={styles.placeholderTitle}>
              Work speaks for itself.
            </h3>

            <p style={styles.description}>
              Professional projects, creative work and
              campaign evidence will be showcased here.
            </p>
          </div>
        </section>

        {/* Future campaign module */}

        <section style={styles.card}>
          <div style={styles.sectionHeader}>
            <h2 style={styles.sectionHeading}>
              Campaigns & collaborations
            </h2>

            <span style={styles.moduleLabel}>
              Coming soon
            </span>
          </div>

          <div style={styles.placeholder}>
            <p style={styles.description}>
              Previous brand partnerships, commercial projects
              and professional collaborations.
            </p>
          </div>
        </section>

        {/* Future rate card module */}

        <section style={styles.card}>
          <div style={styles.sectionHeader}>
            <h2 style={styles.sectionHeading}>
              Services & rate card
            </h2>

            <span style={styles.moduleLabel}>
              Coming soon
            </span>
          </div>

          <div style={styles.placeholder}>
            <p style={styles.description}>
              Professional services, pricing and commercial
              offerings will be displayed here.
            </p>
          </div>
        </section>

        {/* Footer */}

        <footer style={styles.footer}>
          <p style={styles.footerBrand}>RateCard.</p>

          <p>
            Discover people. Build relationships.
            Create opportunities.
          </p>

          <Link href="/register" style={styles.textLink}>
            Create your own professional identity
          </Link>
        </footer>

      </section>
    </main>
  );
}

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
    height: '210px',
    background: 'linear-gradient(120deg, #183e2e, #527260)',
    display: 'flex',
    alignItems: 'flex-end',
    justifyContent: 'flex-end',
    padding: '24px',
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
    marginTop: '-88px',
    width: '120px',
    height: '120px',
    borderRadius: '50%',
    border: '5px solid #ffffff',
    backgroundColor: '#dce7df',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    color: '#183e2e',
    fontSize: '38px',
    fontWeight: 600,
    marginBottom: '20px',
  },
  profileTop: {
    display: 'flex',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    flexWrap: 'wrap' as const,
    gap: '20px',
  },
  name: {
    fontSize: '38px',
    fontWeight: 600,
    lineHeight: '1.2',
    overflowWrap: 'anywhere' as const,
  },
  handle: {
    color: '#858d88',
    fontSize: '14px',
    marginTop: '8px',
  },
  headline: {
    fontSize: '20px',
    marginTop: '14px',
    lineHeight: '1.5',
  },
  location: {
    fontSize: '14px',
    color: '#526258',
    marginTop: '8px',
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
    fontSize: '16px',
    color: '#526258',
    lineHeight: '1.8',
    marginTop: '20px',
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
  placeholderTitle: {
    fontSize: '20px',
    fontWeight: 600,
    marginBottom: '12px',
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