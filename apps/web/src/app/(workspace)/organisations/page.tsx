'use client';

import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';

import Link from 'next/link';
import { supabase } from '../../../lib/supabase';

import {
  captureOrganisationSession,
  getMyOrganisations,
  getMyOrganisation,
  registerOrganisation,
  type OrganisationSummary,
  type OrganisationDetails,
} from '../../../lib/organisations';

import {
  assertMutationSession,
  type MutationSession,
} from '../../../lib/sessionMutation';

import CampaignWorkspace from './CampaignWorkspace';
import styles from './organisations.module.css';

function accessLabel(org: OrganisationSummary) {
  if (org.status === 'archived') return 'Archived';
  if (org.verification_tier === 'none') {
    return 'Awaiting verification';
  }
  if (org.status !== 'published') {
    return 'Awaiting activation';
  }
  if (!org.commercially_eligible) {
    return 'Commercial access required';
  }
  return org.campaign_management_allowed
    ? 'Campaign access enabled'
    : 'Campaign management unavailable';
}

export default function OrganisationsPage() {
  const [items, setItems] =
    useState<OrganisationSummary[]>([]);

  const [selected, setSelected] =
    useState<OrganisationDetails | null>(null);

  const [registering, setRegistering] =
    useState(false);

  const [loading, setLoading] = useState(true);
  const [sessionReady, setSessionReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);

  const [concealed, setConcealed] = useState(true);
  const selectedRef = useRef<OrganisationDetails | null>(null);
  const generation = useRef(0);

  useEffect(() => {
    selectedRef.current = selected;
  }, [selected]);
  const sessionRef = useRef<MutationSession | null>(null);
  const mutationInProgress = useRef(false);

  useEffect(() => {
    let mounted = true;
    let timer: number | undefined;
    let observedUserId: string | null = null;

    function clearPrivateState() {
      sessionRef.current = null;
      selectedRef.current = null;
      setSessionReady(false);
      setItems([]);
      setSelected(null);
      setRegistering(false);
      setLoading(true);
      setError('');
    }

    function conceal() {
      generation.current += 1;
      sessionRef.current = null;
      setConcealed(true);
      window.clearTimeout(timer);
    }

    async function load() {
      if (!mounted || document.visibilityState !== 'visible') {
        return;
      }

      const current = ++generation.current;

      try {
        const session = await captureOrganisationSession();

        if (!mounted || current !== generation.current) return;

        if (
          observedUserId !== null &&
          observedUserId !== session.user.id
        ) {
          clearPrivateState();
        }

        observedUserId = session.user.id;

        const retained = selectedRef.current;
        const result = await getMyOrganisations(session);

        const membership = retained
          ? result.find(
              item => item.identity_id === retained.identity_id
            )
          : undefined;

        const refreshed = membership
          ? await getMyOrganisation(
              session, membership.identity_id
            )
          : null;

        await assertMutationSession(session);

        if (
          !mounted ||
          current !== generation.current ||
          document.visibilityState !== 'visible'
        ) return;

        selectedRef.current = refreshed;
        setSelected(refreshed);
        setItems(result);

        sessionRef.current = session;

        setSessionReady(true);
        setLoading(false);
        setError('');
        setConcealed(false);
      } catch {
        if (!mounted || current !== generation.current) return;

        clearPrivateState();
        setLoading(false);
        setConcealed(false);

        setError(
          'Unable to confirm organisation access. Please retry.'
        );
      }
    }

    function scheduleLoad() {
      window.clearTimeout(timer);

      if (document.visibilityState === 'visible') {
        timer = window.setTimeout(() => void load(), 50);
      }
    }

    const { data: { subscription } } =
      supabase.auth.onAuthStateChange((event, next) => {
        if (event === 'INITIAL_SESSION') return;

        const previous = sessionRef.current;

        if (
          event !== 'SIGNED_OUT' &&
          previous &&
          previous.user.id === next?.user.id &&
          previous.access_token === next?.access_token
        ) return;

        conceal();

        if (
          event === 'SIGNED_OUT' ||
          !next ||
          (
            observedUserId !== null &&
            observedUserId !== next.user.id
          )
        ) {
          clearPrivateState();
          observedUserId = next?.user.id ?? null;
        }

        scheduleLoad();
      });

    function onVisibility() {
      conceal();

      if (document.visibilityState === 'visible') {
        scheduleLoad();
      }
    }

    document.addEventListener(
      'visibilitychange', onVisibility
    );

    scheduleLoad();

    return () => {
      mounted = false;
      generation.current += 1;
      sessionRef.current = null;

      window.clearTimeout(timer);
      subscription.unsubscribe();

      document.removeEventListener(
        'visibilitychange', onVisibility
      );
    };
  }, [revision]);


  async function openOrganisation(id: string) {
    const session = sessionRef.current;

    if (!session || mutationInProgress.current) return;

    const current = ++generation.current;

    mutationInProgress.current = true;
    setBusy(true);
    setError('');
    setSelected(null);

    try {
      const result =
        await getMyOrganisation(session, id);

      if (
        current === generation.current &&
        document.visibilityState === 'visible'
      ) setSelected(result);
    } catch {
      if (current === generation.current) {
        setError('Unable to open this organisation.');
      }
    } finally {
      mutationInProgress.current = false;
      setBusy(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const session = sessionRef.current;

    if (!session || mutationInProgress.current) return;

    const current = ++generation.current;
    const form = new FormData(event.currentTarget);

    const value = (key: string) =>
      String(form.get(key) ?? '');

    mutationInProgress.current = true;
    setBusy(true);
    setError('');

    try {
      await assertMutationSession(session);

      await registerOrganisation(session, {
        displayName: value('displayName'),
        legalName: value('legalName'),
        handle: value('handle'),
        businessEmail: value('businessEmail'),
        countryCode: value('countryCode'),
        registrationNumber: value('registrationNumber'),
        website: value('website'),
        description: value('description'),
      });

      if (current !== generation.current) return;

      setRegistering(false);
      setSelected(null);
      setLoading(true);
      setRevision(old => old + 1);
    } catch (failure) {
      if (current === generation.current) {
        setError(
          failure instanceof Error
            ? failure.message
            : 'Unable to register organisation.'
        );
      }
    } finally {
      mutationInProgress.current = false;
      setBusy(false);
    }
  }

  return (
    <main className={styles.page}>
      {concealed && (
        <p role="status">Checking access...</p>
      )}
      <div
        inert={concealed}
        aria-hidden={concealed || undefined}
        style={{
          visibility: concealed ? 'hidden' : 'visible',
        }}
      >
      <header className={styles.header}>
        <div>
          <h1>My organisations</h1>
          <p>Manage your brands and campaigns.</p>
        </div>

        {!registering && !selected && !loading && sessionReady && (
          <button
            className={styles.primary}
            disabled={busy}
            onClick={() => {
              setError('');
              setRegistering(true);
            }}
          >
            + Register
          </button>
        )}
      </header>

      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}

      {loading ? (
        <p role="status">Loading organisations...</p>
      ) : !sessionReady ? (
        <div className={styles.actions}>
          <Link href="/login">Sign in</Link>
          <button
            className={styles.secondary}
            onClick={() => {
              setLoading(true);
              setRevision(old => old + 1);
            }}
          >
            Retry
          </button>
        </div>
      ) : registering ? (
        <form className={styles.form} onSubmit={submit}>
          <h2>Register an organisation</h2>

          <p>
            Your organisation must be verified and
            activated before creating campaigns.
          </p>

          <fieldset disabled={busy}>
            <label>
              Organisation name
              <input
                name="displayName"
                required
                maxLength={150}
                autoComplete="organization"
              />
            </label>

            <label>
              Registered legal name
              <input
                name="legalName"
                required
                maxLength={250}
              />
            </label>

            <label>
              Username
              <input
                name="handle"
                required
                minLength={3}
                maxLength={30}
                pattern="[a-z0-9_]{3,30}"
                placeholder="yourorganisation"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
              />
            </label>

            <label>
              Business email
              <input
                name="businessEmail"
                type="email"
                required
                maxLength={254}
              />
            </label>

            <label>
              Country code
              <input
                name="countryCode"
                required
                defaultValue="ZA"
                minLength={2}
                maxLength={2}
                pattern="[A-Za-z]{2}"
              />
            </label>

            <details className={styles.optional}>
              <summary>Additional business details</summary>

              <label>
                Registration number
                <input
                  name="registrationNumber"
                  maxLength={100}
                />
              </label>

              <label>
                Website
                <input
                  name="website"
                  type="url"
                  maxLength={2048}
                  placeholder="https://"
                />
              </label>

              <label>
                About your organisation
                <textarea
                  name="description"
                  maxLength={5000}
                  rows={4}
                />
              </label>
            </details>

            <div className={styles.actions}>
              <button
                type="button"
                className={styles.secondary}
                onClick={() => {
                  setRegistering(false);
                  setError('');
                }}
              >
                Cancel
              </button>

              <button
                type="submit"
                className={styles.primary}
              >
                {busy ? 'Registering...' : 'Register organisation'}
              </button>
            </div>
          </fieldset>
        </form>
      ) : selected ? (
        <section className={styles.workspace}>
          <button
            className={styles.back}
            disabled={busy}
            onClick={() => {
              selectedRef.current = null;
              setSelected(null);
            }}
          >
            Back to organisations
          </button>

          <div className={styles.identity}>
            <div className={styles.avatar}>
              {selected.display_name.slice(0, 2).toUpperCase()}
            </div>

            <div>
              <h2>{selected.display_name}</h2>
              <p>@{selected.handle}</p>
            </div>
          </div>

          <p className={styles.status}>
            {accessLabel(selected)}
          </p>

          <p>Membership: {selected.membership_role}</p>

          {selected.description && (
            <p>{selected.description}</p>
          )}

          {selected.campaign_management_allowed ? (
            <CampaignWorkspace
              key={selected.identity_id}
              organisationId={selected.identity_id}
            />
          ) : (
            <div className={styles.section}>
              <h3>Campaigns</h3>
              <p>
                Campaign management requires verification,
                activation and commercial access.
              </p>
            </div>
          )}
        </section>
      ) : (
        <section className={styles.directory}>
          {items.length === 0 && (
            <div className={styles.empty}>
              <h2>Build your organisation</h2>
              <p>
                Register your business to manage campaigns
                and accredit creator experience.
              </p>
            </div>
          )}

          {items.map(org => (
            <button
              key={org.identity_id}
              className={styles.organisation}
              disabled={busy}
              onClick={() => void openOrganisation(org.identity_id)}
            >
              <span className={styles.avatar}>
                {org.display_name.slice(0, 2).toUpperCase()}
              </span>

              <span className={styles.organisationInfo}>
                <strong>{org.display_name}</strong>
                <span>@{org.handle}</span>
                <small>{accessLabel(org)}</small>
              </span>

              <span aria-hidden="true">&rsaquo;</span>
            </button>
          ))}
        </section>
      )}
      </div>
    </main>
  );
}