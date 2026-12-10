'use client';

import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';

import Link from 'next/link';

import { supabase } from '../lib/supabase';

import {
  reportTypes,
  reportReasons,
  resolveReportTarget,
  submitReport,
  type ReportType,
  type ReportReason,
} from '../lib/contentReporting';

import styles from './ContentReport.module.css';

export default function ContentReport({
  initialType,
  initialId,
}: {
  initialType?: string;
  initialId?: string;
}) {

  const [viewer, setViewer] =
    useState<string | null>(null);

  const [ready, setReady] =
    useState(false);

  useEffect(() => {

    let active = true;

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(
      (_event, session) => {

        if (!active) return;

        setViewer(session?.user.id ?? null);
        setReady(true);

      }
    );

    return () => {

      active = false;

      subscription.unsubscribe();

    };

  }, []);

  if (!ready) {
    return <p>Loading reporting form...</p>;
  }

  if (!viewer) {
    return (
      <p className={styles.page}>
        <Link href="/login">
          Sign in to submit a report.
        </Link>
      </p>
    );
  }

  return (
    <ReportForm
      key={`${viewer}:${initialType}:${initialId}`}
      viewer={viewer}
      initialType={initialType}
      initialId={initialId}
    />
  );
}

function ReportForm({
  viewer,
  initialType,
  initialId,
}: {
  viewer: string;
  initialType?: string;
  initialId?: string;
}) {

  const [type, setType] =
    useState<ReportType>(
      initialType &&
      Object.prototype.hasOwnProperty.call(
        reportTypes,
        initialType
      )
        ? initialType as ReportType
        : 'identity'
    );

  const [target, setTarget] =
    useState(initialId ?? '');

  const [reason, setReason] =
    useState<ReportReason>('spam');

  const [details, setDetails] =
    useState('');

  const [reference, setReference] =
    useState('');

  const [busy, setBusy] =
    useState(false);

  const [error, setError] =
    useState('');

  const operation = useRef(false);

  const mounted = useRef(false);

  useEffect(() => {

    mounted.current = true;

    return () => {
      mounted.current = false;
    };

  }, []);

  async function assertViewer() {

    const {
      data: { session },
      error,
    } = await supabase.auth.getSession();

    if (
      error ||
      session?.user.id !== viewer
    ) {
      throw new Error('Your session changed.');
    }

  }

  async function submit(
    event: FormEvent<HTMLFormElement>
  ) {

    event.preventDefault();

    if (operation.current) return;

    operation.current = true;

    setBusy(true);
    setError('');

    try {

      await assertViewer();

      const id = await resolveReportTarget(
        type,
        target
      );

      await assertViewer();

      if (!mounted.current) return;

      const result = await submitReport(
        type,
        id,
        reason,
        details
      );

      await assertViewer();

      if (mounted.current) {

        setReference(result.report_id);

        setDetails('');

      }

    } catch (failure) {

      if (mounted.current) {

        setError(
          failure &&
          typeof failure === 'object' &&
          'message' in failure
            ? String(failure.message)
            : 'Unable to submit your report.'
        );

      }

    } finally {

      operation.current = false;

      if (mounted.current) setBusy(false);

    }

  }

  if (reference) {

    return (
      <main className={styles.page}>

        <section className={styles.confirmation}>

          <div className={styles.checkmark}>
            &#10003;
          </div>

          <h1>Report submitted</h1>

          <p>
            Thank you for helping keep the
            creative community safe.
          </p>

          <p>
            Your identity is not disclosed through
            the reporting interface to the
            reported professional.
          </p>

          <small>
            Reference: {reference}
          </small>

          <Link
            className={styles.primary}
            href="/settings"
          >
            Back to settings
          </Link>

        </section>

      </main>
    );

  }

  return (
    <main className={styles.page}>

      <header className={styles.header}>

        <Link href="/settings">
          Settings and privacy
        </Link>

        <h1>Safety and reporting</h1>

        <p>
          Report inappropriate content, fraud
          or professional misconduct.
        </p>

      </header>

      <form
        className={styles.form}
        onSubmit={(event) => void submit(event)}
      >

        <fieldset disabled={busy}>

          <label>
            What are you reporting?

            <select
              value={type}
              onChange={(event) => {

                setType(
                  event.target.value as ReportType
                );

                setTarget('');

              }}
            >

              {Object.entries(reportTypes).map(
                ([value, label]) => (
                  <option
                    key={value}
                    value={value}
                  >
                    {label}
                  </option>
                )
              )}

            </select>

          </label>

          <label>
            Content reference

            <input
              required
              value={target}
              maxLength={500}
              placeholder={
                type === 'identity'
                  ? '@username or profile URL'
                  : type === 'studio_post'
                    ? 'Post URL or identifier'
                    : 'Content identifier'
              }
              onChange={(event) =>
                setTarget(event.target.value)
              }
            />

          </label>

          <div className={styles.reasons}>

            <h2>Why are you reporting this?</h2>

            {Object.entries(reportReasons).map(
              ([value, label]) => (

                <label
                  key={value}
                  className={styles.reason}
                >

                  <span>{label}</span>

                  <input
                    type="radio"
                    name="reason"
                    value={value}
                    checked={reason === value}
                    onChange={() =>
                      setReason(value as ReportReason)
                    }
                  />

                </label>

              )
            )}

          </div>

          <label>
            Additional information

            <textarea
              rows={5}
              maxLength={2000}
              required={reason === 'other'}
              minLength={reason === 'other' ? 10 : 0}
              placeholder="Tell us what happened..."
              value={details}
              onChange={(event) =>
                setDetails(event.target.value)
              }
            />

          </label>

          <p className={styles.explanation}>
            Reports are available to authorized
            moderators. Please do not include
            passwords or unrelated private
            information.
          </p>

          {error && (
            <p
              className={styles.error}
              role="alert"
            >
              {error}
            </p>
          )}

          <button
            type="submit"
            className={styles.primary}
            disabled={busy || !target.trim()}
          >
            {busy ? 'Submitting...' : 'Submit report'}
          </button>

        </fieldset>

      </form>

    </main>
  );
}
