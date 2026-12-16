'use client';

import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';

import { supabase } from '../../../lib/supabase';
import { normaliseCampaignHashtags } from '../../../lib/campaignInput';

import {
  captureOrganisationSession,
  getMyOrganisation,
} from '../../../lib/organisations';

import {
  assertMutationSession,
  type MutationSession,
} from '../../../lib/sessionMutation';

import {
  getCampaignPlatforms,
  getOrganisationCampaigns,
  getOrganisationCampaign,
  createOrganisationCampaign,
  updateOrganisationCampaign,
  setOrganisationCampaignStatus,
  type CampaignDirectory,
  type CampaignDetails,
  type CampaignPlatform,
  type CampaignStatus,
  type CampaignVisibility,
  type CampaignUpdate,
} from '../../../lib/campaigns';

import CampaignArtwork from './CampaignArtwork';
import CampaignParticipants from './CampaignParticipants';

import {
  uploadCampaignImage,
  removeCampaignImage,
} from '../../../lib/campaignMedia';

import styles from './campaigns.module.css';

const PAGE_SIZE = 20;

type EditorMode = 'create' | 'edit' | null;

function statusLabel(status: CampaignStatus): string {
  switch (status) {
    case 'draft': return 'Draft';
    case 'published': return 'Published';
    case 'archived': return 'Archived';
  }
}

function emptyInput(): CampaignUpdate {
  return {
    name: '',
    description: '',
    hashtag: '',
    brandName: '',
    startDate: '',
    endDate: '',
    internalNotes: '',
    platforms: [],
    concealProvider: false,
    showDates: false,
    showBrand: false,
    visibility: 'private',
  };
}

function toInput(campaign: CampaignDetails): CampaignUpdate {
  return {
    name: campaign.name,
    description: campaign.description ?? '',
    hashtag: campaign.hashtag ?? '',
    brandName: campaign.brand_name ?? '',
    startDate: campaign.start_date ?? '',
    endDate: campaign.end_date ?? '',
    internalNotes: campaign.internal_notes ?? '',
    platforms: [...campaign.platforms],
    concealProvider: campaign.conceal_provider,
    showDates: campaign.show_dates,
    showBrand: campaign.show_brand,
    visibility: campaign.visibility,
  };
}

export default function CampaignWorkspace({
  organisationId,
}: {
  organisationId: string;
}) {
  const [directory, setDirectory] =
    useState<CampaignDirectory | null>(null);

  const [platforms, setPlatforms] =
    useState<CampaignPlatform[]>([]);

  const [selected, setSelected] =
    useState<CampaignDetails | null>(null);

  const [editor, setEditor] =
    useState<EditorMode>(null);

  const [input, setInput] =
    useState<CampaignUpdate>(emptyInput);

  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [revision, setRevision] = useState(0);

  const [concealed, setConcealed] = useState(true);
  const selectedRef = useRef<CampaignDetails | null>(null);
  const offsetRef = useRef(0);
  const generation = useRef(0);

  useEffect(() => {
    selectedRef.current = selected;
  }, [selected]);

  useEffect(() => {
    offsetRef.current = directory?.offset ?? 0;
  }, [directory]);
  const operation = useRef(false);
  const sessionRef = useRef<MutationSession | null>(null);

  useEffect(() => {
    let mounted = true;
    let timer: number | undefined;
    let observedUserId: string | null = null;

    function clearPrivateState() {
      sessionRef.current = null;
      selectedRef.current = null;
      offsetRef.current = 0;

      setReady(false);
      setDirectory(null);
      setPlatforms([]);
      setSelected(null);
      setEditor(null);
      setInput(emptyInput());
      setNotice('');
      setError('');
      setLoading(true);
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

        const organisation = await getMyOrganisation(
          session, organisationId
        );

        if (!organisation.campaign_management_allowed) {
          throw new Error('Campaign management unavailable.');
        }

        const retained = selectedRef.current;

        const [result, catalogue, refreshed] =
          await Promise.all([
            getOrganisationCampaigns(
              session,
              organisationId,
              PAGE_SIZE,
              offsetRef.current
            ),
            getCampaignPlatforms(session),
            retained
              ? getOrganisationCampaign(
                  session, organisationId, retained.id
                )
              : Promise.resolve(null),
          ]);

        await assertMutationSession(session);

        if (
          !mounted ||
          current !== generation.current ||
          document.visibilityState !== 'visible'
        ) return;

        // Never silently overwrite an editor's expected version.
        // If another session changed the campaign, require reload.
        if (
          retained &&
          refreshed &&
          retained.version !== refreshed.version
        ) {
          clearPrivateState();

          setLoading(false);
          setConcealed(false);
          setError(
            'This campaign changed elsewhere. Reload before editing.'
          );
          return;
        }

        sessionRef.current = session;

        setDirectory(result);
        setPlatforms(catalogue);
        setSelected(refreshed);
        setReady(true);
        setLoading(false);
        setError('');
        setConcealed(false);
      } catch {
        if (!mounted || current !== generation.current) return;

        clearPrivateState();
        setLoading(false);
        setConcealed(false);

        setError(
          'Unable to confirm campaign access. Reload to retry.'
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
  }, [organisationId, revision]);


  function reload() {
    setConcealed(true);
    selectedRef.current = null;
    offsetRef.current = 0;
    generation.current += 1;
    sessionRef.current = null;

    setReady(false);
    setDirectory(null);
    setPlatforms([]);
    setSelected(null);
    setEditor(null);
    setInput(emptyInput());
    setLoading(true);
    setError('');
    setNotice('');

    setRevision(old => old + 1);
  }

  function currentOperation(current: number): boolean {
    return current === generation.current &&
      document.visibilityState === 'visible';
  }

  async function run(
    task: (
      session: MutationSession,
      current: number
    ) => Promise<void>,
    failureMessage: string,
    mutation = false
  ) {
    const session = sessionRef.current;

    if (
      !session ||
      operation.current ||
      document.visibilityState !== 'visible'
    ) return;

    const current = generation.current;

    operation.current = true;
    setBusy(true);
    setError('');
    setNotice('');

    try {
      await assertMutationSession(session);

      const organisation =
        await getMyOrganisation(session, organisationId);

      if (!organisation.campaign_management_allowed) {
        if (currentOperation(current)) {
          reload();
        }
        return;
      }

      if (!currentOperation(current)) return;

      await task(session, current);

      if (mutation && !currentOperation(current)) {
        reload();
      }
    } catch {
      if (mutation && !currentOperation(current)) {
        reload();
      }
      if (currentOperation(current)) {
        if (mutation) {
          generation.current += 1;
          sessionRef.current = null;

          setReady(false);
          setDirectory(null);
          setPlatforms([]);
          setSelected(null);
          setEditor(null);
          setInput(emptyInput());

          setError(
            failureMessage +
            ' Reload campaigns before attempting another change.'
          );
        } else {
          setError(failureMessage);
        }
      }
    } finally {
      operation.current = false;
      setBusy(false);
    }
  }

  async function openCampaign(id: string) {
    await run(async (session, current) => {
      const campaign = await getOrganisationCampaign(
        session, organisationId, id
      );

      if (!currentOperation(current)) return;

      setSelected(campaign);
      setEditor(null);
    }, 'Unable to open this campaign.');
  }

  async function loadPage(offset: number) {
    await run(async (session, current) => {
      const result = await getOrganisationCampaigns(
        session, organisationId, PAGE_SIZE, offset
      );

      if (!currentOperation(current)) return;

      setDirectory(result);
    }, 'Unable to load campaigns.');
  }

  function beginCreate() {
    setSelected(null);
    setInput(emptyInput());
    setEditor('create');
    setError('');
    setNotice('');
  }

  function beginEdit() {
    if (!selected || selected.status === 'archived') return;

    setInput(toInput(selected));
    setEditor('edit');
    setError('');
    setNotice('');
  }

  function change<K extends keyof CampaignUpdate>(
    key: K,
    value: CampaignUpdate[K]
  ) {
    setInput(old => ({ ...old, [key]: value }));
  }

  function togglePlatform(code: string) {
    setInput(old => ({
      ...old,
      platforms: old.platforms.includes(code)
        ? old.platforms.filter(item => item !== code)
        : [...old.platforms, code],
    }));
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!editor || !input.name.trim()) return;

    try {
      normaliseCampaignHashtags(input.hashtag);
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : 'Invalid hashtags.'
      );
      return;
    }

    if (input.endDate && !input.startDate) {
      setError('Enter a start date before the end date.');
      return;
    }

    if (
      input.startDate &&
      input.endDate &&
      input.endDate < input.startDate
    ) {
      setError('The end date cannot precede the start date.');
      return;
    }

    const mode = editor;
    const existing = selected;

    const submitted = {
      ...input,
      platforms: [...input.platforms],
    };

    await run(async (session, current) => {
      let result: CampaignDetails;

      if (mode === 'create') {
        result = await createOrganisationCampaign(
          session, organisationId, submitted
        );
      } else {
        if (!existing) throw new Error('Campaign missing.');

        result = await updateOrganisationCampaign(
          session,
          organisationId,
          existing.id,
          existing.version,
          submitted
        );
      }

      if (!currentOperation(current)) return;

      setSelected(result);
      setEditor(null);
      setInput(emptyInput());

      setNotice(
        mode === 'create'
          ? 'Campaign draft created.'
          : 'Campaign updated.'
      );

      const refreshed = await getOrganisationCampaigns(
        session, organisationId, PAGE_SIZE, 0
      );

      if (currentOperation(current)) {
        setDirectory(refreshed);
      }
    }, 'The campaign change could not be confirmed.', true);
  }

  async function changeStatus(
    status: CampaignStatus,
    visibility: CampaignVisibility,
    acceptingClaims: boolean
  ) {
    if (!selected) return;

    const existing = selected;

    if (
      status === 'archived' &&
      !window.confirm(
        'Archive this campaign? It cannot be reopened.'
      )
    ) return;

    await run(async (session, current) => {
      const result = await setOrganisationCampaignStatus(
        session,
        organisationId,
        existing.id,
        existing.version,
        status,
        visibility,
        acceptingClaims
      );

      if (!currentOperation(current)) return;

      setSelected(result);
      setNotice('Campaign settings updated.');

      const refreshed = await getOrganisationCampaigns(
        session, organisationId, PAGE_SIZE, 0
      );

      if (currentOperation(current)) {
        setDirectory(refreshed);
      }
    }, 'The campaign change could not be confirmed.', true);
  }

  async function copyReference() {
    if (!selected) return;

    const existing = selected;

    await run(async (session, current) => {
      const latest = await getOrganisationCampaign(
        session, organisationId, existing.id
      );

      if (!currentOperation(current)) return;

      await navigator.clipboard.writeText(
        latest.status === 'published' && latest.visibility === 'private'
          ? latest.campaign_reference
          : latest.short_reference ?? latest.campaign_reference
      );

      if (currentOperation(current)) {
        setSelected(latest);
        setNotice('Campaign reference copied.');
      }
    }, 'Unable to copy the reference.');
  }

  async function addArtwork(
    file: File,
    slot: number
  ) {
    if (!selected) return;

    const existing = selected;

    await run(async (session, current) => {
      await uploadCampaignImage(
        session,
        organisationId,
        existing.id,
        existing.version,
        slot,
        file,
        () => currentOperation(current)
      );

      const refreshed = await getOrganisationCampaign(
        session, organisationId, existing.id
      );

      if (!currentOperation(current)) return;

      selectedRef.current = refreshed;
      setSelected(refreshed);
      setNotice('Campaign image added.');

      const result = await getOrganisationCampaigns(
        session,
        organisationId,
        PAGE_SIZE,
        offsetRef.current
      );

      if (currentOperation(current)) {
        setDirectory(result);
      }
    }, 'Image upload could not be confirmed.', true);
  }

  async function removeArtwork(mediaId: string) {
    if (!selected) return;

    const existing = selected;

    if (!window.confirm('Remove this campaign image?')) {
      return;
    }

    await run(async (session, current) => {
      await removeCampaignImage(
        session,
        organisationId,
        existing.id,
        existing.version,
        mediaId
      );

      const refreshed = await getOrganisationCampaign(
        session, organisationId, existing.id
      );

      if (!currentOperation(current)) return;

      selectedRef.current = refreshed;
      setSelected(refreshed);
      setNotice('Campaign image removed.');

      const result = await getOrganisationCampaigns(
        session,
        organisationId,
        PAGE_SIZE,
        offsetRef.current
      );

      if (currentOperation(current)) {
        setDirectory(result);
      }
    }, 'Image removal could not be confirmed.', true);
  }

  function backToCampaigns() {
    setSelected(null);
    setEditor(null);
    setInput(emptyInput());
    setError('');
    setNotice('');
  }

  return (
    <section className={styles.workspace}>
      {concealed && (
        <p role="status">Checking campaign access...</p>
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
          <h3>Campaigns</h3>
          {!selected && !editor && directory && (
            <small>{directory.total} campaigns</small>
          )}
        </div>

        {ready && !selected && !editor && (
          <button
            className={styles.primary}
            disabled={busy}
            onClick={beginCreate}
          >
            + New campaign
          </button>
        )}
      </header>

      {error && (
        <p className={styles.error} role="alert">{error}</p>
      )}

      {notice && (
        <p className={styles.notice} role="status">{notice}</p>
      )}

      {loading ? (
        <p role="status">Loading campaigns...</p>
      ) : !ready ? (
        <button
          className={styles.secondary}
          disabled={busy}
          onClick={reload}
        >
          Reload campaigns
        </button>
      ) : editor ? (
        <form className={styles.form} onSubmit={save}>
          <h4>
            {editor === 'create' ? 'New campaign' : 'Edit campaign'}
          </h4>

          <fieldset disabled={busy}>
            <label>
              Campaign name
              <input
                required
                maxLength={150}
                value={input.name}
                onChange={e => change('name', e.target.value)}
                placeholder="Summer launch"
              />
            </label>

            <label>
              Description
              <textarea
                rows={3}
                maxLength={5000}
                value={input.description}
                onChange={e => change('description', e.target.value)}
                placeholder="What is this campaign about?"
              />
            </label>

            <label>
              Hashtags
              <input
                maxLength={1019}
                value={input.hashtag}
                onChange={e => change('hashtag', e.target.value)}
                placeholder="#SummerLaunch #Fashion"
              />
            </label>

            <label>
              Brand
              <input
                maxLength={150}
                value={input.brandName}
                onChange={e => change('brandName', e.target.value)}
                placeholder="Brand name (optional)"
              />
            </label>

            <div className={styles.dates}>
              <label>
                Start date
                <input
                  type="date"
                  value={input.startDate}
                  onChange={e => change('startDate', e.target.value)}
                />
              </label>

              <label>
                End date
                <input
                  type="date"
                  min={input.startDate || undefined}
                  value={input.endDate}
                  onChange={e => change('endDate', e.target.value)}
                />
              </label>
            </div>

            <div className={styles.platformSection}>
              <strong>Platforms</strong>

              <div className={styles.platforms}>
                {platforms.map(platform => (
                  <button
                    key={platform.code}
                    type="button"
                    aria-pressed={input.platforms.includes(platform.code)}
                    className={
                      input.platforms.includes(platform.code)
                        ? styles.platformSelected
                        : styles.platform
                    }
                    onClick={() => togglePlatform(platform.code)}
                  >
                    {platform.name}
                  </button>
                ))}
              </div>
            </div>

            <details
              className={styles.options}
              open={undefined}
            >
              <summary>Privacy and internal details</summary>

              <label className={styles.check}>
                <input
                  type="checkbox"
                  checked={input.concealProvider}
                  onChange={e => change(
                    'concealProvider', e.target.checked
                  )}
                />
                Keep the campaign provider confidential
              </label>

              {input.concealProvider && (
                <p className={styles.hint}>
                  Avoid identifying your organisation in campaign
                  names, descriptions, brand details or artwork.
                </p>
              )}

              {editor === 'edit' && (
                <>
                  <label className={styles.check}>
                    <input
                      type="checkbox"
                      checked={input.showDates}
                      onChange={e => change(
                        'showDates', e.target.checked
                      )}
                    />
                    Display campaign dates
                  </label>

                  <label className={styles.check}>
                    <input
                      type="checkbox"
                      checked={input.showBrand}
                      onChange={e => change(
                        'showBrand', e.target.checked
                      )}
                    />
                    Display brand name
                  </label>

                  {selected?.status === 'published' && (
                    <label>
                      Campaign visibility
                      <select
                        value={input.visibility}
                        onChange={e => change(
                          'visibility',
                          e.target.value as CampaignVisibility
                        )}
                      >
                        <option value="private">Private</option>
                        <option value="public">Public</option>
                      </select>
                    </label>
                  )}
                </>
              )}

              <label>
                Internal notes
                <textarea
                  rows={3}
                  maxLength={10000}
                  value={input.internalNotes}
                  onChange={e => change(
                    'internalNotes', e.target.value
                  )}
                  placeholder="Private organisation notes"
                />
              </label>
            </details>

            {editor === 'create' && (
              <p className={styles.hint}>
                Publish your campaign to make it public and open accreditation requests.
              </p>
            )}

            <div className={styles.actions}>
              <button
                type="button"
                className={styles.secondary}
                onClick={() => {
                  setEditor(null);
                  setInput(emptyInput());
                  setError('');
                }}
              >
                Cancel
              </button>

              <button
                type="submit"
                className={styles.primary}
              >
                {busy
                  ? 'Saving...'
                  : editor === 'create'
                    ? 'Create draft'
                    : 'Save changes'}
              </button>
            </div>
          </fieldset>
        </form>
      ) : selected ? (
        <div className={styles.detail}>
          <button
            className={styles.back}
            disabled={busy}
            onClick={backToCampaigns}
          >
            &lsaquo; All campaigns
          </button>

          <div className={styles.detailHeading}>
            <div>
              <h4>{selected.name}</h4>
              {selected.hashtag && <p>{selected.hashtag}</p>}
            </div>

            <span className={styles.status}>
              {statusLabel(selected.status)}
            </span>
          </div>

          <CampaignArtwork
            key={selected.id}
            organisationId={organisationId}
            campaignId={selected.id}
            version={selected.version}
            concealed={concealed}
            busy={busy}
            readOnly={selected.status === 'archived'}
            onUpload={addArtwork}
            onRemove={removeArtwork}
          />

          <CampaignParticipants
            key={selected.id}
            organisationId={organisationId}
            campaignId={selected.id}
            campaignStatus={selected.status}
            concealed={concealed}
            busy={busy}
          />

          {selected.description && (
            <p className={styles.description}>
              {selected.description}
            </p>
          )}

          {selected.brand_name && (
            <p>Brand: {selected.brand_name}</p>
          )}

          {(selected.start_date || selected.end_date) && (
            <p>
              {selected.start_date ?? 'Unspecified'}
              {' - '}
              {selected.end_date ?? 'Unspecified'}
            </p>
          )}

          <div className={styles.platforms}>
            {selected.platforms.map(code => (
              <span key={code} className={styles.platform}>
                {platforms.find(item => item.code === code)?.name ?? code}
              </span>
            ))}
          </div>

          <div className={styles.reference}>
            <strong>Campaign reference</strong>

            <code>{
              selected.status === 'published' &&
              selected.visibility === 'private'
                ? selected.campaign_reference
                : selected.short_reference ?? selected.campaign_reference
            }</code>

            <button
              className={styles.secondary}
              disabled={busy}
              onClick={() => void copyReference()}
            >
              Copy reference
            </button>

            <small>
              Share with participating creators.
              A reference alone does not grant accreditation.
            </small>
          </div>

          <div className={styles.metadata}>
            <span>
              Visibility: {selected.visibility}
            </span>

            <span>
              Provider: {selected.conceal_provider
                ? 'Confidential'
                : 'Identified'}
            </span>

            <span>
              Claims: {selected.accepting_claims
                ? 'Open'
                : 'Closed'}
            </span>
          </div>

          {selected.internal_notes && (
            <details className={styles.options}>
              <summary>Internal notes</summary>
              <p className={styles.description}>
                {selected.internal_notes}
              </p>
            </details>
          )}

          {selected.status !== 'archived' && (
            <div className={styles.actions}>
              <button
                className={styles.secondary}
                disabled={busy}
                onClick={beginEdit}
              >
                Edit
              </button>

              {selected.status === 'draft' && (
                <button
                  className={styles.primary}
                  disabled={busy}
                  onClick={() => void changeStatus(
                    'published', 'public', true
                  )}
                >
                  Publish campaign
                </button>
              )}

              {selected.status === 'published' && (
                <>
                  <button
                    className={styles.secondary}
                    disabled={busy}
                    onClick={() => void changeStatus(
                      'published',
                      selected.visibility === 'public'
                        ? 'private'
                        : 'public',
                      selected.accepting_claims
                    )}
                  >
                    {selected.visibility === 'public'
                      ? 'Make private'
                      : 'Make public'}
                  </button>

                  <button
                    className={styles.primary}
                    disabled={busy}
                    onClick={() => void changeStatus(
                      'published',
                      selected.visibility,
                      !selected.accepting_claims
                    )}
                  >
                    {selected.accepting_claims
                      ? 'Close claims'
                      : 'Open claims'}
                  </button>
                </>
              )}

              <button
                className={styles.danger}
                disabled={busy}
                onClick={() => void changeStatus(
                  'archived', 'private', false
                )}
              >
                Archive
              </button>
            </div>
          )}
        </div>
      ) : (
        <>
          {directory?.items.length === 0 && (
            <div className={styles.empty}>
              <strong>Your first campaign</strong>
              <p>
                Create a campaign to record and accredit
                creator participation.
              </p>
            </div>
          )}

          {directory?.items.map(campaign => (
            <button
              key={campaign.id}
              className={styles.campaign}
              disabled={busy}
              onClick={() => void openCampaign(campaign.id)}
            >
              <span className={styles.avatar} aria-hidden="true">
                {campaign.name.slice(0, 2).toUpperCase()}
              </span>

              <span className={styles.campaignInfo}>
                <strong>{campaign.name}</strong>

                {campaign.hashtag && (
                  <small>{campaign.hashtag}</small>
                )}

                <small>
                  {statusLabel(campaign.status)}
                  {' · '}
                  {campaign.visibility === 'public'
                    ? 'Public'
                    : 'Private'}
                  {campaign.accepting_claims && ' · Claims open'}
                </small>
              </span>

              <span aria-hidden="true">&rsaquo;</span>
            </button>
          ))}

          {directory && directory.total > PAGE_SIZE && (
            <div className={styles.pagination}>
              <button
                className={styles.secondary}
                disabled={busy || directory.offset === 0}
                onClick={() => void loadPage(
                  Math.max(0, directory.offset - PAGE_SIZE)
                )}
              >
                Previous
              </button>

              <small>
                {directory.offset + 1}
                {' - '}
                {Math.min(
                  directory.offset + directory.items.length,
                  directory.total
                )}
                {' of '}
                {directory.total}
              </small>

              <button
                className={styles.secondary}
                disabled={
                  busy ||
                  directory.offset + PAGE_SIZE >= directory.total
                }
                onClick={() => void loadPage(
                  directory.offset + PAGE_SIZE
                )}
              >
                Next
              </button>
            </div>
          )}
        </>
      )}
      </div>
    </section>
  );
}
