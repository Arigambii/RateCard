'use client';

import {
  useEffect,
  useState,
  type CSSProperties,
} from 'react';

import {
  getPublicExternalPlatforms,
  formatMetric,
  formatMetricSource,
  isSafeProfileUrl,
  metricLabels,
  type PublicExternalAccount,
} from '../lib/externalPlatforms';

type Props = {
  handle: string;
};

const platformSymbols: Record<string, string> = {
  instagram: 'IG',
  tiktok: 'TT',
  youtube: 'YT',
  facebook: 'FB',
  x: 'X',
  linkedin: 'in',
  threads: '@',
  twitch: 'TW',
  spotify: 'SP',
  soundcloud: 'SC',
  apple_music: 'AM',
  github: 'GH',
  behance: 'Be',
  dribbble: 'DB',
  pinterest: 'P',
  snapchat: 'SN',
  discord: 'DC',
  telegram: 'TG',
  substack: 'SS',
  patreon: 'PT',
  website: 'WWW',
};

const REFRESH_INTERVAL = 60000;

export default function PublicExternalPlatforms({
  handle,
}: Props) {
  return (
    <PlatformSection
      key={handle}
      handle={handle}
    />
  );
}

function PlatformSection({ handle }: Props) {
  const [accounts, setAccounts] =
    useState<PublicExternalAccount[]>([]);

  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let requestInProgress = false;

    async function loadPlatforms() {
      if (!active || requestInProgress) return;

      requestInProgress = true;

      try {
        const records =
          await getPublicExternalPlatforms(handle);

        if (!active) return;

        setAccounts(records);
        setFailed(false);
      } catch {
        if (!active) return;

        // Do not retain stale public data when
        // visibility can no longer be confirmed.

        setAccounts([]);
        setFailed(true);
      } finally {
        requestInProgress = false;

        if (active) {
          setLoading(false);
        }
      }
    }

    function handleVisibility() {
      if (document.visibilityState === 'visible') {
        void loadPlatforms();
      }
    }

    void loadPlatforms();

    const interval = window.setInterval(
      () => {
        if (document.visibilityState === 'visible') {
          void loadPlatforms();
        }
      },
      REFRESH_INTERVAL
    );

    window.addEventListener('focus', handleVisibility);

    document.addEventListener(
      'visibilitychange',
      handleVisibility
    );

    return () => {
      active = false;

      window.clearInterval(interval);

      window.removeEventListener(
        'focus',
        handleVisibility
      );

      document.removeEventListener(
        'visibilitychange',
        handleVisibility
      );
    };
  }, [handle]);

  if (loading) {
    return null;
  }

  if (failed) {
    return (
      <section style={styles.container}>
        <h2 style={styles.heading}>
          Platforms &amp; audience
        </h2>

        <p style={styles.description} role="status">
          Platform information is temporarily unavailable.
        </p>
      </section>
    );
  }

  // Do not show an empty section or expose whether
  // the creator has private external accounts.

  if (accounts.length === 0) {
    return null;
  }

  return (
    <section
      style={styles.container}
      aria-label="Platforms and audience"
    >
      <div style={styles.eyebrow}>
        PROFESSIONAL PRESENCE
      </div>

      <h2 style={styles.heading}>
        Platforms &amp; audience
      </h2>

      <p style={styles.description}>
        Explore this professional&apos;s external
        platforms and audience.
      </p>

      <div style={styles.grid}>
        {accounts.map((account) => (
          <article
            key={account.account_id}
            style={styles.accountCard}
          >
            <div style={styles.accountHeader}>
              <div
                style={styles.platformIcon}
                aria-hidden="true"
              >
                {platformSymbols[
                  account.platform_code ?? ''
                ] ??
                  account.platform_name
                    .slice(0, 2)
                    .toUpperCase()}
              </div>

              <div style={styles.accountIdentity}>
                <h3 style={styles.platformName}>
                  {account.platform_name}
                </h3>

                <div style={styles.accountName}>
                  {account.account_name}
                </div>

                {account.handle && (
                  <div style={styles.handle}>
                    {account.handle}
                  </div>
                )}
              </div>
            </div>

            {account.description && (
              <p style={styles.description}>
                {account.description}
              </p>
            )}

            {account.metrics.length > 0 && (
              <div style={styles.metricGrid}>
                {account.metrics.map((metric) => (
                  <div
                    key={
                      metric.metric_type +
                      ':' +
                      (metric.custom_metric_label ?? '')
                    }
                    style={styles.metricCard}
                  >
                    <div style={styles.metricValue}>
                      {formatMetric(metric.metric_value)}
                    </div>

                    <div style={styles.metricLabel}>
                      {metric.custom_metric_label ??
                        metricLabels[metric.metric_type]}
                    </div>

                    <div style={styles.provenance}>
                      {formatMetricSource(
                        metric.metric_source
                      )}
                    </div>

                    <div style={styles.updated}>
                      Updated{' '}
                      {new Date(
                        metric.recorded_at
                      ).toLocaleDateString(
                        undefined,
                        {
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric',
                        }
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {isSafeProfileUrl(account.profile_url) && (
              <a
                href={account.profile_url}
                target="_blank"
                rel="noopener noreferrer"
                style={styles.link}
              >
                View {account.platform_name} profile
                {' '}
                <span aria-hidden="true">
                  {'\u2197'}
                </span>
              </a>
            )}
          </article>
        ))}
      </div>

      <p style={styles.footer}>
        Audience measurements are identified by their
        source. Audiences across different platforms
        may overlap.
      </p>
    </section>
  );
}

const styles: Record<string, CSSProperties> = {
  container: {
    backgroundColor: '#ffffff',
    border: '1px solid #d3d8d0',
    borderRadius: 12,
    padding: 'clamp(18px, 3vw, 28px)',
    marginBottom: 24,
    color: '#18241e',
  },

  eyebrow: {
    fontSize: 10,
    fontWeight: 600,
    letterSpacing: 2,
    color: '#526258',
    marginBottom: 10,
  },

  heading: {
    fontSize: 24,
    fontWeight: 600,
    color: '#183e2e',
    margin: '0 0 8px',
  },

  description: {
    color: '#526258',
    fontSize: 14,
    lineHeight: 1.7,
    overflowWrap: 'anywhere',
    whiteSpace: 'pre-wrap',
  },

  grid: {
    display: 'grid',
    gridTemplateColumns:
      'repeat(auto-fit, minmax(min(100%, 260px), 1fr))',
    gap: 14,
    marginTop: 20,
  },

  accountCard: {
    border: '1px solid #d3d8d0',
    borderRadius: 10,
    padding: 18,
    minWidth: 0,
    display: 'flex',
    flexDirection: 'column',
    gap: 12,
  },

  accountHeader: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
  },

  platformIcon: {
    width: 46,
    height: 46,
    borderRadius: 12,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    backgroundColor: '#edf2ed',
    color: '#183e2e',
    fontSize: 16,
    fontWeight: 700,
  },

  accountIdentity: {
    minWidth: 0,
    flex: 1,
    overflowWrap: 'anywhere',
  },

  platformName: {
    color: '#183e2e',
    fontSize: 16,
    fontWeight: 600,
    margin: 0,
  },

  accountName: {
    color: '#18241e',
    fontSize: 13,
    fontWeight: 500,
    marginTop: 4,
  },

  handle: {
    color: '#526258',
    fontSize: 12,
    marginTop: 3,
  },

  metricGrid: {
    display: 'grid',
    gridTemplateColumns:
      'repeat(auto-fit, minmax(min(100%, 130px), 1fr))',
    gap: 10,
  },

  metricCard: {
    backgroundColor: '#f6f5ef',
    borderRadius: 8,
    padding: 14,
    minWidth: 0,
    overflowWrap: 'anywhere',
  },

  metricValue: {
    color: '#183e2e',
    fontSize: 28,
    fontWeight: 600,
    lineHeight: 1.3,
    fontVariantNumeric: 'tabular-nums',
  },

  metricLabel: {
    color: '#18241e',
    fontSize: 13,
    marginTop: 2,
  },

  provenance: {
    color: '#526258',
    fontSize: 11,
    marginTop: 10,
  },

  updated: {
    color: '#526258',
    fontSize: 11,
    marginTop: 4,
  },

  link: {
    color: '#183e2e',
    fontSize: 13,
    fontWeight: 600,
    textDecoration: 'underline',
    overflowWrap: 'anywhere',
    marginTop: 'auto',
    paddingTop: 6,
  },

  footer: {
    color: '#526258',
    fontSize: 12,
    lineHeight: 1.6,
    borderTop: '1px solid #d3d8d0',
    paddingTop: 16,
    marginTop: 20,
  },
};
