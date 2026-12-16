'use client';

import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';

import { supabase } from '../../../lib/supabase';

import {
  captureOrganisationSession,
} from '../../../lib/organisations';

import {
  assertMutationSession,
} from '../../../lib/sessionMutation';

import {
  getCampaignParticipants,
  reviewCampaignClaim,
  type CampaignParticipant,
  type ParticipantDirectory,
  type ParticipantStatus,
  type ReviewDecision,
} from '../../../lib/campaignParticipants';

import type {
  CampaignStatus,
} from '../../../lib/campaigns';

import styles from './campaigns.module.css';
import ui from './participants.module.css';

const PAGE_SIZE = 20;

type Filter = ParticipantStatus | 'all';

const FILTERS: { value: Filter; label: string }[] = [
  { value: 'pending', label: 'Pending' },
  { value: 'accredited', label: 'Accredited' },
  { value: 'declined', label: 'Declined' },
  { value: 'revoked', label: 'Revoked' },
  { value: 'withdrawn', label: 'Withdrawn' },
  { value: 'all', label: 'All' },
];

const LABELS: Record<ParticipantStatus, string> = {
  pending: 'Awaiting accreditation',
  accredited: 'Accredited',
  declined: 'Declined',
  revoked: 'Revoked',
  withdrawn: 'Withdrawn',
};

interface Props {
  organisationId: string;
  campaignId: string;
  campaignStatus: CampaignStatus;
  concealed: boolean;
  busy: boolean;
}

export default function CampaignParticipants({
  organisationId,
  campaignId,
  campaignStatus,
  concealed,
  busy,
}: Props) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<Filter>('pending');
  const [offset, setOffset] = useState(0);
  const [directory, setDirectory] =
    useState<ParticipantDirectory | null>(null);

  const [validated, setValidated] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [revision, setRevision] = useState(0);

  const [decision, setDecision] = useState<{
    item: CampaignParticipant;
    action: ReviewDecision;
  } | null>(null);

  const [reason, setReason] = useState('');

  const generation = useRef(0);
  const operation = useRef(false);
  const mounted = useRef(false);

  const validatedSession = useRef<
    Awaited<ReturnType<typeof captureOrganisationSession>> | null
  >(null);

  const observedUser = useRef<string | null>(null);

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
      generation.current += 1;
      validatedSession.current = null;
    };
  }, []);

  useEffect(() => {
    if (!open || concealed) return;

    let active = true;
    let timer: number | undefined;

    function invalidate(clear = false) {
      generation.current += 1;
      validatedSession.current = null;
      setValidated(false);
      setDecision(null);
      setReason('');

      if (clear) {
        setDirectory(null);
        setError('');
        setNotice('');
      }
    }

    async function load() {
      if (
        !active ||
        document.visibilityState !== 'visible'
      ) return;

      const current = ++generation.current;

      setLoading(true);
      setValidated(false);

      try {
        const session = await captureOrganisationSession();

        if (!active || current !== generation.current) return;

        if (
          observedUser.current !== null &&
          observedUser.current !== session.user.id
        ) {
          setDirectory(null);
          setDecision(null);
          setReason('');
          setNotice('');
          setError('');
        }

        observedUser.current = session.user.id;

        const result = await getCampaignParticipants(
          session,
          organisationId,
          campaignId,
          filter === 'all' ? null : filter,
          PAGE_SIZE,
          offset
        );

        await assertMutationSession(session);

        if (
          !active ||
          current !== generation.current ||
          document.visibilityState !== 'visible'
        ) return;

        validatedSession.current = session;
        setDirectory(result);
        setValidated(true);
      } catch {
        if (!active || current !== generation.current) return;

        validatedSession.current = null;
        setDirectory(null);
        setValidated(false);
        setError('Unable to confirm participant access. Refresh to retry.');
      } finally {
        if (active && current === generation.current) {
          setLoading(false);
        }
      }
    }

    function schedule() {
      window.clearTimeout(timer);

      if (document.visibilityState === 'visible') {
        timer = window.setTimeout(() => void load(), 50);
      }
    }

    function visibilityChanged() {
      invalidate();
      schedule();
    }

    const { data: { subscription } } =
      supabase.auth.onAuthStateChange((event, next) => {
        if (event === 'INITIAL_SESSION') return;

        const previous = validatedSession.current;

        if (
          event !== 'SIGNED_OUT' &&
          previous &&
          previous.user.id === next?.user.id &&
          previous.access_token === next?.access_token
        ) return;

        const hardChange =
          event === 'SIGNED_OUT' ||
          !next ||
          (
            observedUser.current !== null &&
            observedUser.current !== next.user.id
          );

        invalidate(hardChange);
        schedule();
      });

    document.addEventListener(
      'visibilitychange',
      visibilityChanged
    );

    schedule();

    return () => {
      active = false;
      generation.current += 1;
      validatedSession.current = null;
      window.clearTimeout(timer);
      subscription.unsubscribe();

      document.removeEventListener(
        'visibilitychange',
        visibilityChanged
      );
    };
  }, [
    organisationId,
    campaignId,
    open,
    concealed,
    filter,
    offset,
    revision,
  ]);

  function refresh() {
    generation.current += 1;
    validatedSession.current = null;
    setValidated(false);
    setDecision(null);
    setReason('');
    setRevision(old => old + 1);
  }

  function chooseFilter(value: Filter) {
    if (operation.current) return;

    setFilter(value);
    setOffset(0);
    setError('');
    setNotice('');
    refresh();
  }

  function changePage(value: number) {
    if (operation.current) return;

    setOffset(value);
    refresh();
  }

  function toggle() {
    if (operation.current) return;

    generation.current += 1;
    validatedSession.current = null;
    setValidated(false);
    setDirectory(null);
    setDecision(null);
    setReason('');
    setError('');
    setNotice('');
    setOpen(old => !old);
  }

  function beginReview(
    item: CampaignParticipant,
    action: ReviewDecision
  ) {
    if (
      !validated ||
      concealed ||
      busy ||
      operation.current
    ) return;

    setDecision({ item, action });
    setReason('');
    setError('');
    setNotice('');
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const session = validatedSession.current;

    if (
      !session ||
      !decision ||
      !validated ||
      concealed ||
      busy ||
      operation.current ||
      document.visibilityState !== 'visible'
    ) return;

    const submitted = decision;
    const explanation = reason.trim();

    if (
      submitted.action !== 'accredited' &&
      explanation.length < 10
    ) {
      setError('Provide a reason of at least 10 characters.');
      return;
    }

    const current = generation.current;

    operation.current = true;
    setSaving(true);
    setError('');
    setNotice('');

    try {
      await assertMutationSession(session);

      if (
        !mounted.current ||
        current !== generation.current ||
        document.visibilityState !== 'visible'
      ) return;

      await reviewCampaignClaim(
        session,
        organisationId,
        campaignId,
        submitted.item,
        submitted.action,
        explanation
      );

      if (
        mounted.current &&
        current === generation.current &&
        document.visibilityState === 'visible'
      ) {
        setNotice(
          submitted.action === 'accredited'
            ? 'Creator accredited successfully.'
            : submitted.action === 'declined'
              ? 'Accreditation request declined.'
              : 'Accreditation revoked.'
        );
      }
    } catch (failure) {
      if (
        mounted.current &&
        current === generation.current
      ) {
        setError(
          failure instanceof Error
            ? failure.message
            : 'Unable to confirm accreditation decision.'
        );
      }
    } finally {
      operation.current = false;

      if (mounted.current) {
        setSaving(false);
        refresh();
      }
    }
  }

  const disabled =
    busy || saving || loading || !validated || concealed;

  const visible =
    open && validated && !concealed;

  return (
    <section className={ui.section}>
      <div className={ui.heading}>
        <h4>Participants</h4>

        <button
          type="button"
          className={styles.secondary}
          disabled={busy || saving || concealed}
          onClick={toggle}
          aria-expanded={open}
        >
          {open ? 'Close' : 'Manage participants'}
        </button>
      </div>

      {open && !concealed && (
        <>
          <div className={ui.filters}>
            {FILTERS.map(option => (
              <button
                key={option.value}
                type="button"
                aria-pressed={filter === option.value}
                className={
                  filter === option.value
                    ? styles.platformSelected
                    : styles.platform
                }
                disabled={saving || busy}
                onClick={() => chooseFilter(option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>

          {error && (
            <p className={styles.error} role="alert">
              {error}
            </p>
          )}

          {notice && (
            <p className={styles.notice} role="status">
              {notice}
            </p>
          )}

          {!visible && (
            <div className={ui.heading}>
              <small role="status">
                {loading
                  ? 'Checking participants...'
                  : 'Participant access not confirmed.'}
              </small>

              <button
                type="button"
                className={styles.secondary}
                disabled={loading || saving || busy}
                onClick={refresh}
              >
                Refresh
              </button>
            </div>
          )}

          {visible && directory && (
            <>
              <div className={ui.heading}>
                <small>
                  {directory.total} {
                    filter === 'pending'
                      ? 'pending requests'
                      : 'participants'
                  }
                </small>

                <button
                  type="button"
                  className={ui.textButton}
                  disabled={disabled}
                  onClick={refresh}
                >
                  Refresh
                </button>
              </div>

              {directory.items.length === 0 && (
                <p className={ui.empty}>
                  No {filter === 'all' ? '' : filter + ' '}
                  participants.
                </p>
              )}

              {directory.items.map(item => (
                <article className={ui.participant} key={item.id}>
                  <div className={ui.avatar} aria-hidden="true">
                    {(item.creator_name ?? '?')
                      .slice(0, 2).toUpperCase()}
                  </div>

                  <div className={ui.info}>
                    <strong>
                      {item.creator_name ?? 'Unavailable creator'}
                    </strong>

                    {item.creator_handle && (
                      <small>@{item.creator_handle}</small>
                    )}

                    <span className={
                      item.status === 'accredited'
                        ? ui.accredited
                        : ui.status
                    }>
                      {item.status === 'accredited' && (
                        <span aria-hidden="true">&#10003; </span>
                      )}
                      {LABELS[item.status]}
                    </span>

                    {item.creator_role && (
                      <span>{item.creator_role}</span>
                    )}

                    {item.contribution_description && (
                      <p>{item.contribution_description}</p>
                    )}

                    {item.review_reason && (
                      <small>
                        Review reason: {item.review_reason}
                      </small>
                    )}

                    <div className={ui.actions}>
                      {item.status === 'pending' && (
                        <>
                          <button
                            type="button"
                            className={styles.secondary}
                            disabled={disabled || !!decision}
                            onClick={() => beginReview(item, 'declined')}
                          >
                            Decline
                          </button>

                          <button
                            type="button"
                            className={styles.primary}
                            disabled={
                              disabled ||
                              !!decision ||
                              campaignStatus !== 'published' ||
                              !item.creator_name
                            }
                            onClick={() => beginReview(item, 'accredited')}
                          >
                            Accredit
                          </button>
                        </>
                      )}

                      {item.status === 'accredited' && (
                        <button
                          type="button"
                          className={styles.danger}
                          disabled={disabled || !!decision}
                          onClick={() => beginReview(item, 'revoked')}
                        >
                          Revoke
                        </button>
                      )}
                    </div>

                    {decision?.item.id === item.id && (
                      <form
                        className={ui.review}
                        onSubmit={submit}
                      >
                        <strong>
                          {decision.action === 'accredited'
                            ? 'Confirm accreditation'
                            : decision.action === 'declined'
                              ? 'Decline request'
                              : 'Revoke accreditation'}
                        </strong>

                        <label>
                          {decision.action === 'accredited'
                            ? 'Reason (optional)'
                            : 'Reason (at least 10 characters)'}

                          <textarea
                            rows={3}
                            maxLength={1000}
                            minLength={
                              decision.action === 'accredited'
                                ? undefined
                                : 10
                            }
                            required={decision.action !== 'accredited'}
                            value={reason}
                            disabled={saving}
                            onChange={event => setReason(event.target.value)}
                          />
                        </label>

                        <div className={ui.actions}>
                          <button
                            type="button"
                            className={styles.secondary}
                            disabled={saving}
                            onClick={() => {
                              setDecision(null);
                              setReason('');
                            }}
                          >
                            Cancel
                          </button>

                          <button
                            type="submit"
                            className={
                              decision.action === 'accredited'
                                ? styles.primary
                                : styles.danger
                            }
                            disabled={disabled}
                          >
                            {saving ? 'Saving...' : 'Confirm'}
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                </article>
              ))}

              {(offset > 0 || directory.total > PAGE_SIZE) && (
                <div className={styles.pagination}>
                  <button
                    type="button"
                    className={styles.secondary}
                    disabled={disabled || offset === 0}
                    onClick={() => changePage(
                      Math.max(0, offset - PAGE_SIZE)
                    )}
                  >
                    Previous
                  </button>

                  <small>
                    Page {Math.floor(offset / PAGE_SIZE) + 1}
                  </small>

                  <button
                    type="button"
                    className={styles.secondary}
                    disabled={
                      disabled ||
                      offset + PAGE_SIZE >= directory.total ||
                      offset + PAGE_SIZE > 10000
                    }
                    onClick={() => changePage(offset + PAGE_SIZE)}
                  >
                    Next
                  </button>
                </div>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}