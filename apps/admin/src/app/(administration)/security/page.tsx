import Link from 'next/link';

import { requirePermission } from '@/lib/admin-auth';

import {
  getRoleCatalogue,
  listRoleAssignments,
} from '@/lib/security';

import { listUsers } from '@/lib/users';
import { formatDate } from '@/lib/format';

import MetricCard from '@/components/MetricCard';
import RefreshButton from '@/components/RefreshButton';
import RoleAssignmentForm from
  '@/components/RoleAssignmentForm';

export const dynamic = 'force-dynamic';

const PAGE_SIZE = 50;

const errors: Record<string, string> = {
  invalid: 'The requested role operation is invalid.',
  self: 'You cannot modify your own administrative assignments.',
  forbidden: 'The operation was denied by administrative security policy.',
  reason: 'Enter a reason between 10 and 1000 characters.',
  confirmation: 'Explicit confirmation is required.',
  expiration: 'Enter a valid future expiration date and time.',
  duplicate: 'This role is already assigned. Change its expiration instead.',
  stale: 'The assignment has changed. Review its current state and retry.',
  missing: 'The requested account or assignment was not found.',
  operation: 'The operation could not be confirmed. Refresh and inspect the current assignments before retrying.',
};

function readParam(
  value: string | string[] | undefined
): string {

  return typeof value === 'string'
    ? value.trim().slice(0, 200)
    : '';
}

export default async function SecurityPage({
  searchParams,
}: {
  searchParams: Promise<
    Record<string, string | string[] | undefined>
  >;
}) {

  const administrator =
    await requirePermission('roles.read');

  const params = await searchParams;

  const canManage =
    administrator.session.permissions.includes(
      'roles.manage'
    ) &&
    administrator.session.roles.some(
      role => role.code === 'super_admin'
    );

  const canReadUsers =
    administrator.session.permissions.includes(
      'users.read'
    );

  const catalogue = await getRoleCatalogue();

  const search = readParam(params.search);
  const requestedRole = readParam(params.role);
  const requestedStatus = readParam(params.status);
  const targetSearch = readParam(params.targetSearch);

  const role = catalogue.roles.some(
    item => item.code === requestedRole
  )
    ? requestedRole
    : '';

  const status = [
    'active',
    'expired',
    'restricted',
  ].includes(requestedStatus)
    ? requestedStatus
    : '';

  const parsedPage = Number(
    readParam(params.page) || '1'
  );

  const page = Number.isSafeInteger(parsedPage)
    ? Math.max(1, Math.min(parsedPage, 20001))
    : 1;

  const [directory, accountResults] =
    await Promise.all([

      listRoleAssignments({
        search,
        role,
        status,
        limit: PAGE_SIZE,
        offset: (page - 1) * PAGE_SIZE,
      }),

      canManage && canReadUsers

        ? listUsers({
            search: targetSearch,
            status: 'active',
            limit: 25,
            offset: 0,
          })

        : Promise.resolve(null),

    ]);

  const accounts = accountResults?.users.filter(
    user => user.id !== administrator.session.user_id
  ) ?? [];

  const activeAssignments = catalogue.roles.reduce(
    (sum, item) => sum + item.active_assignments,
    0
  );

  const totalPages = Math.max(
    1,
    Math.ceil(directory.total / PAGE_SIZE)
  );

  function pageUrl(targetPage: number) {

    const query = new URLSearchParams();

    if (search) query.set('search', search);
    if (role) query.set('role', role);
    if (status) query.set('status', status);
    if (targetSearch) {
      query.set('targetSearch', targetSearch);
    }

    query.set('page', String(targetPage));

    return `/security?${query.toString()}`;
  }

  const error = readParam(params.error);
  const success = readParam(params.success);

  return (
    <>

      <div className="page-heading">
        <div>
          <h1>Security and roles</h1>

          <p className="description">
            Manage privileged access and inspect
            administrative permissions.
          </p>
        </div>

        <RefreshButton />
      </div>

      {Object.hasOwn(errors, error) && (

        <div className="error-message" role="alert">
          {errors[error]}
        </div>

      )}

      {['assign', 'renew', 'revoke'].includes(success) && (

        <div className="success-message" role="status">
          Review the current assignments and audit history
          to confirm the requested privilege change.
        </div>

      )}

      <div className="metric-grid">

        <MetricCard
          label="System roles"
          value={catalogue.roles.length}
        />

        <MetricCard
          label="Defined permissions"
          value={catalogue.permission_count}
        />

        <MetricCard
          label="Active role assignments"
          value={activeAssignments}
        />

      </div>

      {canManage && canReadUsers && (

        <section className="admin-panel">

          <h2>Grant administrative access</h2>

          <p className="description">
            Find an existing active application account
            and assign an administrative role.
          </p>

          <form
            action="/security"
            method="get"
            className="directory-filters"
          >

            <input
              name="targetSearch"
              type="search"
              defaultValue={targetSearch}
              maxLength={200}
              placeholder="Search target account..."
              aria-label="Search target account"
            />

            <button className="secondary-button">
              Find accounts
            </button>

          </form>

          <p className="description">
            {accounts.length} eligible accounts displayed
            from up to 25 matching active accounts.
            Refine the search to find other accounts.
          </p>

          {accounts.length > 0 ? (

            <RoleAssignmentForm
              key={targetSearch}
              roles={catalogue.roles}
              accounts={accounts}
            />

          ) : (

            <p className="description">
              No eligible target accounts found.
            </p>

          )}

        </section>

      )}

      <section className="admin-panel">

        <h2>Administrator assignments</h2>

        <form
          action="/security"
          method="get"
          className="directory-filters"
        >

          <input
            name="search"
            type="search"
            defaultValue={search}
            maxLength={200}
            placeholder="Search administrator..."
            aria-label="Search administrator assignments"
          />

          <select
            name="role"
            defaultValue={role}
            aria-label="Filter role"
          >
            <option value="">All roles</option>

            {catalogue.roles.map(item => (
              <option
                key={item.code}
                value={item.code}
              >
                {item.name}
              </option>
            ))}
          </select>

          <select
            name="status"
            defaultValue={status}
            aria-label="Filter assignment status"
          >
            <option value="">All statuses</option>
            <option value="active">Active</option>
            <option value="expired">Expired</option>
            <option value="restricted">Restricted</option>
          </select>

          <button className="primary-button">
            Search
          </button>

          <Link
            href="/security"
            className="secondary-button"
          >
            Reset
          </Link>

        </form>

        <p className="directory-summary">
          {directory.total} matching role assignments
        </p>

        {directory.assignments.map(assignment => {

          const isSelf =
            assignment.user_id ===
            administrator.session.user_id;

          return (

            <article
              className="security-assignment"
              key={`${assignment.user_id}:${assignment.role_id}`}
            >

              <div className="panel-heading">

                <div>

                  <strong>
                    {assignment.email ?? assignment.user_id}
                  </strong>

                  <p className="description">
                    {assignment.role_name}
                  </p>

                </div>

                <span className={
                  `status-label status-${
                    assignment.assignment_status === 'active'
                      ? 'passed'
                      : assignment.assignment_status === 'expired'
                        ? 'warning'
                        : 'critical'
                  }`
                }>
                  {assignment.assignment_status}
                </span>

              </div>

              <div className="account-detail-row">
                <span>Assigned</span>
                <strong>
                  {formatDate(assignment.assigned_at)}
                </strong>
              </div>

              <div className="account-detail-row">
                <span>Expiration</span>
                <strong>
                  {assignment.expires_at
                    ? formatDate(assignment.expires_at)
                    : 'Permanent'}
                </strong>
              </div>

              <div className="account-detail-row">
                <span>Assigned by</span>
                <strong>
                  {assignment.assigned_by_email ??
                    assignment.assigned_by ??
                    'Database bootstrap'}
                </strong>
              </div>

              <div className="account-detail-row">
                <span>Account status</span>
                <strong>{assignment.account_status}</strong>
              </div>

              <div className="security-actions">

                {canReadUsers && (
                  <Link
                    href={`/users/${assignment.user_id}`}
                    className="text-link"
                  >
                    Inspect account
                  </Link>
                )}

                {isSelf ? (

                  <p className="description">
                    Your own assignment is protected.
                  </p>

                ) : canManage ? (

                  <>
                    {assignment.role_code !== 'super_admin' &&
                     assignment.account_status === 'active' && (

                      <RoleAssignmentForm
                        key={`renew:${assignment.assigned_at}`}
                        roles={catalogue.roles}
                        assignment={assignment}
                        operation="renew"
                      />

                    )}

                    <RoleAssignmentForm
                      key={`revoke:${assignment.assigned_at}`}
                      roles={catalogue.roles}
                      assignment={assignment}
                      operation="revoke"
                    />
                  </>

                ) : null}

              </div>

            </article>

          );
        })}

        {!directory.assignments.length && (
          <div className="empty-state">
            No matching administrative assignments.
          </div>
        )}

        <div className="pagination">

          <span>
            Page {page} of {totalPages}
          </span>

          <div className="pagination-actions">

            {page > 1 && (
              <Link
                href={pageUrl(page - 1)}
                className="secondary-button"
              >
                Previous
              </Link>
            )}

            {page < totalPages && (
              <Link
                href={pageUrl(page + 1)}
                className="secondary-button"
              >
                Next
              </Link>
            )}

          </div>
        </div>

      </section>

      <section className="admin-panel">

        <h2>System roles and permissions</h2>

        {catalogue.roles.map(item => (

          <details
            key={item.code}
            className="system-role"
          >

            <summary>

              <div>
                <strong>{item.name}</strong>

                <span className="table-secondary">
                  {item.code}
                </span>
              </div>

              <span className="description">
                {item.permissions.length} permissions
              </span>

            </summary>

            <p className="description">
              {item.description}
            </p>

            <p className="description">
              Active assignments: {item.active_assignments}
            </p>

            <div className="role-permission-track">

              <div style={{
                width: `${
                  catalogue.permission_count
                    ? item.permissions.length /
                      catalogue.permission_count * 100
                    : 0
                }%`,
              }} />

            </div>

            {item.permissions.map(permission => (

              <div
                key={permission.code}
                className="role-permission-row"
              >

                <code>{permission.code}</code>

                <span>{permission.description}</span>

              </div>

            ))}

          </details>

        ))}

      </section>

      <section className="admin-panel">

        <h2>Your effective permissions</h2>

        <p className="description">
          Effective permissions combine all your current
          administrative role assignments.
        </p>

        <div className="permission-grid">

          {administrator.session.permissions.map(
            permission => (
              <span
                className="permission-label"
                key={permission}
              >
                {permission}
              </span>
            )
          )}

        </div>

      </section>

      <section className="admin-panel">

        <h2>Privileged access policy</h2>

        <p className="description">
          Administrative role changes require explicit
          confirmation and a recorded reason.
          Self-modification is prohibited.
          The last permanent active Super Administrator
          is protected by the database management engine.
        </p>

        <p className="description">
          Role definitions are system-managed.
          Expired assignments remain available for
          inspection, renewal or revocation.
        </p>

      </section>

    </>
  );
}