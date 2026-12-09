import Link from 'next/link';
import { notFound } from 'next/navigation';

import { requirePermission } from '@/lib/admin-auth';

import {
  getUserDetails,
  getUserAuditHistory,
} from '@/lib/users';

import {
  formatDate,
  isUuid,
} from '@/lib/format';

import AccountStatus from '@/components/AccountStatus';
import AccountStatusForm from '@/components/AccountStatusForm';
import MetricCard from '@/components/MetricCard';
import RefreshButton from '@/components/RefreshButton';

export const dynamic = 'force-dynamic';

const errors: Record<string, string> = {
  reason: 'A reason between 10 and 1000 characters is required.',
  confirmation: 'You must confirm the operation.',
  transition: 'The requested account status change is invalid.',
  stale: 'The account status has changed. Review the current status and retry.',
  forbidden: 'This account cannot be modified through your administrative permissions.',
  operation: 'The operation failed. Refresh the account and verify its status before retrying.',
};

function Detail({
  label,
  value,
}: {
  label: string;
  value: React.ReactNode;
}) {
  return (
    <div className="account-detail-row">
      <span>{label}</span>
      <strong>{value ?? 'Not recorded'}</strong>
    </div>
  );
}

export default async function UserDetailsPage({
  params,
  searchParams,
}: {
  params: Promise<{ userId: string }>;
  searchParams: Promise<{
    success?: string;
    error?: string;
    auditPage?: string;
  }>;
}) {

  const administrator =
    await requirePermission('users.read');

  const { userId } = await params;

  if (!isUuid(userId)) {
    notFound();
  }

  const query = await searchParams;

  const parsedAuditPage = Number(query.auditPage ?? '1');

  const auditPage = Number.isSafeInteger(parsedAuditPage)
    ? Math.max(1, Math.min(parsedAuditPage, 20001))
    : 1;

  const canReadAudit =
    administrator.session.permissions.includes(
      'audit.read'
    );

  const [details, audit] = await Promise.all([
    getUserDetails(userId),
    canReadAudit
      ? getUserAuditHistory(userId, (auditPage - 1) * 50)
      : Promise.resolve(null),
  ]);

  const account = details.account;
  const auth = details.authentication;
  const profile = details.profile;

  const isSelf =
    account.id === administrator.session.user_id;

  const hasPrivilegedAssignment =
    details.has_admin_assignment ||
    (details.administrative_roles?.length ?? 0) > 0;

  const canSuspend =
    administrator.session.permissions.includes(
      'users.suspend'
    );

  const canReactivate =
    administrator.session.permissions.includes(
      'users.reactivate'
    );

  const showStatusAction =
    !isSelf &&
    !hasPrivilegedAssignment &&
    (
      (account.status === 'active' && canSuspend) ||
      (account.status === 'suspended' && canReactivate)
    );

  const errorMessage =
    typeof query.error === 'string'
      ? errors[query.error]
      : undefined;

  return (
    <>
      <Link href="/users" className="text-link">
        Back to users
      </Link>

      <div className="page-heading account-heading">

        <div>
          <h1>{auth.email ?? 'User account'}</h1>

          <p className="description">
            {profile
              ? `${profile.display_name} - @${profile.handle}`
              : 'Creator profile not created'}
          </p>

          <AccountStatus status={account.status} />
        </div>

        <RefreshButton />

      </div>

      {errorMessage && (
        <div className="error-message" role="alert">
          {errorMessage}
        </div>
      )}

      {(query.success === 'active' ||
        query.success === 'suspended') &&
        query.success === account.status && (

        <div className="success-message" role="status">
          Current account status: {account.status}.
          Review administrative history for recorded changes.
        </div>

      )}

      <div className="metric-grid">

        <MetricCard
          label="Portfolio projects"
          value={details.portfolio.total}
        />

        <MetricCard
          label="Published projects"
          value={details.portfolio.published}
        />

        <MetricCard
          label="Media records"
          value={
            details.media.identity_media +
            details.media.portfolio_media
          }
        />

      </div>

      <div className="panel-grid">

        <section className="admin-panel">

          <h2>Application account</h2>

          <Detail label="User ID" value={account.id} />

          <Detail
            label="Account status"
            value={
              <AccountStatus status={account.status} />
            }
          />

          <Detail
            label="Created"
            value={formatDate(account.created_at)}
          />

          <Detail
            label="Last updated"
            value={formatDate(account.updated_at)}
          />

        </section>

        <section className="admin-panel">

          <h2>Authentication metadata</h2>

          <Detail
            label="Authentication subject"
            value={account.auth_subject}
          />

          <Detail label="Email address" value={auth.email} />

          <Detail
            label="Email confirmation"
            value={
              auth.email_confirmed_at
                ? formatDate(auth.email_confirmed_at)
                : 'Not confirmed'
            }
          />

          <Detail
            label="Last sign-in"
            value={formatDate(auth.last_sign_in_at)}
          />

          <Detail
            label="Authentication record created"
            value={formatDate(auth.created_at)}
          />

          <Detail
            label="Authentication record updated"
            value={formatDate(auth.updated_at)}
          />

        </section>

      </div>

      <section className="admin-panel">

        <h2>Creator profile</h2>

        {profile ? (

          <>
            <Detail
              label="Identity ID"
              value={profile.identity_id}
            />

            <Detail
              label="Display name"
              value={profile.display_name}
            />

            <Detail label="Handle" value={`@${profile.handle}`} />
            <Detail label="Headline" value={profile.headline} />
            <Detail label="City" value={profile.city} />
            <Detail label="Country" value={profile.country_code} />
            <Detail label="Profile status" value={profile.status} />
            <Detail label="Visibility" value={profile.audience} />

            <Detail
              label="Availability"
              value={profile.availability}
            />

            <Detail
              label="Created"
              value={formatDate(profile.created_at)}
            />

            <Detail
              label="Updated"
              value={formatDate(profile.updated_at)}
            />
          </>

        ) : (

          <p className="description">
            This account has not created a professional
            profile. No corrective action is required.
          </p>

        )}

      </section>

      <div className="panel-grid">

        <section className="admin-panel">

          <h2>Portfolio statistics</h2>

          <Detail
            label="Published projects"
            value={details.portfolio.published}
          />

          <Detail
            label="Draft projects"
            value={details.portfolio.draft}
          />

          <Detail
            label="Archived projects"
            value={details.portfolio.archived}
          />

        </section>

        <section className="admin-panel">

          <h2>Media statistics</h2>

          <Detail
            label="Profile media"
            value={details.media.identity_media}
          />

          <Detail
            label="Portfolio media"
            value={details.media.portfolio_media}
          />

        </section>

      </div>

      <section className="admin-panel">

        <h2>Administrative assignments</h2>

        {details.administrative_roles === null ? (

          <p className="description">
            Detailed role inspection is not permitted
            by your administrative role.
          </p>

        ) : details.administrative_roles.length === 0 ? (

          <p className="description">
            No administrative roles assigned.
          </p>

        ) : (

          details.administrative_roles.map(role => (

            <div className="assignment-record" key={role.code}>

              <strong>{role.name}</strong>

              <Detail label="Role code" value={role.code} />

              <Detail
                label="Assigned"
                value={formatDate(role.assigned_at)}
              />

              <Detail
                label="Expires"
                value={
                  role.expires_at
                    ? formatDate(role.expires_at)
                    : 'No expiration'
                }
              />

              <Detail
                label="Assignment status"
                value={role.expired ? 'Expired' : 'Current'}
              />

            </div>

          ))

        )}

      </section>

      <section className="admin-panel">

        <h2>Account management</h2>

        {showStatusAction &&
         (account.status === 'active' ||
          account.status === 'suspended') ? (

          <AccountStatusForm
            userId={account.id}
            email={auth.email ?? account.id}
            status={account.status}
          />

        ) : (

          <p className="description">

            {isSelf
              ? 'Administrators cannot modify their own account status.'
              : hasPrivilegedAssignment
                ? 'Privileged accounts require a separate security workflow.'
                : account.status === 'deactivated'
                  ? 'Deactivated accounts require a separate recovery workflow.'
                  : 'Your administrative role does not permit this account status change.'}

          </p>

        )}

      </section>

      {audit && (

        <section className="admin-panel">

          <div className="panel-heading">
            <h2>Administrative history</h2>
            <span className="description">
              {audit.total} events
            </span>
          </div>

          {audit.events.length === 0 ? (

            <p className="description">
              No administrative events recorded on this page.
            </p>

          ) : (

            audit.events.map(event => (

              <article
                className="audit-event"
                key={event.id}
              >

                <div className="panel-heading">
                  <strong>{event.action}</strong>

                  <span className="table-secondary">
                    {formatDate(event.created_at)}
                  </span>
                </div>

                <Detail
                  label="Administrator"
                  value={
                    event.actor_email ??
                    event.actor_user_id ??
                    'System or database bootstrap'
                  }
                />

                <Detail
                  label="Reason"
                  value={event.reason}
                />

                <details className="audit-values">

                  <summary>View recorded changes</summary>

                  <p>Previous values</p>

                  <pre>
                    {JSON.stringify(
                      event.previous_values,
                      null,
                      2
                    )}
                  </pre>

                  <p>New values</p>

                  <pre>
                    {JSON.stringify(
                      event.new_values,
                      null,
                      2
                    )}
                  </pre>

                </details>

              </article>

            ))

          )}

          <div className="pagination">

            <span>
              Page {auditPage} of{' '}
              {Math.max(1, Math.ceil(audit.total / 50))}
            </span>

            <div className="pagination-actions">

              {auditPage > 1 && (
                <Link
                  href={`/users/${userId}?auditPage=${auditPage - 1}`}
                  className="secondary-button"
                >
                  Previous
                </Link>
              )}

              {auditPage * 50 < audit.total && (
                <Link
                  href={`/users/${userId}?auditPage=${auditPage + 1}`}
                  className="secondary-button"
                >
                  Next
                </Link>
              )}

            </div>

          </div>

        </section>

      )}

    </>
  );
}