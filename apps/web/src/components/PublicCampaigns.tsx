'use client';

import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

import {
  captureMediaSession,
  assertMediaSession,
  resolvePublicMediaUrls,
} from '../lib/publicMediaResolver';

import {
  getPublicCreatorCampaigns,
  type PublicCampaign,
} from '../lib/publicCreatorCampaigns';

import styles from '../app/(workspace)/portfolio/portfolio.module.css';

const PAGE_SIZE = 20;

export default function PublicCampaigns({
  handle,
}: {
  handle: string;
}) {
  const [offset, setOffset] = useState(0);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState(false);

  const [state, setState] = useState<{
    items: PublicCampaign[];
    total: number;
    urls: Map<string, string | null>;
  } | null>(null);

  useEffect(() => {
    let active = true;
    let generation = 0;
    let timer: number | undefined;

    async function load() {
      const current = ++generation;

      if (document.visibilityState !== 'visible') return;

      try {
        const session = await captureMediaSession();

        const page = await getPublicCreatorCampaigns(
          handle, PAGE_SIZE, offset, session
        );

        const urls = await resolvePublicMediaUrls(
          'creator-campaign-media',
          page.items.flatMap(item => item.images),
          session,
        );

        await assertMediaSession(session);

        if (
          active &&
          generation === current &&
          document.visibilityState === 'visible'
        ) {
          setState({...page, urls});
          setError(false);
        }
      } catch {
        if (active && generation === current) {
          setState(null);
          setError(true);
        }
      }
    }

    function refresh() {
      generation++;
      setState(null);
      setError(false);
      window.clearTimeout(timer);

      if (document.visibilityState === 'visible') {
        timer = window.setTimeout(() => void load(), 0);
      }
    }

    const {data: {subscription}} =
      supabase.auth.onAuthStateChange(event => {
        if (event !== 'INITIAL_SESSION') refresh();
      });

    document.addEventListener('visibilitychange', refresh);

    const interval = window.setInterval(
      () => void load(), 60000
    );

    timer = window.setTimeout(() => void load(), 0);

    return () => {
      active = false;
      generation++;
      window.clearTimeout(timer);
      window.clearInterval(interval);
      subscription.unsubscribe();
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [handle, offset, revision]);

  return (
    <section className={styles.workspace}>
      <div className={styles.heading}>
        <h2>Campaigns</h2>
      </div>

      {error ? (
        <div role="alert" className={styles.error}>
          Unable to load campaigns.

          <button
            type="button"
            className={styles.secondary}
            onClick={() => {
              setError(false);
              setRevision(n => n + 1);
            }}
          >
            Retry
          </button>
        </div>
      ) : !state ? (
        <p role="status" className={styles.muted}>
          Loading campaigns...
        </p>
      ) : state.total === 0 ? (
        <div className={styles.empty}>
          No public campaigns yet.
        </div>
      ) : (
        <>
          <div className={styles.campaignList}>
            {state.items.map(item => (
              <article key={item.id} className={styles.campaign}>
                <div className={styles.campaignIcon} aria-hidden="true">
                  {item.accredited ? '✓' : '◈'}
                </div>

                <div className={styles.campaignBody}>
                  <div className={styles.campaignTitle}>
                    <strong>{item.name}</strong>
                  </div>

                  <p className={
                    item.accredited ? styles.accredited : styles.muted
                  }>
                    {item.accredited
                      ? 'Accredited campaign'
                      : 'Independent experience'}
                  </p>

                  {item.creator_role && <p>{item.creator_role}</p>}

                  {item.provider_name && (
                    <p className={styles.muted}>
                      Accredited by {item.provider_name}
                    </p>
                  )}

                  {item.brand_name && <p>{item.brand_name}</p>}

                  {item.hashtag && (
                    <p className={styles.muted}>{item.hashtag}</p>
                  )}

                  {(item.start_date || item.end_date) && (
                    <p className={styles.muted}>
                      {[item.start_date,item.end_date]
                        .filter(Boolean).join(' - ')}
                    </p>
                  )}

                  {item.platforms.length > 0 && (
                    <p className={styles.muted}>
                      {item.platforms.join(' / ')}
                    </p>
                  )}

                  {item.description && (
                    <p className={styles.contribution}>
                      {item.description}
                    </p>
                  )}

                  {item.contribution && (
                    <p className={styles.contribution}>
                      {item.contribution}
                    </p>
                  )}

                  <div style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit,minmax(105px,1fr))',
                    gap: 8,
                    marginTop: 8,
                  }}>
                    {item.images.map(path => {
                      const url = state.urls.get(path);

                      return url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          key={path}
                          src={url}
                          alt={`${item.name} campaign evidence`}
                          loading="lazy"
                          style={{
                            width: '100%',
                            aspectRatio: '1',
                            objectFit: 'cover',
                            borderRadius: 8,
                          }}
                        />
                      ) : null;
                    })}
                  </div>
                </div>
              </article>
            ))}
          </div>

          {state.total > PAGE_SIZE && (
            <div className={styles.pagination}>
              <button
                type="button"
                disabled={offset === 0}
                onClick={() => {
                  setState(null);
                  setOffset(n => Math.max(0,n-PAGE_SIZE));
                }}
              >
                Previous
              </button>

              <button
                type="button"
                disabled={offset + PAGE_SIZE >= state.total}
                onClick={() => {
                  setState(null);
                  setOffset(n => n+PAGE_SIZE);
                }}
              >
                Next
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}