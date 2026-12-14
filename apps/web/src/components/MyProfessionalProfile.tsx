'use client';

import {
  useEffect,
  useState,
} from 'react';

import Link from 'next/link';

import { supabase } from '../lib/supabase';

import {
  getMyProfessionalProfile,
  type MyProfile,
} from '../lib/myProfessionalProfile';

import ProfessionalProfile from './ProfessionalProfile';
import ProfileContentTabs from './ProfileContentTabs';

import styles from './SocialProfile.module.css';

export default function MyProfessionalProfile() {
  const [profile, setProfile] =
    useState<MyProfile | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let active = true;
    let generation = 0;
    let timer: number | undefined;

    async function load() {
      const current = ++generation;

      setLoading(true);
      setError('');
      setProfile(null);

      try {
        const {
          data: { session },
          error: authError,
        } = await supabase.auth.getSession();

        if (authError) throw authError;

        if (!session) {
          throw new Error('Please sign in again.');
        }

        const result =
          await getMyProfessionalProfile();

        const {
          data: { session: latest },
          error: latestError,
        } = await supabase.auth.getSession();

        if (latestError) throw latestError;

        if (
          !active ||
          current !== generation ||
          session.user.id !== latest?.user.id ||
          session.access_token !== latest?.access_token
        ) return;

        setProfile(result);

      } catch (failure) {
        if (
          active &&
          current === generation
        ) {
          setProfile(null);

          setError(
            failure &&
            typeof failure === 'object' &&
            'message' in failure
              ? String(failure.message)
              : 'Unable to retrieve your profile.'
          );
        }
      } finally {
        if (
          active &&
          current === generation
        ) {
          setLoading(false);
        }
      }
    }

    function scheduleLoad() {
      window.clearTimeout(timer);

      timer = window.setTimeout(() => {
        if (active) void load();
      }, 0);
    }

    scheduleLoad();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'INITIAL_SESSION') return;

      generation += 1;

      setProfile(null);
      setLoading(true);

      scheduleLoad();
    });

    return () => {
      active = false;
      generation += 1;

      window.clearTimeout(timer);
      subscription.unsubscribe();
    };
  }, [revision]);

  if (loading) {
    return (
      <p className={styles.studioEmpty} role="status">
        Loading your profile...
      </p>
    );
  }

  if (error) {
    return (
      <div className={styles.studioEmpty}>
        <p role="alert">{error}</p>

        <button
          className={styles.editButton}
          onClick={() =>
            setRevision((old) => old + 1)
          }
        >
          Retry
        </button>

        <Link
          href="/profile/edit"
          className={styles.previewLink}
        >
          Edit profile
        </Link>
      </div>
    );
  }

  if (!profile) {
    return (
      <div className={styles.studioEmpty}>
        <strong>Make this space yours.</strong>

        <p>
          Create your professional identity to get started.
        </p>

        <Link
          href="/profile/edit"
          className={styles.editButton}
        >
          Create profile
        </Link>
      </div>
    );
  }

  if (
    profile.status === 'published' &&
    profile.audience === 'public'
  ) {
    return (
      <ProfessionalProfile
        key={profile.identity_id}
        ownerMode
        ownerHandle={profile.handle}
      />
    );
  }

  // Private and unpublished owner experience.
  // Existing database ownership policies remain enforced.

  const nameInitials = profile.display_name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('');

  function manage(
    title: string,
    href: string,
    label: string
  ) {
    return (
      <div className={styles.studioEmpty}>
        <strong>{title}</strong>

        <p>
          Your profile is not currently public.
        </p>

        <Link
          className={styles.editButton}
          href={href}
        >
          {label}
        </Link>
      </div>
    );
  }

  return (
    <main className={styles.ownerProfile}>
      <div className={styles.ownerCover}>
        {profile.coverUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={profile.coverUrl}
            alt="Your cover image"
          />
        )}
      </div>

      <div className={styles.ownerIdentity}>
        <div className={styles.ownerHeaderRow}>
          <Link
            href="/profile/edit#images"
            className={styles.ownerAvatar}
            aria-label="Change profile picture"
          >
            {profile.avatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={profile.avatarUrl}
                alt="Your profile picture"
              />
            ) : nameInitials}
          </Link>

          <div className={styles.headerActions}>
            <Link
              href="/profile/edit"
              className={styles.editButton}
            >
              Edit profile
            </Link>

            <details className={styles.profileMenu}>
              <summary aria-label="Profile options">
                <span aria-hidden="true">•••</span>
              </summary>

              <div className={styles.menuPanel}>
                <Link href="/saved">Saved posts</Link>
                <Link href="/network">My network</Link>
                <Link href="/profile/edit">
                  Manage visibility
                </Link>
              </div>
            </details>
          </div>
        </div>

        <h1>{profile.display_name}</h1>

        <p className={styles.ownerHandle}>
          @{profile.handle}
        </p>

        {profile.headline && (
          <p>{profile.headline}</p>
        )}

        <p className={styles.ownerHandle}>
          {[profile.city, profile.country_code]
            .filter(Boolean)
            .join(', ')}
        </p>

        {profile.bio && (
          <p className={styles.postBody}>
            {profile.bio}
          </p>
        )}

        <p className={styles.ownerPrivacy}>
          {profile.status === 'draft'
            ? 'Unpublished profile'
            : profile.status === 'archived'
              ? 'Archived profile'
              : 'Private profile'}

          {' - Not publicly visible.'}
        </p>


      </div>

      <ProfileContentTabs
        studio={manage(
          'Your posts',
          '/create',
          'Manage posts'
        )}

        portfolio={manage(
          'Your portfolio',
          '/portfolio',
          'Manage projects'
        )}

        platforms={manage(
          'Your platforms',
          '/profile/edit#platforms',
          'Manage platforms'
        )}

        rates={manage(
          'Your rate card',
          '/rate-card',
          'Manage rate card'
        )}

        overview={
          <div>
            <p className={styles.postBody}>
              {profile.bio || 'No biography yet.'}
            </p>

            <div className={styles.ownerCategories}>
              {profile.categories.map((category) => (
                <span key={category.id}>
                  {category.name}
                </span>
              ))}
            </div>

            <Link
              href="/profile/edit"
              className={styles.editButton}
            >
              Edit details
            </Link>
          </div>
        }
      />
    </main>
  );
}
