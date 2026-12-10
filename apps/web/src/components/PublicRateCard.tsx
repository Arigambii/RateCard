'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
} from 'react';

import Link from 'next/link';

import { supabase } from '../lib/supabase';

import {
  getPublicRateCard,
  requestRateCardAccess,
  type PublicRateCardData,
} from '../lib/publicRateCard';

import {
  formatPrice,
  type PricingModel,
} from '../lib/rateCards';

import {
  errorMessage,
  isSafeProfileUrl,
} from '../lib/externalPlatforms';

type Props = {
  handle: string;
};

type ViewerState = {
  card: PublicRateCardData | null;
  authenticated: boolean;
  loading: boolean;
  failed: boolean;
};

const emptyState: ViewerState = {
  card: null,
  authenticated: false,
  loading: true,
  failed: false,
};

const REFRESH_INTERVAL = 30000;

export default function PublicRateCard({
  handle,
}: Props) {
  return (
    <CommercialProfile
      key={handle}
      handle={handle}
    />
  );
}

function CommercialProfile({
  handle,
}: Props) {
  const [state, setState] =
    useState<ViewerState>(emptyState);

  const [showRequest, setShowRequest] =
    useState(false);

  const [requestMessage, setRequestMessage] =
    useState('');

  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  const mounted = useRef(false);
  const requestSequence = useRef(0);
  const submitting = useRef(false);

  const refresh = useCallback(async () => {
    const sequence = ++requestSequence.current;

    try {
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();

      if (sessionError) throw sessionError;

      const card = await getPublicRateCard(handle);

      const {
        data: { session: currentSession },
        error: currentSessionError,
      } = await supabase.auth.getSession();

      if (currentSessionError) {
        throw currentSessionError;
      }

      if (
        !mounted.current ||
        sequence !== requestSequence.current
      ) {
        return;
      }

      // Never reuse a response after the authentication
      // context has changed during retrieval.

      if (
        session?.user.id !== currentSession?.user.id ||
        session?.access_token !== currentSession?.access_token
      ) {
        setState({
          ...emptyState,
          loading: false,
        });

        return;
      }

      setState({
        card,
        authenticated: Boolean(currentSession),
        loading: false,
        failed: false,
      });

      if (!card?.can_request_access) {
        setShowRequest(false);
      }

    } catch {
      if (
        !mounted.current ||
        sequence !== requestSequence.current
      ) {
        return;
      }

      // Fail closed instead of retaining restricted prices.

      setState({
        card: null,
        authenticated: false,
        loading: false,
        failed: true,
      });

      setShowRequest(false);
    }
  }, [handle]);

  useEffect(() => {
    mounted.current = true;

    let authTimer: number | undefined;

    const initialTimer = window.setTimeout(() => {
      if (mounted.current) {
        void refresh();
      }
    }, 0);

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(
      (event) => {
        if (event === 'INITIAL_SESSION') return;

        // Invalidate in-flight requests and remove
        // previous viewer data immediately.

        requestSequence.current += 1;

        setState({
          ...emptyState,
          loading: true,
        });

        setShowRequest(false);
        setRequestMessage('');
        setFeedback('');
        setError('');

        window.clearTimeout(authTimer);

        // Defer Supabase calls outside its auth callback.

        authTimer = window.setTimeout(() => {
          if (mounted.current) {
            void refresh();
          }
        }, 0);
      }
    );

    function onVisibilityChange() {
      if (document.visibilityState === 'visible') {
        void refresh();
      } else {
        requestSequence.current += 1;

        // Clear viewer-specific information while hidden.

        setState({
          ...emptyState,
          loading: true,
        });
      }
    }

    function onFocus() {
      if (document.visibilityState === 'visible') {
        void refresh();
      }
    }

    const interval = window.setInterval(
      () => {
        if (document.visibilityState === 'visible') {
          void refresh();
        }
      },
      REFRESH_INTERVAL
    );

    document.addEventListener(
      'visibilitychange',
      onVisibilityChange
    );

    window.addEventListener('focus', onFocus);

    return () => {
      mounted.current = false;
      requestSequence.current += 1;

      subscription.unsubscribe();

      window.clearTimeout(initialTimer);
      window.clearTimeout(authTimer);
      window.clearInterval(interval);

      document.removeEventListener(
        'visibilitychange',
        onVisibilityChange
      );

      window.removeEventListener('focus', onFocus);
    };
  }, [refresh]);

  async function submitRequest(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (
      submitting.current ||
      !state.authenticated ||
      !state.card?.can_request_access
    ) {
      return;
    }

    if (requestMessage.length > 1000) {
      setError('Your message cannot exceed 1000 characters.');
      return;
    }

    submitting.current = true;
    setSending(true);
    setError('');
    setFeedback('');

    try {
      await requestRateCardAccess(
        handle,
        requestMessage
      );

      if (!mounted.current) return;

      setShowRequest(false);
      setRequestMessage('');

      setFeedback(
        'Your pricing access request has been submitted.'
      );

      await refresh();

    } catch (failure) {
      if (mounted.current) {
        setError(errorMessage(failure));
      }
    } finally {
      submitting.current = false;

      if (mounted.current) {
        setSending(false);
      }
    }
  }

  if (state.loading) return null;

  if (state.failed) {
    return (
      <section style={styles.container}>
        <h2 style={styles.heading}>
          Services &amp; rate card
        </h2>

        <p style={styles.description}>
          Commercial information is temporarily unavailable.
        </p>

        <button
          type="button"
          style={styles.secondaryButton}
          onClick={() => void refresh()}
        >
          Try again
        </button>
      </section>
    );
  }

  const card = state.card;

  // No indication that an unpublished or private
  // rate card exists.

  if (!card) return null;

  function renderPrice(
    amount: string | null | undefined,
    model: PricingModel | undefined
  ) {
    if (!card?.pricing_access) {
      return (
        <span style={styles.lockedPrice}>
          Pricing on request
        </span>
      );
    }

    if (!model || !card.currency_code) {
      return (
        <span style={styles.lockedPrice}>
          Unavailable
        </span>
      );
    }

    return (
      <span style={styles.price}>
        {formatPrice(
          amount ?? null,
          model,
          card.currency_code
        )}
      </span>
    );
  }

  return (
    <section
      style={styles.container}
      aria-label="Services and rate card"
    >
      <div style={styles.hero}>
        <div style={styles.eyebrow}>
          COMMERCIAL PROFILE
        </div>

        <h2 style={styles.heroTitle}>
          {card.title}
        </h2>

        {card.introduction && (
          <p style={styles.heroDescription}>
            {card.introduction}
          </p>
        )}

        <div style={styles.heroStatus}>
          {card.visibility === 'public'
            ? 'Public pricing'
            : card.pricing_access
              ? 'Pricing access available'
              : 'Pricing available on request'}
        </div>
      </div>

      <h3 style={styles.heading}>
        Professional services
      </h3>

      <div style={styles.grid}>
        {card.services.map((service) => (
          <article
            key={service.service_id}
            style={styles.serviceCard}
          >
            <h4 style={styles.serviceTitle}>
              {service.name}
            </h4>

            <div style={styles.smallText}>
              {service.billing_unit}
            </div>

            {service.external_account && (
              <div style={styles.platform}>
                {service.external_account.platform_name}

                {service.external_account.handle && (
                  <>
                    {' / '}
                    {service.external_account.handle}
                  </>
                )}
              </div>
            )}

            {service.description && (
              <p style={styles.description}>
                {service.description}
              </p>
            )}

            {service.estimated_delivery_days !== null && (
              <p style={styles.smallText}>
                Estimated delivery:{' '}
                {service.estimated_delivery_days} days
              </p>
            )}

            <div style={styles.priceRow}>
              {renderPrice(
                service.amount,
                service.pricing_model
              )}
            </div>

            {card.pricing_access &&
              service.commercial_terms && (
                <p style={styles.terms}>
                  {service.commercial_terms}
                </p>
              )}

            {service.external_account &&
              isSafeProfileUrl(
                service.external_account.profile_url
              ) && (
                <a
                  href={service.external_account.profile_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={styles.link}
                >
                  View external profile
                </a>
              )}
          </article>
        ))}
      </div>

      {card.packages.length > 0 && (
        <>
          <h3 style={styles.heading}>
            Commercial packages
          </h3>

          <div style={styles.grid}>
            {card.packages.map((item) => (
              <article
                key={item.package_id}
                style={styles.packageCard}
              >
                <h4 style={styles.serviceTitle}>
                  {item.name}
                </h4>

                {item.description && (
                  <p style={styles.description}>
                    {item.description}
                  </p>
                )}

                <div style={styles.deliverables}>
                  {item.items.map((entry) => (
                    <div
                      key={entry.service_id}
                      style={styles.deliverable}
                    >
                      <span style={styles.quantity}>
                        {entry.quantity} x
                      </span>

                      <div>
                        <div>{entry.service_name}</div>

                        {card.pricing_access &&
                          entry.notes && (
                            <div style={styles.smallText}>
                              {entry.notes}
                            </div>
                          )}
                      </div>
                    </div>
                  ))}
                </div>

                <div style={styles.priceRow}>
                  {renderPrice(
                    item.amount,
                    item.pricing_model
                  )}
                </div>

                {card.pricing_access &&
                  item.commercial_terms && (
                    <p style={styles.terms}>
                      {item.commercial_terms}
                    </p>
                  )}
              </article>
            ))}
          </div>
        </>
      )}

      {card.pricing_access &&
        card.commercial_terms && (
          <div style={styles.notice}>
            <h3 style={styles.serviceTitle}>
              Commercial terms
            </h3>

            <p style={styles.description}>
              {card.commercial_terms}
            </p>
          </div>
        )}

      {!card.pricing_access && (
        <div style={styles.requestPanel}>
          <h3 style={styles.heading}>
            Request pricing access
          </h3>

          <p style={styles.description}>
            This professional shares their pricing
            with approved RateCard accounts.
          </p>

          {feedback && (
            <p
              role="status"
              style={styles.success}
            >
              {feedback}
            </p>
          )}

          {error && (
            <p
              role="alert"
              style={styles.error}
            >
              {error}
            </p>
          )}

          {card.request_pending ? (
            <div style={styles.notice}>
              Your request is awaiting approval.
              You can manage it in your Requested cards workspace.
            </div>
          ) : !state.authenticated ? (
            <div style={styles.actions}>
              <Link
                href="/login"
                style={styles.primaryButton}
              >
                Sign in to request access
              </Link>

              <Link
                href="/register"
                style={styles.secondaryButton}
              >
                Create an account
              </Link>
            </div>
          ) : card.can_request_access ? (
            <>
              {!showRequest ? (
                <button
                  type="button"
                  style={styles.primaryButton}
                  onClick={() => setShowRequest(true)}
                  disabled={sending}
                >
                  Request pricing access
                </button>
              ) : (
                <form onSubmit={submitRequest}>
                  <label style={styles.label}>
                    Introduce yourself

                    <textarea
                      style={styles.input}
                      value={requestMessage}
                      maxLength={1000}
                      disabled={sending}
                      onChange={(event) =>
                        setRequestMessage(event.target.value)
                      }
                      placeholder="Tell this professional about your proposed collaboration."
                    />
                  </label>

                  <p style={styles.smallText}>
                    {requestMessage.length}/1000 characters
                  </p>

                  <div style={styles.actions}>
                    <button
                      type="submit"
                      style={styles.primaryButton}
                      disabled={sending}
                    >
                      {sending
                        ? 'Submitting...'
                        : 'Send access request'}
                    </button>

                    <button
                      type="button"
                      style={styles.secondaryButton}
                      disabled={sending}
                      onClick={() => {
                        setShowRequest(false);
                        setError('');
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}
            </>
          ) : (
            <p style={styles.smallText}>
              Access requests are currently unavailable.
            </p>
          )}

          <button
            type="button"
            style={styles.secondaryButton}
            disabled={sending}
            onClick={() => void refresh()}
          >
            Refresh access status
          </button>
        </div>
      )}

      {state.authenticated && (
        <Link
          href="/rate-card"
          style={styles.link}
        >
          Manage my commercial requests
        </Link>
      )}

      <p style={styles.footer}>
        Commercial rates are indicative and subject to
        the final agreed scope and terms of a collaboration.
      </p>
    </section>
  );
}

const styles: Record<string, CSSProperties> = {
  container: {
    backgroundColor: '#ffffff',
    border: '1px solid #d3d8d0',
    borderRadius: 16,
    padding: 'clamp(16px, 3vw, 28px)',
    marginBottom: 24,
    color: '#18241e',
    overflowWrap: 'anywhere',
  },

  hero: {
    backgroundColor: '#183e2e',
    color: '#ffffff',
    padding: 'clamp(22px, 4vw, 34px)',
    borderRadius: 18,
    marginBottom: 28,
  },

  eyebrow: {
    color: '#dce7df',
    fontSize: 10,
    fontWeight: 600,
    letterSpacing: 2,
  },

  heroTitle: {
    fontSize: 'clamp(26px, 4vw, 38px)',
    fontWeight: 600,
    margin: '16px 0 10px',
    letterSpacing: '-1px',
  },

  heroDescription: {
    fontSize: 14,
    color: '#dce7df',
    lineHeight: 1.7,
    whiteSpace: 'pre-wrap',
  },

  heroStatus: {
    borderTop: '1px solid #527261',
    paddingTop: 16,
    marginTop: 20,
    fontSize: 12,
    color: '#dce7df',
  },

  heading: {
    fontSize: 21,
    fontWeight: 600,
    color: '#183e2e',
    margin: '20px 0 14px',
  },

  grid: {
    display: 'grid',
    gridTemplateColumns:
      'repeat(auto-fit, minmax(min(100%, 250px), 1fr))',
    gap: 14,
  },

  serviceCard: {
    border: '1px solid #d3d8d0',
    borderRadius: 12,
    padding: 18,
    minWidth: 0,
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
  },

  packageCard: {
    border: '1px solid #d3d8d0',
    borderRadius: 14,
    padding: 20,
    backgroundColor: '#f6f5ef',
    minWidth: 0,
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
  },

  serviceTitle: {
    color: '#183e2e',
    fontWeight: 600,
    fontSize: 17,
    margin: 0,
  },

  smallText: {
    color: '#526258',
    fontSize: 12,
    lineHeight: 1.6,
  },

  description: {
    color: '#526258',
    fontSize: 14,
    lineHeight: 1.7,
    whiteSpace: 'pre-wrap',
    margin: '6px 0',
  },

  platform: {
    fontSize: 12,
    color: '#183e2e',
    backgroundColor: '#edf2ed',
    padding: '6px 9px',
    borderRadius: 6,
    alignSelf: 'flex-start',
  },

  priceRow: {
    borderTop: '1px solid #d3d8d0',
    paddingTop: 14,
    marginTop: 'auto',
  },

  price: {
    fontSize: 25,
    fontWeight: 600,
    fontVariantNumeric: 'tabular-nums',
    color: '#183e2e',
  },

  lockedPrice: {
    color: '#526258',
    fontSize: 13,
    fontWeight: 500,
  },

  deliverables: {
    display: 'grid',
    gap: 10,
    margin: '12px 0',
  },

  deliverable: {
    display: 'flex',
    gap: 12,
    alignItems: 'flex-start',
    fontSize: 13,
    color: '#18241e',
  },

  quantity: {
    fontWeight: 600,
    color: '#183e2e',
    whiteSpace: 'nowrap',
  },

  terms: {
    fontSize: 12,
    color: '#526258',
    lineHeight: 1.7,
    whiteSpace: 'pre-wrap',
  },

  notice: {
    backgroundColor: '#edf2ed',
    padding: 16,
    borderRadius: 10,
    fontSize: 13,
    lineHeight: 1.7,
    marginTop: 18,
  },

  requestPanel: {
    border: '1px solid #d3d8d0',
    backgroundColor: '#f6f5ef',
    padding: 20,
    borderRadius: 12,
    marginTop: 24,
  },

  label: {
    fontSize: 13,
    fontWeight: 500,
    display: 'grid',
    gap: 10,
    marginTop: 16,
  },

  input: {
    width: '100%',
    minHeight: 110,
    boxSizing: 'border-box',
    padding: 12,
    borderRadius: 9,
    border: '1px solid #d3d8d0',
    backgroundColor: '#ffffff',
    fontFamily: 'inherit',
    fontSize: 14,
    color: '#18241e',
    resize: 'vertical',
  },

  actions: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 16,
  },

  primaryButton: {
    display: 'inline-block',
    border: '1px solid #183e2e',
    backgroundColor: '#183e2e',
    color: '#ffffff',
    borderRadius: 9,
    padding: '12px 16px',
    minHeight: 42,
    fontSize: 13,
    fontWeight: 600,
    cursor: 'pointer',
    textDecoration: 'none',
    marginTop: 10,
  },

  secondaryButton: {
    display: 'inline-block',
    border: '1px solid #d3d8d0',
    backgroundColor: '#ffffff',
    color: '#183e2e',
    borderRadius: 9,
    padding: '12px 16px',
    minHeight: 42,
    fontSize: 13,
    cursor: 'pointer',
    textDecoration: 'none',
    marginTop: 10,
  },

  link: {
    display: 'inline-block',
    color: '#183e2e',
    fontSize: 13,
    fontWeight: 600,
    textDecoration: 'underline',
    marginTop: 12,
  },

  error: {
    color: '#a63232',
    backgroundColor: '#fef2f2',
    padding: 12,
    borderRadius: 8,
    fontSize: 13,
  },

  success: {
    color: '#183e2e',
    backgroundColor: '#edf2ed',
    padding: 12,
    borderRadius: 8,
    fontSize: 13,
  },

  footer: {
    borderTop: '1px solid #d3d8d0',
    paddingTop: 16,
    marginTop: 24,
    fontSize: 12,
    color: '#526258',
    lineHeight: 1.7,
  },
};
