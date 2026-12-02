
'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { supabase } from '../lib/supabase';
import styles from './page.module.css';

export default function HomePage() {
  const router = useRouter();

  useEffect(() => {
    let mounted = true;

    async function checkSession() {
      const { data, error } = await supabase.auth.getUser();

      if (mounted && !error && data.user) {
        router.replace('/dashboard');
      }
    }

    void checkSession();

    return () => {
      mounted = false;
    };
  }, [router]);

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <Link href="/" className={styles.brand}>
          RateCard<span>.</span>
        </Link>

        <nav className={styles.navigation}>
          <Link href="/login" className={styles.signIn}>
            Sign in
          </Link>

          <Link href="/register" className={styles.headerButton}>
            Join RateCard
          </Link>
        </nav>
      </header>

      <section className={styles.hero}>
        <div className={styles.eyebrow}>
          THE PROFESSIONAL NETWORK FOR THE INDEPENDENT ECONOMY
        </div>

        <h1 className={styles.headline}>
          Your work.
          <br />
          Your network.
          <br />
          <span>Your value.</span>
        </h1>

        <p className={styles.description}>
          Build your professional identity, showcase your work
          and connect with people who create opportunities.
        </p>

        <div className={styles.actions}>
          <Link href="/register" className={styles.primaryButton}>
            Create your profile
          </Link>

          <Link href="/login" className={styles.secondaryButton}>
            Sign in
          </Link>
        </div>

        <p className={styles.tagline}>
          Discover people. Build relationships. Create opportunities.
        </p>
      </section>

      <section className={styles.features}>
        <article className={styles.featureCard}>
          <span className={styles.featureNumber}>01</span>
          <h2>Your professional identity</h2>
          <p>
            Build a profile that represents who you are,
            what you do and what makes your work valuable.
          </p>
        </article>

        <article className={styles.featureCard}>
          <span className={styles.featureNumber}>02</span>
          <h2>Let your work speak</h2>
          <p>
            Showcase your projects, creative achievements
            and professional experience in one portfolio.
          </p>
        </article>

        <article className={styles.featureCard}>
          <span className={styles.featureNumber}>03</span>
          <h2>Build meaningful connections</h2>
          <p>
            A platform built around professional relationships,
            collaboration and new possibilities.
          </p>
        </article>
      </section>

      <footer className={styles.footer}>
        <span>RateCard © {new Date().getFullYear()}</span>
        <span>Built for the independent economy.</span>
      </footer>
    </main>
  );
}
