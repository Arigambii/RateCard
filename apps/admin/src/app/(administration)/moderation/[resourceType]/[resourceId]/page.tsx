import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';

import { requirePermission } from '@/lib/admin-auth';
import { getModerationDetails } from '@/lib/moderation';
import { formatDate, isUuid } from '@/lib/format';

import {
  isModerationResource,
  moderationResources,
} from '@/lib/moderation-config';

import MetricCard from '@/components/MetricCard';
import RefreshButton from '@/components/RefreshButton';
import ModerationForm from '@/components/ModerationForm';

export const dynamic = 'force-dynamic';

const errors: Record<string, string> = {
  forbidden: 'Administrative moderation permission denied.',
  duplicate: 'Content is already restricted. Refresh its current state.',
  stale: 'The restriction has changed. Refresh before retrying.',
  missing: 'The moderation resource no longer exists.',
  invalid: 'The moderation request is invalid.',
  confirmation: 'Explicit confirmation is required.',
  reason: 'A reason between 10 and 1000 characters is required.',
  operation: 'The operation could not be confirmed. Refresh before retrying.',
};

export default async function ModerationPage({
  params,
  searchParams,
}: {
  params: Promise<{
    resourceType: string;
    resourceId: string;
  }>;
  searchParams: Promise<
    Record<string, string | string[] | undefined>
  >;
}) {

  const administrator =
    await requirePermission('moderation.read');

  const { resourceType, resourceId } = await params;

  if (
    !isModerationResource(resourceType) ||
    !isUuid(resourceId)
  ) {
    notFound();
  }

  const config = moderationResources[resourceType];
  const permissions = administrator.session.permissions;

  const canReadResource =
    permissions.includes(config.read);

  const canReadAudit =
    permissions.includes('audit.read');

  if (!canReadResource && !canReadAudit) {
    redirect('/forbidden');
  }

  const canModerate =
    canReadResource &&
    permissions.includes(config.write);

  const query = await searchParams;

  const requestedPage = Number(
    typeof query.page === 'string'
      ? query.page
      : '1'
  );

  const page = Number.isSafeInteger(requestedPage)
    ? Math.max(1, Math.min(requestedPage, 20001))
    : 1;

  const details = await getModerationDetails(
    resourceType,
    resourceId,
    50,
    (page - 1) * 50
  );

  const totalPages = Math.max(
    1,
    Math.ceil(details.total / 50)
  );

  const destination =
    `/moderation/${resourceType}/${resourceId}`;

  if (page > totalPages) {
    redirect(`${destination}?page=${totalPages}`);
  }

  const error = typeof query.error === 'string'
    ? query.error
    : '';

  return (

    <>

      {resourceType === 'identity' && canReadResource ? (

        <Link
          href={`/creators/${resourceId}`}
          className="text-link"
        >
          Back to creator
        </Link>

      ) : permissions.includes('profiles.read') ? (

        <Link href="/creators" className="text-link">
          Back to creators
        </Link>

      ) : (

        <Link href="/audit" className="text-link">
          Back to audit logs
        </Link>

      )}
      <div className="moderation-centre-back">

        <Link
          href="/moderation"
          className="text-link"
        >
          Back to Moderation Centre
        </Link>

      </div>

      <div className="page-heading account-heading">

        <div>

          <h1>Content moderation</h1>

          <p className="description">
            {config.label}
          </p>

          <code className="moderation-resource-id">
            {resourceId}
          </code>

        </div>

        <RefreshButton />

      </div>

      {Object.hasOwn(errors, error) && (

        <div className="error-message" role="alert">
          {errors[error]}
        </div>

      )}

      <div className="metric-grid">

        <MetricCard
          label="Direct restriction"
          value={details.restricted ? 'Active' : 'None'}
          tone={details.restricted ? 'danger' : 'success'}
        />

        <MetricCard
          label="Historical restrictions"
          value={details.total}
        />

      </div>

      <section className="admin-panel">

        <div className="panel-heading">

          <h2>Current moderation status</h2>

          <span className={
            `status-label status-${
              details.restricted
                ? 'critical'
                : 'passed'
            }`
          }>

            {details.restricted
              ? 'Restricted'
              : 'No direct restriction'}

          </span>

        </div>

        <p className="description">
          {config.impact}
        </p>

        <p className="description">
          This status describes the direct restriction on
          this resource. It does not establish effective
          public visibility or parent-resource eligibility.
        </p>

        {details.active_restriction_id && (

          <div className="account-detail-row">

            <span>Active restriction ID</span>

            <strong>
              {details.active_restriction_id}
            </strong>

          </div>

        )}

        {canModerate ? (

          <ModerationForm
            key={
              details.active_restriction_id ??
              'unrestricted'
            }
            resourceType={resourceType}
            resourceId={resourceId}
            restricted={details.restricted}
            activeRestrictionId={
              details.active_restriction_id
            }
            impact={config.impact}
          />

        ) : (

          <p className="description">
            Your current permissions allow inspection only.
          </p>

        )}

      </section>

      <section className="admin-panel">

        <h2>Moderation history</h2>

        {!details.history.length && (

          <div className="empty-state">
            No administrative restrictions recorded.
          </div>

        )}

        {details.history.map(record => (

          <article
            key={record.id}
            className="moderation-history-record"
          >

            <div className="panel-heading">

              <strong>
                Administrative restriction
              </strong>

              <span className={
                `status-label status-${
                  record.restored_at
                    ? 'passed'
                    : 'critical'
                }`
              }>

                {record.restored_at
                  ? 'Restored'
                  : 'Active'}

              </span>

            </div>

            <p className="table-secondary">
              {record.id}
            </p>

            <div className="moderation-history-block">

              <h3>Restriction applied</h3>

              <p>{record.reason}</p>

              <p className="description">

                {record.restricted_by_email ??
                  record.restricted_by}

                {' - '}

                {formatDate(record.restricted_at)}

              </p>

            </div>

            {record.restored_at && (

              <div className="moderation-history-block">

                <h3>Content restored</h3>

                <p>{record.restoration_reason}</p>

                <p className="description">

                  {record.restored_by_email ??
                    record.restored_by}

                  {' - '}

                  {formatDate(record.restored_at)}

                </p>

              </div>

            )}

          </article>

        ))}

        <div className="pagination">

          <span>
            Page {page} of {totalPages}
          </span>

          <div className="pagination-actions">

            {page > 1 && (

              <Link
                href={`${destination}?page=${page - 1}`}
                className="secondary-button"
              >
                Previous
              </Link>

            )}

            {page < totalPages && (

              <Link
                href={`${destination}?page=${page + 1}`}
                className="secondary-button"
              >
                Next
              </Link>

            )}

          </div>

        </div>

        {canReadAudit && (

          <Link
            className="text-link"
            href={`/audit?search=${encodeURIComponent(resourceId)}&resource=${resourceType}`}
          >
            Inspect related administrative audit events
          </Link>

        )}

      </section>

      <section className="admin-panel">

        <h2>Enforcement notes</h2>

        <p className="description">
          Active content owners retain management access.
          Existing signed media URLs may remain valid
          until expiration. Moderation does not delete
          content or prevent all forms of re-uploading.
        </p>

      </section>

    </>
  );
}