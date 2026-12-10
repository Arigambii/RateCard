'use client';

import ReportLink from './ReportLink';


import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';

import Link from 'next/link';
import { supabase } from '../lib/supabase';

import {
  kinds,
  PAGE_SIZE,
  assertViewer,
  getOpportunities,
  publishOpportunity,
  expressInterest,
  getInterests,
  manageInterest,
  closeOpportunity,
  budgetLabel,
  opportunityError,
  type Opportunity,
  type OpportunityKind,
  type OpportunityView,
  type Compensation,
  type Interest,
} from '../lib/opportunities';

import styles from './Opportunities.module.css';

const views: {
  value: OpportunityView;
  label: string;
}[] = [
  { value: 'explore', label: 'Explore' },
  { value: 'mine', label: 'My opportunities' },
  { value: 'interested', label: 'My interests' },
];

export default function Opportunities() {
  const [viewer, setViewer] =
    useState<string | null>(null);

  const [ready, setReady] = useState(false);

  useEffect(() => {
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        setViewer(session?.user.id ?? null);
        setReady(true);
      }
    );

    return () => subscription.unsubscribe();
  }, []);

  if (!ready) {
    return <p className={styles.empty}>Loading...</p>;
  }

  if (!viewer) {
    return (
      <p className={styles.empty}>
        <Link href="/login">
          Sign in to explore opportunities.
        </Link>
      </p>
    );
  }

  return (
    <OpportunityWorkspace
      key={viewer}
      viewer={viewer}
    />
  );
}

function OpportunityWorkspace({
  viewer,
}: {
  viewer: string;
}) {
  const [view, setView] =
    useState<OpportunityView>('explore');

  const [query, setQuery] = useState('');

  const [kind, setKind] =
    useState<OpportunityKind | ''>('');

  const [items, setItems] =
    useState<Opportunity[]>([]);

  const [offset, setOffset] = useState(0);
  const [revision, setRevision] = useState(0);
  const [publishing, setPublishing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    let generation = 0;

    async function load() {
      const current = ++generation;

      try {
        await assertViewer(viewer);

        const result = await getOpportunities(
          view,
          query,
          kind,
          offset
        );

        await assertViewer(viewer);

        if (
          !active ||
          generation !== current
        ) return;

        setItems(result);
        setError('');

      } catch (failure) {
        if (
          active &&
          generation === current
        ) {
          setItems([]);
          setError(opportunityError(failure));
        }
      } finally {
        if (
          active &&
          generation === current
        ) {
          setLoading(false);
        }
      }
    }

    const timer = window.setTimeout(() => {
      if (document.visibilityState === 'visible') {
        setLoading(true);
        void load();
      }
    }, 250);

    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void load();
      }
    }, 30000);

    function visibilityChanged() {
      generation += 1;

      if (document.visibilityState === 'hidden') {
        setItems([]);
      } else {
        setLoading(true);
        void load();
      }
    }

    document.addEventListener(
      'visibilitychange',
      visibilityChanged
    );

    return () => {
      active = false;
      generation += 1;

      window.clearTimeout(timer);
      window.clearInterval(interval);

      document.removeEventListener(
        'visibilitychange',
        visibilityChanged
      );
    };
  }, [viewer, view, query, kind, offset, revision]);

  function refresh() {
    setRevision((old) => old + 1);
  }

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div>
          <h1>Opportunities</h1>
          <p>Find work. Find people. Create together.</p>
        </div>

        <button
          type="button"
          className={styles.primary}
          onClick={() =>
            setPublishing((old) => !old)
          }
        >
          {publishing ? 'Cancel' : '+ Publish'}
        </button>
      </header>

      {publishing && (
        <PublishOpportunity
          viewer={viewer}
          onComplete={() => {
            setPublishing(false);
            setView('mine');
            setOffset(0);
            setQuery('');
            setKind('');
            refresh();
          }}
        />
      )}

      <div className={styles.filters}>
        <input
          type="search"
          aria-label="Search opportunities"
          placeholder="Search opportunities..."
          value={query}
          maxLength={100}
          onChange={(event) => {
            setItems([]);
            setOffset(0);
            setLoading(true);
            setQuery(event.target.value);
          }}
        />

        <select
          aria-label="Opportunity type"
          value={kind}
          onChange={(event) => {
            setItems([]);
            setOffset(0);
            setLoading(true);
            setKind(
              event.target.value as OpportunityKind | ''
            );
          }}
        >
          <option value="">All types</option>

          {Object.entries(kinds).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>

      <nav className={styles.tabs}>
        {views.map((item) => (
          <button
            type="button"
            key={item.value}
            aria-pressed={view === item.value}
            className={
              view === item.value
                ? styles.activeTab
                : styles.tab
            }
            onClick={() => {
              if (view === item.value) return;

              setItems([]);
              setOffset(0);
              setLoading(true);
              setView(item.value);
            }}
          >
            {item.label}
          </button>
        ))}
      </nav>

      {loading && (
        <p className={styles.empty} role="status">
          Finding opportunities...
        </p>
      )}

      {error && (
        <div className={styles.empty}>
          <p role="alert">{error}</p>
          <button
            className={styles.secondary}
            onClick={refresh}
          >
            Retry
          </button>
        </div>
      )}

      {!loading && !error && items.length === 0 && (
        <div className={styles.empty}>
          <h2>
            {view === 'mine'
              ? 'Create your next opportunity.'
              : view === 'interested'
                ? 'Your interests will appear here.'
                : 'New possibilities are on the way.'}
          </h2>

          <p>
            {view === 'mine'
              ? 'Find the right professionals for your next project.'
              : 'Explore work and creative collaborations.'}
          </p>
        </div>
      )}

      {items.map((item) => (
        <OpportunityCard
          key={item.id}
          viewer={viewer}
          item={item}
          onChanged={refresh}
        />
      ))}

      {!loading &&
        (offset > 0 || items.length === PAGE_SIZE) && (
          <div className={styles.pagination}>
            <button
              className={styles.secondary}
              disabled={offset === 0}
              onClick={() => {
                setItems([]);
                setLoading(true);
                setOffset((old) =>
                  Math.max(0, old - PAGE_SIZE)
                );
              }}
            >
              Previous
            </button>

            <button
              className={styles.secondary}
              disabled={
                items.length < PAGE_SIZE ||
                offset + PAGE_SIZE > 10000
              }
              onClick={() => {
                setItems([]);
                setLoading(true);
                setOffset((old) => old + PAGE_SIZE);
              }}
            >
              Next
            </button>
          </div>
        )}
    </main>
  );
}

function PublishOpportunity({
  viewer,
  onComplete,
}: {
  viewer: string;
  onComplete: () => void;
}) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [profession, setProfession] = useState('');

  const [kind, setKind] =
    useState<OpportunityKind>('collaboration');

  const [compensation, setCompensation] =
    useState<Compensation>('negotiable');

  const [location, setLocation] = useState('');
  const [remote, setRemote] = useState(false);
  const [currency, setCurrency] = useState('ZAR');
  const [minimum, setMinimum] = useState('');
  const [maximum, setMaximum] = useState('');
  const [closingDate, setClosingDate] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const operation = useRef(false);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  async function submit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (operation.current) return;

    operation.current = true;
    setBusy(true);
    setError('');

    try {
      await assertViewer(viewer);

      if (
        title.trim().length < 3 ||
        description.trim().length < 10 ||
        profession.trim().length < 2
      ) {
        throw new Error(
          'Complete the title, profession and description.'
        );
      }

      const budgetMin =
        compensation !== 'unpaid' && minimum !== ''
          ? Number(minimum)
          : null;

      const budgetMax =
        compensation !== 'unpaid' && maximum !== ''
          ? Number(maximum)
          : null;

      if (
        (budgetMin !== null &&
          (!Number.isFinite(budgetMin) || budgetMin < 0))
        ||
        (budgetMax !== null &&
          (!Number.isFinite(budgetMax) || budgetMax < 0))
        ||
        (budgetMin !== null &&
          budgetMax !== null &&
          budgetMax < budgetMin)
      ) {
        throw new Error('Enter a valid budget range.');
      }

      const hasBudget =
        budgetMin !== null || budgetMax !== null;

      if (!mounted.current) return;

      await publishOpportunity({
        title,
        description,
        profession,
        kind,
        compensation,
        location,
        remote,
        currency: hasBudget ? currency : null,
        budgetMin,
        budgetMax,
        closesAt: closingDate
          ? new Date(closingDate).toISOString()
          : null,
      });

      await assertViewer(viewer);

      if (mounted.current) onComplete();

    } catch (failure) {
      if (mounted.current) {
        setError(opportunityError(failure));
      }
    } finally {
      operation.current = false;

      if (mounted.current) setBusy(false);
    }
  }

  return (
    <form
      className={styles.publishForm}
      onSubmit={(event) => void submit(event)}
    >
      <h2>What are you looking for?</h2>

      <fieldset disabled={busy}>
        <label>
          Opportunity title
          <input
            required
            minLength={3}
            maxLength={120}
            placeholder="e.g. Vocalist for an electronic music project"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>

        <label>
          Professional required
          <input
            required
            minLength={2}
            maxLength={120}
            placeholder="e.g. Vocalist, Photographer, Content creator"
            value={profession}
            onChange={(e) =>
              setProfession(e.target.value)
            }
          />
        </label>

        <label>
          Describe the opportunity
          <textarea
            required
            rows={5}
            minLength={10}
            maxLength={5000}
            value={description}
            onChange={(e) =>
              setDescription(e.target.value)
            }
          />
        </label>

        <div className={styles.formGrid}>
          <label>
            Opportunity type
            <select
              value={kind}
              onChange={(e) =>
                setKind(e.target.value as OpportunityKind)
              }
            >
              {Object.entries(kinds).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>

          <label>
            Compensation
            <select
              value={compensation}
              onChange={(e) =>
                setCompensation(
                  e.target.value as Compensation
                )
              }
            >
              <option value="paid">Paid</option>
              <option value="unpaid">Unpaid</option>
              <option value="negotiable">
                To be discussed
              </option>
            </select>
          </label>
        </div>

        <label>
          Location
          <input
            maxLength={120}
            value={location}
            placeholder="City or region"
            onChange={(e) =>
              setLocation(e.target.value)
            }
          />
        </label>

        <label className={styles.check}>
          <input
            type="checkbox"
            checked={remote}
            onChange={(e) => setRemote(e.target.checked)}
          />
          Remote participation available
        </label>

        {compensation !== 'unpaid' && (
          <div className={styles.formGrid}>
            <label>
              Currency
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
              >
                {[
                  'ZAR', 'USD', 'EUR', 'GBP',
                  'AUD', 'CAD', 'NGN', 'KES',
                  'INR', 'AED',
                ].map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>

            <label>
              Minimum budget
              <input
                type="number"
                min="0"
                step="0.01"
                value={minimum}
                onChange={(e) => setMinimum(e.target.value)}
              />
            </label>

            <label>
              Maximum budget
              <input
                type="number"
                min="0"
                step="0.01"
                value={maximum}
                onChange={(e) => setMaximum(e.target.value)}
              />
            </label>
          </div>
        )}

        <label>
          Closing date and time (optional)
          <input
            type="datetime-local"
            value={closingDate}
            onChange={(e) => setClosingDate(e.target.value)}
          />
        </label>

        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}

        <button
          className={styles.primary}
          type="submit"
          disabled={busy}
        >
          {busy ? 'Publishing...' : 'Publish opportunity'}
        </button>
      </fieldset>
    </form>
  );
}

function OpportunityCard({
  viewer,
  item,
  onChanged,
}: {
  viewer: string;
  item: Opportunity;
  onChanged: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [message, setMessage] = useState('');
  const [showApplicants, setShowApplicants] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const operation = useRef(false);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  async function act(
    action: () => Promise<unknown>
  ) {
    if (operation.current) return;

    operation.current = true;
    setBusy(true);
    setError('');

    try {
      await assertViewer(viewer);

      if (!mounted.current) return;

      await action();

      await assertViewer(viewer);

      if (mounted.current) {
        setExpanded(false);
        setMessage('');
        onChanged();
      }

    } catch (failure) {
      if (mounted.current) {
        setError(opportunityError(failure));
      }
    } finally {
      operation.current = false;

      if (mounted.current) setBusy(false);
    }
  }

  const interest = item.viewer_interest_status;

  return (
    <article className={styles.opportunity}>
      <Link
        className={styles.author}
        href={`/u/${encodeURIComponent(item.author_handle)}`}
      >
        <span className={styles.avatar}>
          {item.author_name.trim().charAt(0).toUpperCase()}
        </span>

        <div>
          <strong>{item.author_name}</strong>

          <small>
            @{item.author_handle}
            {' / '}
            {new Date(item.created_at).toLocaleDateString()}
          </small>
        </div>
      </Link>

      <h2>{item.title}</h2>

      <div className={styles.meta}>
        <strong>{kinds[item.kind]}</strong>

        <span>{item.profession}</span>

        {item.location && (
          <span>{item.location}</span>
        )}

        {item.remote && <span>Remote</span>}

        {!item.is_open && (
          <span>
            {item.restricted ? 'Restricted' : 'Closed'}
          </span>
        )}
      </div>

      <p className={styles.description}>
        {item.description}
      </p>

      {!item.is_owner && (
        <ReportLink
          type="opportunity"
          id={item.id}
        />
      )}

      {item.closes_at && (
        <p className={styles.deadline}>
          Closes {new Date(item.closes_at).toLocaleString()}
        </p>
      )}

      <div className={styles.footer}>
        <strong className={styles.budget}>
          {budgetLabel(item)}
        </strong>

        {item.is_owner ? (
          <div className={styles.actions}>
            {!item.restricted && (
              <button
                className={styles.secondary}
                onClick={() =>
                  setShowApplicants((old) => !old)
                }
              >
                {showApplicants
                  ? 'Hide interests'
                  : `Interests (${item.interest_count ?? 0})`}
              </button>
            )}

            {item.status === 'open' && (
              <button
                className={styles.secondary}
                disabled={busy}
                onClick={() => {
                  if (window.confirm('Close this opportunity?')) {
                    void act(() => closeOpportunity(item));
                  }
                }}
              >
                Close
              </button>
            )}
          </div>
        ) : interest ? (
          <div className={styles.actions}>
            <span className={styles.interestStatus}>
              {interest === 'pending'
                ? 'Interest sent'
                : interest}
            </span>

            {(
              interest === 'pending' ||
              interest === 'shortlisted'
            ) &&
              item.viewer_interest_id &&
              item.viewer_interest_version !== null && (
                <button
                  className={styles.secondary}
                  disabled={busy}
                  onClick={() => {
                    if (
                      window.confirm('Withdraw your interest?')
                    ) {
                      void act(() =>
                        manageInterest(
                          item.viewer_interest_id!,
                          item.viewer_interest_version!,
                          'withdraw'
                        )
                      );
                    }
                  }}
                >
                  Withdraw
                </button>
              )}
          </div>
        ) : item.is_open && (
          <button
            className={styles.primary}
            disabled={busy}
            onClick={() => setExpanded((old) => !old)}
          >
            {expanded ? 'Cancel' : "I'm interested"}
          </button>
        )}
      </div>

      {expanded && item.is_open && !interest && (
        <form
          className={styles.introduction}
          onSubmit={(event) => {
            event.preventDefault();

            void act(() =>
              expressInterest(item.id, message)
            );
          }}
        >
          <p>
            Your professional profile will be available
            to the opportunity owner.
          </p>

          <textarea
            aria-label="Optional introduction"
            placeholder="Introduce yourself (optional)..."
            rows={3}
            maxLength={2000}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
          />

          <button
            className={styles.primary}
            disabled={busy}
            type="submit"
          >
            {busy ? 'Sending...' : 'Send interest'}
          </button>
        </form>
      )}

      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}

      {showApplicants && item.is_owner && !item.restricted && (
        <InterestedProfessionals
          viewer={viewer}
          opportunityId={item.id}
          onChanged={onChanged}
        />
      )}
    </article>
  );
}

function InterestedProfessionals({
  viewer,
  opportunityId,
  onChanged,
}: {
  viewer: string;
  opportunityId: string;
  onChanged: () => void;
}) {
  const [items, setItems] = useState<Interest[]>([]);
  const [offset, setOffset] = useState(0);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const operation = useRef(false);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    let generation = 0;

    async function load() {
      const current = ++generation;

      try {
        await assertViewer(viewer);

        const result = await getInterests(
          opportunityId,
          offset
        );

        await assertViewer(viewer);

        if (active && current === generation) {
          setItems(result);
          setError('');
        }

      } catch (failure) {
        if (active && current === generation) {
          setItems([]);
          setError(opportunityError(failure));
        }
      } finally {
        if (active && current === generation) {
          setLoading(false);
        }
      }
    }

    const timer = window.setTimeout(() => {
      setLoading(true);
      void load();
    }, 0);

    const interval = window.setInterval(() => {
      if (
        document.visibilityState === 'visible' &&
        !operation.current
      ) {
        void load();
      }
    }, 15000);

    function visibilityChanged() {
      generation += 1;

      if (document.visibilityState === 'hidden') {
        setItems([]);
      } else {
        void load();
      }
    }

    document.addEventListener(
      'visibilitychange',
      visibilityChanged
    );

    return () => {
      active = false;
      generation += 1;

      window.clearTimeout(timer);
      window.clearInterval(interval);

      document.removeEventListener(
        'visibilitychange',
        visibilityChanged
      );
    };
  }, [viewer, opportunityId, offset, revision]);

  async function respond(
    item: Interest,
    action: 'shortlist' | 'decline'
  ) {
    if (operation.current) return;

    operation.current = true;
    setBusy(true);
    setError('');

    try {
      await assertViewer(viewer);

      if (!mounted.current) return;

      await manageInterest(
        item.id,
        item.version,
        action
      );

      await assertViewer(viewer);

      if (mounted.current) {
        setRevision((old) => old + 1);
        onChanged();
      }

    } catch (failure) {
      if (mounted.current) {
        setError(opportunityError(failure));
      }
    } finally {
      operation.current = false;

      if (mounted.current) setBusy(false);
    }
  }

  return (
    <section className={styles.applicants}>
      <h3>Interested professionals</h3>

      {loading && <p>Loading...</p>}

      {!loading && !error && items.length === 0 && (
        <p>No professionals have expressed interest.</p>
      )}

      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}

      {items.map((item) => (
        <div key={item.id} className={styles.applicant}>
          <Link
            className={styles.profileLink}
            href={`/u/${encodeURIComponent(item.handle)}`}
          >
            {item.display_name}
          </Link>

          {item.headline && <small>{item.headline}</small>}

          {item.message && (
            <p className={styles.description}>
              {item.message}
            </p>
          )}

          <span className={styles.interestStatus}>
            {item.status}
          </span>

          <div className={styles.actions}>
            {item.status === 'pending' && (
              <button
                className={styles.primary}
                disabled={busy}
                onClick={() =>
                  void respond(item, 'shortlist')
                }
              >
                Shortlist
              </button>
            )}

            {(
              item.status === 'pending' ||
              item.status === 'shortlisted'
            ) && (
              <button
                className={styles.secondary}
                disabled={busy}
                onClick={() => {
                  if (
                    window.confirm('Decline this interest?')
                  ) {
                    void respond(item, 'decline');
                  }
                }}
              >
                Decline
              </button>
            )}

            <Link
              className={styles.secondary}
              href={`/u/${encodeURIComponent(item.handle)}`}
            >
              View profile
            </Link>

            {item.status !== 'declined' && (
              <Link
                className={styles.secondary}
                href={`/messages?to=${encodeURIComponent(item.handle)}`}
              >
                Message
              </Link>
            )}
          </div>
        </div>
      ))}

      {(offset > 0 || items.length === 30) && (
        <div className={styles.pagination}>
          <button
            className={styles.secondary}
            disabled={offset === 0 || busy}
            onClick={() =>
              setOffset((old) => Math.max(0, old - 30))
            }
          >
            Previous
          </button>

          <button
            className={styles.secondary}
            disabled={
              items.length < 30 ||
              busy ||
              offset + 30 > 10000
            }
            onClick={() => setOffset((old) => old + 30)}
          >
            Next
          </button>
        </div>
      )}
    </section>
  );
}
