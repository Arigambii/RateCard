'use client';

import {
  useEffect,
  useState,
  type ReactNode,
} from 'react';

import Link from 'next/link';

import { supabase } from '../lib/supabase';

import VerificationBadge from './VerificationBadge';

import StudioPostCard from './StudioPostCard';
import RecommendedOpportunities from './RecommendedOpportunities';

import {
  getPersonalizedDiscovery,
  type PersonalizedDiscoveryResult,
} from '../lib/personalizedDiscovery';

import styles from './PersonalizedDiscovery.module.css';

export default function PersonalizedDiscovery({
  directory,
}: {
  directory: ReactNode;
}) {

  const [tab, setTab] =
    useState<'personalized' | 'people'>(
      'personalized'
    );

  return (
    <main className={styles.page}>

      <header className={styles.header}>
        <h1>Discover</h1>

        <p>
          Find inspiration. Meet creative people.
        </p>
      </header>

      <nav
        className={styles.tabs}
        aria-label="Discovery options"
      >

        <button
          type="button"
          aria-pressed={tab === 'personalized'}
          className={
            tab === 'personalized'
              ? styles.activeTab
              : styles.tab
          }
          onClick={() =>
            setTab('personalized')
          }
        >
          For you
        </button>

        <button
          type="button"
          aria-pressed={tab === 'people'}
          className={
            tab === 'people'
              ? styles.activeTab
              : styles.tab
          }
          onClick={() => setTab('people')}
        >
          People
        </button>

      </nav>

      {tab === 'personalized' ? (
        <Recommendations
          onBrowse={() => setTab('people')}
        />
      ) : (
        directory
      )}

    </main>
  );
}

function Recommendations({
  onBrowse,
}: {
  onBrowse: () => void;
}) {

  const [result, setResult] =
    useState<PersonalizedDiscoveryResult | null>(
      null
    );

  const [loading, setLoading] =
    useState(true);

  const [error, setError] =
    useState('');

  const [revision, setRevision] =
    useState(0);

  useEffect(() => {

    let active = true;

    let generation = 0;

    let timer: number | undefined;

    async function load(
      reset = false
    ) {

      const current = ++generation;

      if (reset) {
        setResult(null);
        setLoading(true);
      }

      try {

        const {
          data: { session },
          error: authError,
        } = await supabase.auth.getSession();

        if (authError || !session) {
          throw new Error(
            'Sign in to discover professionals.'
          );
        }

        const recommendations =
          await getPersonalizedDiscovery();

        const {
          data: { session: latest },
          error: latestError,
        } = await supabase.auth.getSession();

        if (latestError) throw latestError;

        if (
          !active ||
          current !== generation ||
          latest?.user.id !== session.user.id ||
          latest.access_token !==
            session.access_token
        ) return;

        setResult(recommendations);
        setError('');

      } catch (failure) {

        if (
          active &&
          current === generation
        ) {

          setResult(null);

          setError(
            failure &&
            typeof failure === 'object' &&
            'message' in failure
              ? String(failure.message)
              : 'Unable to load recommendations.'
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

    function schedule(
      reset = false
    ) {

      window.clearTimeout(timer);

      timer = window.setTimeout(() => {
        if (
          active &&
          document.visibilityState === 'visible'
        ) {
          void load(reset);
        }
      }, 0);

    }

    schedule(true);

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(
      (event) => {

        if (event === 'INITIAL_SESSION') return;

        generation += 1;

        setResult(null);
        setLoading(true);

        schedule(true);

      }
    );

    function onVisibilityChange() {

      generation += 1;

      if (
        document.visibilityState === 'hidden'
      ) {

        window.clearTimeout(timer);
        setResult(null);

      } else {

        schedule(true);

      }

    }

    const interval = window.setInterval(() => {
      schedule();
    }, 60000);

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

      document.removeEventListener(
        'visibilitychange',
        onVisibilityChange
      );

    };

  }, [revision]);

  return (
    <div className={styles.recommendations}>

      <div className={styles.toolbar}>
        <span>
          Inspired by your professional interests
        </span>

        <button
          type="button"
          disabled={loading}
          onClick={() =>
            setRevision((old) => old + 1)
          }
        >
          Refresh
        </button>
      </div>

      {loading && (
        <p className={styles.empty} role="status">
          Finding creative people and work...
        </p>
      )}

      {error && (
        <div className={styles.empty}>
          <p role="alert">{error}</p>

          <button
            type="button"
            className={styles.textButton}
            onClick={() =>
              setRevision((old) => old + 1)
            }
          >
            Retry
          </button>
        </div>
      )}

      {result && (
        <>

          <section className={styles.peopleSection}>

            <div className={styles.sectionHeading}>
              <div>
                <h2>People you should know</h2>
                <p>Expand your creative network.</p>
              </div>

              <button
                type="button"
                className={styles.textButton}
                onClick={onBrowse}
              >
                View all
              </button>
            </div>

            {result.people.length === 0 && (
              <p className={styles.empty}>
                More professionals will appear
                as the community grows.
              </p>
            )}

            <div className={styles.peopleGrid}>

              {result.people.map((person) => (

                <Link
                  key={person.identity_id}
                  href={`/u/${encodeURIComponent(person.handle)}`}
                  className={styles.person}
                >

                  <div className={styles.avatar}>

                    {person.avatarUrl ? (

                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={person.avatarUrl}
                        alt=""
                        loading="lazy"
                      />

                    ) : (

                      person.display_name
                        .trim()
                        .charAt(0)
                        .toUpperCase()

                    )}

                  </div>

                  <div className={styles.name}>

                    {person.display_name}

                    <VerificationBadge
                      tier={person.verification_tier}
                    />

                  </div>

                  <span className={styles.handle}>
                    @{person.handle}
                  </span>

                  {person.headline && (
                    <p className={styles.headline}>
                      {person.headline}
                    </p>
                  )}

                  <span className={styles.reason}>
                    {person.reason}
                  </span>

                  <span className={styles.profileButton}>
                    View profile
                  </span>

                </Link>

              ))}

            </div>

          </section>

          <RecommendedOpportunities />

          <section className={styles.workSection}>

            <div className={styles.sectionHeading}>
              <div>
                <h2>Creative work for you</h2>
                <p>Discover what people are creating.</p>
              </div>
            </div>

            {result.posts.length === 0 && (

              <div className={styles.empty}>
                <p>
                  New creative work will appear here
                  as professionals publish to Studio.
                </p>

                <Link href="/dashboard">
                  Explore Home
                </Link>
              </div>

            )}

            {result.posts.map((post) => (

              <div
                key={post.post_id}
                className={styles.recommendedPost}
              >

                <div className={styles.postReason}>
                  {post.reason}
                </div>

                <StudioPostCard post={post} />

              </div>

            ))}

          </section>

        </>
      )}

    </div>
  );
}
