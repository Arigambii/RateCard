'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';

import { supabase } from '../../../lib/supabase';

import {
  assertMutationSession,
  sessionMutation,
  type MutationSession,
} from '../../../lib/sessionMutation';

import {
  claimCampaign,
  getMyCampaignClaims,
  withdrawCampaignClaim,
  type CampaignParticipation,
  type ParticipationPage,
} from '../../../lib/campaignParticipation';

import {
  getMyManualCampaigns,
  getManualCampaignPlatforms,
  createManualCampaign,
  updateManualCampaign,
  archiveManualCampaign,
  type ManualCampaign,
  type ManualCampaignPage,
  type ManualCampaignInput,
  type CampaignPlatform,
} from '../../../lib/manualCampaigns';

import ManualCampaignEditor from './ManualCampaignEditor';
import CreatorCampaignGallery from './CreatorCampaignGallery';

import styles from './portfolio.module.css';

const PAGE_SIZE = 20;

const EMPTY_FORM = {
  reference: '',
  creatorRole: '',
  contributionDescription: '',
};

const PLATFORM_NAMES: Record<string, string> = {
  instagram: 'Instagram',
  tiktok: 'TikTok',
  youtube: 'YouTube',
  facebook: 'Facebook',
  x: 'X',
  linkedin: 'LinkedIn',
  threads: 'Threads',
  twitch: 'Twitch',
  spotify: 'Spotify',
  soundcloud: 'SoundCloud',
  apple_music: 'Apple Music',
  github: 'GitHub',
  behance: 'Behance',
  dribbble: 'Dribbble',
  pinterest: 'Pinterest',
  snapchat: 'Snapchat',
  discord: 'Discord',
  telegram: 'Telegram',
  substack: 'Substack',
  patreon: 'Patreon',
  website: 'Website',
};

function statusLabel(item: CampaignParticipation): string {
  switch (item.status) {
    case 'pending':
      return 'Awaiting accreditation';

    case 'accredited':
      return item.accreditation_valid
        ? 'Accredited'
        : 'Accreditation unavailable';

    case 'declined':
      return 'Request declined';

    case 'revoked':
      return 'Accreditation revoked';

    case 'withdrawn':
      return 'Request withdrawn';
  }
}

function readableError(error: unknown): string {
  const message =
    error instanceof Error
      ? error.message
      : '';

  if (/session changed/i.test(message)) {
    return 'Your session changed. Please try again.';
  }

  if (/duplicate|already.*claim|already.*participat/i.test(message)) {
    return 'You already have a request for this campaign.';
  }

  if (/eligible creator profile/i.test(message)) {
    return 'An active, published and unrestricted creator profile is required.';
  }

  if (/reference/i.test(message)) {
    return 'Check your campaign reference and try again.';
  }

  if (/version|concurrent|stale/i.test(message)) {
    return 'This campaign changed. Review its latest status.';
  }

  return 'Unable to complete the request. Please try again.';
}

async function captureSession(): Promise<MutationSession> {
  const { data, error } = await supabase.auth.getSession();

  if (error || !data.session) {
    throw new Error('Session unavailable.');
  }

  const session: MutationSession = {
    user: {
      id: data.session.user.id,
    },
    access_token: data.session.access_token,
  };

  await assertMutationSession(session);

  return session;
}

export default function CreatorCampaignWorkspace({
  onCountChange,
}: {
  onCountChange?: () => void;
} = {}) {
  const [page, setPage] =
    useState<ParticipationPage | null>(null);

  const [form, setForm] = useState({ ...EMPTY_FORM });
  const [showForm, setShowForm] = useState(false);

  const [showOptions, setShowOptions] = useState(false);
  const [showManualForm, setShowManualForm] = useState(false);
  const [editingCampaign, setEditingCampaign] =
    useState<ManualCampaign | undefined>();

  const [manualPage, setManualPage] =
    useState<ManualCampaignPage | null>(null);

  const [platforms, setPlatforms] =
    useState<CampaignPlatform[]>([]);

  const manualOffsetRef = useRef(0);

  const [concealed, setConcealed] = useState(true);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [mediaBusy, setMediaBusy] = useState(false);
  const [openGallery, setOpenGallery] = useState<string | null>(null);

  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const mounted = useRef(false);
  const generation = useRef(0);
  const sessionRef = useRef<MutationSession | null>(null);
  const offsetRef = useRef(0);
  const mutationLock = useRef(false);
  const concealedRef = useRef(true);

  const conceal = useCallback(() => {
    concealedRef.current = true;
    setConcealed(true);
  }, []);

  const clearPrivateState = useCallback(() => {
    setOpenGallery(null);
    setPage(null);
    setManualPage(null);
    setPlatforms([]);
    setShowOptions(false);
    setShowManualForm(false);
    setEditingCampaign(undefined);
    manualOffsetRef.current = 0;
    setForm({ ...EMPTY_FORM });
    setShowForm(false);
    setNotice('');
    setError('');
    offsetRef.current = 0;
    sessionRef.current = null;
  }, []);

  const refresh = useCallback(async (offset?: number, preserveError = false) => {
    if (!mounted.current) return;

    const operation = ++generation.current;

    conceal();

    if (document.visibilityState !== 'visible') {
      return;
    }

    setLoading(true);
    if (!preserveError) setError('');

    try {
      const session = await captureSession();

      if (
        !mounted.current ||
        operation !== generation.current
      ) {
        return;
      }

      if (
        sessionRef.current &&
        sessionRef.current.user.id !== session.user.id
      ) {
        clearPrivateState();
        offset = 0;
      }

      sessionRef.current = session;

      const requestedOffset =
        offset ?? offsetRef.current;

      const [linkedResult, initialManualResult, catalogue] =
        await Promise.all([
          getMyCampaignClaims(
            session,
            PAGE_SIZE,
            requestedOffset,
          ),
          getMyManualCampaigns(
            session,
            PAGE_SIZE,
            manualOffsetRef.current,
          ),
          getManualCampaignPlatforms(session),
        ]);

      let result = linkedResult;
      let manualResult = initialManualResult;

      if (
        manualResult.items.length === 0 &&
        manualResult.offset > 0
      ) {
        manualResult = await getMyManualCampaigns(
          session,
          PAGE_SIZE,
          0,
        );
      }

      if (
        result.items.length === 0 &&
        requestedOffset > 0
      ) {
        result = await getMyCampaignClaims(
          session,
          PAGE_SIZE,
          0,
        );
      }

      await assertMutationSession(session);

      if (
        !mounted.current ||
        operation !== generation.current ||
        document.visibilityState !== 'visible'
      ) {
        return;
      }

      offsetRef.current = result.offset;

      setPage(result);
      setManualPage(manualResult);
      setPlatforms(catalogue);
      manualOffsetRef.current = manualResult.offset;

      concealedRef.current = false;
      setConcealed(false);

    } catch {
      if (
        mounted.current &&
        operation === generation.current
      ) {
        setPage(null);
        setManualPage(null);
        setPlatforms([]);
        setError('Unable to load your campaigns.');
        conceal();
      }
    } finally {
      if (
        mounted.current &&
        operation === generation.current
      ) {
        setLoading(false);
      }
    }
  }, [clearPrivateState, conceal]);

  useEffect(() => {
    mounted.current = true;

    let timer: ReturnType<typeof setTimeout> | undefined;

    function scheduleRefresh() {
      if (timer) clearTimeout(timer);

      timer = setTimeout(() => {
        if (
          mounted.current &&
          document.visibilityState === 'visible'
        ) {
          void refresh();
        }
      }, 50);
    }

    function handleVisibility() {
      generation.current += 1;
      conceal();

      if (timer) clearTimeout(timer);

      if (document.visibilityState === 'visible') {
        scheduleRefresh();
      }
    }

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      const previous = sessionRef.current;

      if (
        event === 'SIGNED_OUT' ||
        !session ||
        (
          previous &&
          previous.user.id !== session.user.id
        )
      ) {
        generation.current += 1;
        conceal();
        clearPrivateState();
        setLoading(false);

        if (session) scheduleRefresh();

        return;
      }

      if (
        previous &&
        previous.user.id === session.user.id &&
        previous.access_token === session.access_token
      ) {
        return;
      }

      generation.current += 1;
      conceal();
      scheduleRefresh();
    });

    document.addEventListener(
      'visibilitychange',
      handleVisibility,
    );

    scheduleRefresh();

    return () => {
      mounted.current = false;
      generation.current += 1;

      if (timer) clearTimeout(timer);

      subscription.unsubscribe();

      document.removeEventListener(
        'visibilitychange',
        handleVisibility,
      );
    };
  }, [clearPrivateState, conceal, refresh]);

  async function runMutation(
    action: (session: MutationSession) => Promise<void>,
    successMessage: string,
    resetForm = false,
    resetManualForm = false,
  ) {
    if (
      mutationLock.current ||
      mediaBusy ||
      concealedRef.current ||
      !sessionRef.current ||
      document.visibilityState !== 'visible'
    ) {
      return;
    }

    const session = sessionRef.current;
    const operation = generation.current;

    mutationLock.current = true;
    setBusy(true);
    setError('');
    setNotice('');

    try {
      await assertMutationSession(session);

      if (
        !mounted.current ||
        operation !== generation.current ||
        concealedRef.current ||
        document.visibilityState !== 'visible'
      ) {
        return;
      }

      await action(session);

      await assertMutationSession(session);

      if (
        !mounted.current ||
        operation !== generation.current
      ) {
        return;
      }

      if (resetForm) {
        setForm({ ...EMPTY_FORM });
        setShowForm(false);
      }

      if (resetManualForm) {
        setShowManualForm(false);
        setEditingCampaign(undefined);
      }

      setShowOptions(false);
      setNotice(successMessage);
      onCountChange?.();

    } catch (failure) {
      if (
        mounted.current &&
        operation === generation.current
      ) {
        setError(readableError(failure));
      }
    } finally {
      mutationLock.current = false;

      if (mounted.current) {
        setBusy(false);

        // Reconcile server state even when the mutation
        // response was interrupted or unsuccessful.

        if (document.visibilityState === 'visible') {
          await refresh(undefined, true);
        }
      }
    }
  }

  function submitClaim(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const input = { ...form };

    void runMutation(
      async (session) => {
        await claimCampaign(session, input);
        offsetRef.current = 0;
      },
      'Accreditation request submitted.',
      true,
    );
  }

  function publishExisting(
    kind: 'manual' | 'linked',
    id: string,
    version: number,
  ) {
    if (!window.confirm(
      'Publish this campaign experience and its images on your profile?'
    )) return;

    void runMutation(async session => {
      await sessionMutation(
        session,
        'publish_creator_campaign_experience',
        {
          p_kind: kind,
          p_id: id,
          p_expected_version: version,
        }
      );
    }, 'Campaign experience published.');
  }

  function withdraw(item: CampaignParticipation) {
    if (item.status !== 'pending') return;

    if (!window.confirm(
      'Withdraw this accreditation request?',
    )) {
      return;
    }

    void runMutation(
      async (session) => {
        await withdrawCampaignClaim(
          session,
          item.id,
          item.version,
        );
      },
      'Accreditation request withdrawn.',
    );
  }

  function closeCampaignForms() {
    setShowOptions(false);
    setShowForm(false);
    setShowManualForm(false);
    setEditingCampaign(undefined);
  }

  function toggleCampaignOptions() {
    if (showOptions || showForm || showManualForm) {
      closeCampaignForms();
      return;
    }

    setShowOptions(true);
  }

  function openManualEditor(campaign?: ManualCampaign) {
    setShowOptions(false);
    setShowForm(false);
    setEditingCampaign(campaign);
    setShowManualForm(true);
  }

  function saveManualCampaign(input: ManualCampaignInput) {
    const existing = editingCampaign;

    void runMutation(
      async session => {
        if (existing) {
          await updateManualCampaign(
            session,
            existing.id,
            existing.version,
            input,
          );
        } else {
          await createManualCampaign(session, input);
        }

        manualOffsetRef.current = 0;
      },
      existing ? 'Campaign updated.' : 'Campaign added.',
      false,
      true,
    );
  }

  function archiveManual(item: ManualCampaign) {
    if (!window.confirm(
      'Archive this campaign? It will be removed from your active campaign history.',
    )) {
      return;
    }

    void runMutation(
      async session => {
        await archiveManualCampaign(
          session,
          item.id,
          item.version,
        );
      },
      'Campaign archived.',
      false,
      true,
    );
  }

  function changeManualPage(offset: number) {
    if (
      mutationLock.current ||
      concealedRef.current ||
      loading ||
      offset < 0 ||
      offset > 10000
    ) {
      return;
    }

    closeCampaignForms();
    manualOffsetRef.current = offset;
    void refresh();
  }

  const disabled = busy || loading || concealed || mediaBusy;

  function toggleGallery(key: string) {
    if (disabled) return;
    setOpenGallery(previous => previous === key ? null : key);
  }

  return (
    <section className={styles.workspace}>
      <div className={styles.heading}>
        <h2>My campaigns</h2>

        <button
          type="button"
          className={styles.primary}
          disabled={disabled}
          aria-expanded={
            showOptions || showForm || showManualForm
          }
          onClick={toggleCampaignOptions}
        >
          {showOptions || showForm || showManualForm
            ? 'Close'
            : '+ Add campaign'}
        </button>
      </div>

      {loading && (
        <p className={styles.muted} role="status">
          Checking campaigns...
        </p>
      )}

      {error && (
        <div className={styles.error} role="alert">
          {error}
          {!loading && concealed && (
            <button
              type="button"
              className={styles.secondary}
              onClick={() => void refresh()}
            >
              Retry
            </button>
          )}
        </div>
      )}

      <div
        inert={concealed}
        aria-hidden={concealed}
        style={{
          visibility: concealed ? 'hidden' : 'visible',
        }}
      >
        {notice && (
          <p className={styles.notice} role="status">
            {notice}
          </p>
        )}

        {showOptions && (
          <div className={styles.form}>
            <button
              type="button"
              className={styles.secondary}
              disabled={disabled}
              onClick={() => {
                setShowOptions(false);
                setShowForm(true);
              }}
            >
              Link a campaign
            </button>

            <p className={styles.muted}>
              Use a reference provided by an organisation
              to request accreditation.
            </p>

            <button
              type="button"
              className={styles.secondary}
              disabled={disabled}
              onClick={() => openManualEditor()}
            >
              Add campaign experience
            </button>

            <p className={styles.muted}>
              Record previous campaign work independently.
            </p>
          </div>
        )}

        {showManualForm && (
          <ManualCampaignEditor
            key={editingCampaign?.id ?? 'new-manual-campaign'}
            campaign={editingCampaign}
            platforms={platforms}
            disabled={disabled}
            onSave={saveManualCampaign}
            onCancel={closeCampaignForms}
          />
        )}

        {showForm && (
          <form
            className={styles.form}
            onSubmit={submitClaim}
          >
            <h3>Link a campaign</h3>

            <p className={styles.muted}>
              Enter the reference provided by your campaign
              organiser. Your request stays private while awaiting approval.
              Once accredited, your contribution and images can appear
              on your public profile for public campaigns.
            </p>

            <label>
              Campaign reference
              <input
                required
                maxLength={35}
                autoComplete="off"
                spellCheck={false}
                placeholder="R7K-C28"
                value={form.reference}
                disabled={disabled}
                onChange={event => setForm(previous => ({
                  ...previous,
                  reference: event.target.value,
                }))}
              />
            </label>

            <label>
              Your role
              <input
                maxLength={150}
                placeholder="e.g. Content creator"
                value={form.creatorRole}
                disabled={disabled}
                onChange={event => setForm(previous => ({
                  ...previous,
                  creatorRole: event.target.value,
                }))}
              />
            </label>

            <label>
              Your contribution
              <textarea
                rows={3}
                maxLength={3000}
                placeholder="What did you contribute?"
                value={form.contributionDescription}
                disabled={disabled}
                onChange={event => setForm(previous => ({
                  ...previous,
                  contributionDescription: event.target.value,
                }))}
              />
            </label>

            <div className={styles.actions}>
              <button
                type="button"
                className={styles.secondary}
                disabled={disabled}
                onClick={() => setShowForm(false)}
              >
                Cancel
              </button>

              <button
                type="submit"
                className={styles.primary}
                disabled={
                  disabled || !form.reference.trim()
                }
              >
                {busy ? 'Submitting...' : 'Request accreditation'}
              </button>
            </div>
          </form>
        )}

        {page?.items.length === 0 &&
          manualPage?.items.length === 0 && (
          <div className={styles.empty}>
            <strong>No campaigns yet</strong>
            <p>
              Add your first campaign to start building
              your professional experience.
            </p>
          </div>
        )}

        <div className={styles.campaignList}>
          {manualPage?.items.map(item => (
            <article
              className={styles.campaign}
              key={`manual-${item.id}`}
            >
              <div className={styles.campaignIcon}>
                <svg
                  width="22"
                  height="22"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="m3 9 17-5v16L3 15z" />
                  <path d="m7 16 2 5h4l-2-4" />
                </svg>
              </div>

              <div className={styles.campaignBody}>
                <div className={styles.campaignTitle}>
                  <strong>{item.name}</strong>
                </div>

                {item.creator_role && (
                  <p>{item.creator_role}</p>
                )}

                <p className={styles.muted}>
                  Independent experience
                </p>

                {item.brand_name && (
                  <p>{item.brand_name}</p>
                )}

                {item.hashtag && (
                  <p className={styles.muted}>
                    {item.hashtag}
                  </p>
                )}

                {item.show_dates && (
                  item.start_date || item.end_date
                ) && (
                  <p className={styles.muted}>
                    {[item.start_date, item.end_date]
                      .filter(Boolean)
                      .join(' - ')}
                  </p>
                )}

                {item.platforms.length > 0 && (
                  <p className={styles.muted}>
                    {item.platforms.map(platform =>
                      PLATFORM_NAMES[platform] ?? platform
                    ).join(' / ')}
                  </p>
                )}

                {item.description && (
                  <p className={styles.contribution}>
                    {item.description}
                  </p>
                )}

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 14,
                    marginTop: 5,
                  }}
                >
                  <button
                    type="button"
                    className={styles.textButton}
                    style={{ color: '#236344' }}
                    disabled={disabled}
                    onClick={() => openManualEditor(item)}
                  >
                    Edit
                  </button>

                  {item.visibility === 'private' && item.status === 'published' && (
                    <button
                      type="button"
                      className={styles.textButton}
                      disabled={disabled}
                      onClick={() => publishExisting('manual', item.id, item.version)}
                    >
                      Publish on profile
                    </button>
                  )}

                  <button
                    type="button"
                    className={styles.textButton}
                    disabled={disabled}
                    onClick={() => archiveManual(item)}
                  >
                    Archive
                  </button>
                  <button
                    type="button"
                    className={styles.textButton}
                    style={{ color: '#236344' }}
                    disabled={disabled}
                    aria-expanded={openGallery === `manual-${item.id}` && !concealed}
                    onClick={() => toggleGallery(`manual-${item.id}`)}
                  >
                    {openGallery === `manual-${item.id}` ? 'Hide photos' : 'Campaign photos'}
                  </button>
                </div>
                {!concealed && openGallery === `manual-${item.id}` && (
                  <CreatorCampaignGallery
                    key={`manual-${item.id}`}
                    kind="manual"
                    campaignId={item.id}
                    readOnly={item.status === 'archived'}
                    disabled={busy || loading}
                    onBusyChange={setMediaBusy}
                  />
                )}
              </div>
            </article>
          ))}

          {page?.items.map(item => (
            <article
              className={styles.campaign}
              key={item.id}
            >
              <div className={styles.campaignIcon}>
                <svg
                  width="22"
                  height="22"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="m3 9 17-5v16L3 15z" />
                  <path d="m7 16 2 5h4l-2-4" />
                </svg>
              </div>

              <div className={styles.campaignBody}>
                <div className={styles.campaignTitle}>
                  <strong>{item.campaign_name}</strong>

                  {item.accreditation_valid && (
                    <span
                      className={styles.tick}
                      title="Accredited campaign"
                      aria-label="Accredited campaign"
                    >
                      <svg
                        width="15"
                        height="15"
                        viewBox="0 0 20 20"
                        aria-hidden="true"
                      >
                        <circle
                          cx="10"
                          cy="10"
                          r="9"
                          fill="currentColor"
                        />
                        <path
                          d="m5.5 10 3 3 6-6"
                          stroke="white"
                          strokeWidth="1.8"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          fill="none"
                        />
                      </svg>
                    </span>
                  )}
                </div>

                {item.creator_role && (
                  <p>{item.creator_role}</p>
                )}

                <p className={
                  item.accreditation_valid
                    ? styles.accredited
                    : styles.muted
                }>
                  {statusLabel(item)}
                </p>

                {item.provider_name && (
                  <p className={styles.muted}>
                    {item.accreditation_valid
                      ? `Accredited by ${item.provider_name}`
                      : item.provider_name}
                  </p>
                )}

                {item.platforms.length > 0 && (
                  <p className={styles.muted}>
                    {item.platforms.map(platform =>
                      PLATFORM_NAMES[platform] ?? platform
                    ).join(' · ')}
                  </p>
                )}

                {item.contribution_description && (
                  <p className={styles.contribution}>
                    {item.contribution_description}
                  </p>
                )}

                {item.status === 'accredited' &&
                  item.accreditation_valid &&
                  item.campaign_status === 'published' &&
                  item.campaign_visibility === 'public' &&
                  item.visibility === 'private' && (
                    <button
                      type="button"
                      className={styles.textButton}
                      disabled={disabled}
                      onClick={() => publishExisting('linked', item.id, item.version)}
                    >
                      Publish on profile
                    </button>
                )}

                {item.status === 'pending' && (
                  <button
                    type="button"
                    className={styles.textButton}
                    disabled={disabled}
                    onClick={() => withdraw(item)}
                  >
                    Withdraw request
                  </button>
                )}
                <button
                  type="button"
                  className={styles.textButton}
                  style={{ color: '#236344', marginLeft: item.status === 'pending' ? 14 : 0 }}
                  disabled={disabled}
                  aria-expanded={openGallery === `linked-${item.id}` && !concealed}
                  onClick={() => toggleGallery(`linked-${item.id}`)}
                >
                  {openGallery === `linked-${item.id}` ? 'Hide photos' : 'Campaign photos'}
                </button>
                {!concealed && openGallery === `linked-${item.id}` && (
                  <CreatorCampaignGallery
                    key={`linked-${item.id}`}
                    kind="linked"
                    campaignId={item.id}
                    readOnly={item.campaign_status !== 'published' || (
                      item.status !== 'pending' &&
                      !(item.status === 'accredited' && item.accreditation_valid)
                    )}
                    disabled={busy || loading}
                    onBusyChange={setMediaBusy}
                  />
                )}
              </div>
            </article>
          ))}
        </div>

        {manualPage && manualPage.total > PAGE_SIZE && (
          <div className={styles.pagination}>
            <button
              type="button"
              className={styles.secondary}
              disabled={disabled || manualPage.offset === 0}
              onClick={() => changeManualPage(
                Math.max(0, manualPage.offset - PAGE_SIZE),
              )}
            >
              Previous
            </button>

            <span className={styles.muted}>
              Independent: {manualPage.offset + 1}-
              {manualPage.offset + manualPage.items.length}
              {' of '}{manualPage.total}
            </span>

            <button
              type="button"
              className={styles.secondary}
              disabled={
                disabled ||
                manualPage.offset + PAGE_SIZE >= manualPage.total ||
                manualPage.offset + PAGE_SIZE > 10000
              }
              onClick={() => changeManualPage(
                manualPage.offset + PAGE_SIZE,
              )}
            >
              Next
            </button>
          </div>
        )}

        {page && page.total > PAGE_SIZE && (
          <div className={styles.pagination}>
            <button
              type="button"
              className={styles.secondary}
              disabled={disabled || page.offset === 0}
              onClick={() => void refresh(
                Math.max(0, page.offset - PAGE_SIZE),
              )}
            >
              Previous
            </button>

            <span className={styles.muted}>
              Linked: {page.offset + 1}-
              {page.offset + page.items.length}
              {' of '}{page.total}
            </span>

            <button
              type="button"
              className={styles.secondary}
              disabled={
                disabled ||
                page.offset + PAGE_SIZE >= page.total ||
                page.offset + PAGE_SIZE > 10000
              }
              onClick={() => void refresh(
                page.offset + PAGE_SIZE,
              )}
            >
              Next
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
