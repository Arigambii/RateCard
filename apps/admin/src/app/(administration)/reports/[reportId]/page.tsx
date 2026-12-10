import Link from 'next/link';
import { notFound } from 'next/navigation';

import { requirePermission } from '@/lib/admin-auth';

import {
  getReport,
  validReportId,
  humanize,
} from '@/lib/content-reports';

import { manageReport } from '../actions';

import styles from '../reports.module.css';

export const dynamic = 'force-dynamic';

const errors: Record<string, string> = {
  invalid: 'Complete the reason and confirmation.',
  forbidden: 'You do not have the required permission.',
  stale: 'The report or content has changed.',
  operation: 'The moderation operation could not be completed.',
};

export default async function ReportDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ reportId: string }>;
  searchParams: Promise<{
    error?: string;
    success?: string;
  }>;
}) {

  const administrator =
    await requirePermission('reports.manage');

  const { reportId } = await params;
  const query = await searchParams;

  if (!validReportId(reportId)) {
    notFound();
  }

  const report = await getReport(reportId);

  const open =
    report.status === 'pending' ||
    report.status === 'investigating';

  const permissions =
    administrator.session.permissions;

  const canRestrict =
    open &&
    permissions.includes('reports.enforce') &&
    [
      'studio_post',
      'studio_comment',
      'opportunity',
    ].includes(report.resource_type);

  const existingModeration =
    report.resource_type === 'identity' ||
    report.resource_type === 'portfolio_project';

  return (
    <section className={styles.page}>

      <header className={styles.header}>

        <div>
          <Link href="/reports">
            Back to content reports
          </Link>

          <h1>Report investigation</h1>

          <p>{report.id}</p>
        </div>

        <strong>
          {humanize(report.status)}
        </strong>

      </header>

      {query.error && (
        <p className={styles.error} role="alert">
          {errors[query.error] ?? errors.operation}
        </p>
      )}

      {query.success === '1' && (
        <p role="status">
          Moderation action recorded successfully.
        </p>
      )}

      <section className={styles.panel}>

        <h2>Case information</h2>

        <dl className={styles.metadata}>

          <dt>Resource type</dt>
          <dd>{humanize(report.resource_type)}</dd>

          <dt>Reason</dt>
          <dd>{humanize(report.reason)}</dd>

          <dt>Resource ID</dt>
          <dd>{report.resource_id}</dd>

          <dt>Reported identity</dt>
          <dd>
            <Link
              href={`/creators/${report.reported_identity_id}`}
            >
              {report.reported_identity_id}
            </Link>
          </dd>

          <dt>Reporter identity</dt>
          <dd>{report.reporter_identity_id}</dd>

          <dt>Submitted</dt>
          <dd>
            {new Date(report.created_at).toLocaleString(
              'en-ZA',
              { timeZone: 'Africa/Johannesburg' }
            )}
          </dd>

        </dl>

      </section>

      <section className={styles.panel}>

        <h2>Reported evidence</h2>

        <p className={styles.muted}>
          Confidential evidence snapshot.
          Inspection is recorded in the administrative audit.
        </p>

        {Object.entries(report.evidence ?? {}).map(
          ([key, value]) => (
            <div key={key} className={styles.evidence}>

              <strong>{humanize(key)}</strong>

              <pre>
                {typeof value === 'string'
                  ? value
                  : JSON.stringify(value, null, 2)}
              </pre>

            </div>
          )
        )}

        <h3>Additional information</h3>

        <pre className={styles.text}>
          {report.details || 'No additional information.'}
        </pre>

      </section>

      {report.resolution_note && (

        <section className={styles.panel}>

          <h2>Latest review note</h2>

          <p className={styles.text}>
            {report.resolution_note}
          </p>

        </section>

      )}

      {existingModeration && (

        <section className={styles.panel}>

          <h2>Existing content controls</h2>

          <p>
            Use the established moderation interface
            to restrict or restore this resource.
          </p>

          <Link
            className={styles.secondary}
            href={`/moderation/${report.resource_type}/${report.resource_id}`}
          >
            Open content moderation
          </Link>

        </section>

      )}

      {open && (

        <section className={styles.panel}>

          <h2>Moderation decision</h2>

          <form
            action={manageReport}
            className={styles.form}
          >

            <input
              type="hidden"
              name="report_id"
              value={report.id}
            />

            <input
              type="hidden"
              name="version"
              value={report.version}
            />

            <label>
              Action

              <select name="action" required>

                {report.status === 'pending' && (
                  <option value="investigating">
                    Begin investigation
                  </option>
                )}

                <option value="resolved">
                  Resolve without automatic restriction
                </option>

                <option value="dismissed">
                  Dismiss report
                </option>

                {canRestrict && (
                  <option value="restrict">
                    Restrict content and resolve report
                  </option>
                )}

              </select>
            </label>

            <label>
              Investigation or resolution note

              <textarea
                name="note"
                rows={5}
                minLength={10}
                maxLength={1000}
                required
              />
            </label>

            <label className={styles.confirmation}>

              <input
                type="checkbox"
                name="confirmation"
                required
              />

              I have reviewed the report and confirm
              this administrative action.

            </label>

            <button
              className={styles.primary}
              type="submit"
            >
              Apply decision
            </button>

          </form>

        </section>

      )}

    </section>
  );
}
