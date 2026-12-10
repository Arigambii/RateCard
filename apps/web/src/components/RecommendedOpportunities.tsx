'use client';

import {
  useEffect,
  useState,
} from 'react';

import Link from 'next/link';

import { supabase } from '../lib/supabase';

import {
  kinds,
  type OpportunityKind,
} from '../lib/opportunities';

import styles from './RecommendedOpportunities.module.css';

type RecommendedOpportunity = {
  id: string;
  title: string;
  description: string;
  profession: string;
  kind: OpportunityKind;
  compensation: 'paid' | 'unpaid' | 'negotiable';
  currency: string | null;
  budget_min: number | null;
  budget_max: number | null;
  remote: boolean;
  location: string | null;
  author_name: string;
  author_handle: string;
  reason: string;
};

function budget(item: RecommendedOpportunity) {
  if (item.compensation === 'unpaid') {
    return 'Unpaid collaboration';
  }

  if (
    !item.currency ||
    (
      item.budget_min === null &&
      item.budget_max === null
    )
  ) {
    return 'Budget to be discussed';
  }

  function format(value: number) {
    return `${item.currency} ${Number(value).toLocaleString()}`;
  }

  if (
    item.budget_min !== null &&
    item.budget_max !== null
  ) {
    return item.budget_min === item.budget_max
      ? format(item.budget_min)
      : `${format(item.budget_min)} - ${format(item.budget_max)}`;
  }

  if (item.budget_min !== null) {
    return `From ${format(item.budget_min)}`;
  }

  return `Up to ${format(item.budget_max!)}`;
}

export default function RecommendedOpportunities() {

  const [items, setItems] =
    useState<RecommendedOpportunity[]>([]);

  const [error, setError] =
    useState(false);

  const [revision, setRevision] =
    useState(0);

  useEffect(() => {

    let active = true;
    let generation = 0;
    let timer: number | undefined;

    async function load() {

      const current = ++generation;

      try {

        const {
          data: { session },
          error: authError,
        } = await supabase.auth.getSession();

        if (authError || !session) {
          throw new Error('Sign in again.');
        }

        const { data, error } =
          await supabase.rpc(
            'get_recommended_opportunities',
            { p_limit: 6 }
          );

        if (error) throw error;

        const {
          data: { session: latest },
          error: latestError,
        } = await supabase.auth.getSession();

        if (latestError) throw latestError;

        if (
          !active ||
          current !== generation ||
          latest?.user.id !== session.user.id ||
          latest.access_token !== session.access_token
        ) return;

        if (!Array.isArray(data)) {
          throw new Error(
            'Invalid opportunity recommendations.'
          );
        }

        setItems(data as RecommendedOpportunity[]);
        setError(false);

      } catch {

        if (
          active &&
          current === generation
        ) {
          setItems([]);
          setError(true);
        }

      }

    }

    function schedule() {

      window.clearTimeout(timer);

      timer = window.setTimeout(() => {
        if (
          active &&
          document.visibilityState === 'visible'
        ) {
          void load();
        }
      }, 0);

    }

    schedule();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(
      (event) => {

        if (event === 'INITIAL_SESSION') return;

        generation += 1;

        setItems([]);

        schedule();

      }
    );

    function visibilityChanged() {

      generation += 1;

      if (
        document.visibilityState === 'hidden'
      ) {

        window.clearTimeout(timer);

        setItems([]);

      } else {

        schedule();

      }

    }

    const interval = window.setInterval(
      schedule,
      60000
    );

    document.addEventListener(
      'visibilitychange',
      visibilityChanged
    );

    return () => {

      active = false;
      generation += 1;

      subscription.unsubscribe();

      window.clearTimeout(timer);
      window.clearInterval(interval);

      document.removeEventListener(
        'visibilitychange',
        visibilityChanged
      );

    };

  }, [revision]);

  return (
    <section className={styles.section}>

      <header className={styles.heading}>

        <div>
          <h2>Opportunities for you</h2>

          <p>
            Find your next project or collaboration.
          </p>
        </div>

        <Link href="/opportunities">
          View all
        </Link>

      </header>

      {error && (

        <div className={styles.empty}>

          <p>Unable to load opportunities.</p>

          <button
            type="button"
            onClick={() =>
              setRevision((old) => old + 1)
            }
          >
            Retry
          </button>

        </div>

      )}

      {!error && items.length === 0 && (

        <div className={styles.empty}>

          <p>
            Explore new projects as the
            creative community grows.
          </p>

          <Link href="/opportunities">
            Browse opportunities
          </Link>

        </div>

      )}

      <div className={styles.grid}>

        {items.map((item) => (

          <article
            key={item.id}
            className={styles.opportunity}
          >

            <span className={styles.reason}>
              {item.reason}
            </span>

            <h3>{item.title}</h3>

            <Link
              className={styles.author}
              href={`/u/${encodeURIComponent(item.author_handle)}`}
            >
              {item.author_name}
            </Link>

            <div className={styles.meta}>
              <span>{kinds[item.kind]}</span>

              {item.remote && <span>Remote</span>}

              {item.location && (
                <span>{item.location}</span>
              )}
            </div>

            <p className={styles.description}>
              {item.description}
            </p>

            <strong className={styles.budget}>
              {budget(item)}
            </strong>

            <Link
              className={styles.action}
              href="/opportunities"
            >
              Explore opportunities
            </Link>

          </article>

        ))}

      </div>

    </section>
  );
}
