import Link from 'next/link';

import { requirePermission } from '@/lib/admin-auth';
import { listUsers } from '@/lib/users';
import { formatDate } from '@/lib/format';

import AccountStatus from '@/components/AccountStatus';
import RefreshButton from '@/components/RefreshButton';

import type { AccountStatus as Status } from '@/types/users';

export const dynamic = 'force-dynamic';

const PAGE_SIZE = 25;

export default async function UsersPage({
  searchParams,
}: {
  searchParams: Promise<{
    search?: string;
    status?: string;
    page?: string;
  }>;
}) {

  await requirePermission('users.read');

  const params = await searchParams;

  const search =
    typeof params.search === 'string'
      ? params.search.trim().slice(0, 200)
      : '';

  const status = (
    ['active', 'suspended', 'deactivated']
      .includes(params.status ?? '')
      ? params.status
      : undefined
  ) as Status | undefined;

  const parsedPage = Number(params.page ?? '1');

  const page = Number.isSafeInteger(parsedPage)
    ? Math.max(1, Math.min(parsedPage, 40001))
    : 1;

  const directory = await listUsers({
    search,
    status,
    limit: PAGE_SIZE,
    offset: (page - 1) * PAGE_SIZE,
  });

  const totalPages = Math.max(
    1,
    Math.ceil(directory.total / PAGE_SIZE)
  );

  function pageUrl(targetPage: number) {

    const query = new URLSearchParams();

    if (search) query.set('search', search);
    if (status) query.set('status', status);

    query.set('page', String(targetPage));

    return `/users?${query.toString()}`;
  }

  return (
    <>
      <div className="page-heading">

        <div>
          <h1>Users</h1>

          <p className="description">
            Inspect registered accounts and manage
            platform eligibility.
          </p>
        </div>

        <RefreshButton />

      </div>

      <section className="admin-panel">

        <form action="/users" method="get" className="directory-filters">

          <input
            name="search"
            type="search"
            defaultValue={search}
            maxLength={200}
            aria-label="Search users"
            placeholder="Search email, name, handle or ID..."
          />

          <select
            name="status"
            defaultValue={status ?? ''}
            aria-label="Filter account status"
          >
            <option value="">All statuses</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
            <option value="deactivated">Deactivated</option>
          </select>

          <button className="primary-button">
            Search
          </button>

          <Link href="/users" className="secondary-button">
            Reset
          </Link>

        </form>

        <div className="directory-summary">
          {directory.total.toLocaleString('en-ZA')} matching accounts
        </div>

        <div className="table-scroll">

          <table className="data-table user-table">

            <thead>
              <tr>
                <th>Account</th>
                <th>Creator profile</th>
                <th>Status</th>
                <th>Administrative access</th>
                <th>Last sign-in</th>
                <th>Action</th>
              </tr>
            </thead>

            <tbody>

              {directory.users.map(user => (

                <tr key={user.id}>

                  <td>
                    <strong>
                      {user.email ?? 'No email'}
                    </strong>

                    <span className="table-secondary">
                      Registered {formatDate(user.created_at)}
                    </span>
                  </td>

                  <td>
                    {user.display_name ?? 'Not created'}

                    {user.handle && (
                      <span className="table-secondary">
                        @{user.handle}
                      </span>
                    )}
                  </td>

                  <td>
                    <AccountStatus status={user.status} />
                  </td>

                  <td>
                    {user.has_admin_assignment
                      ? 'Assigned'
                      : 'No active assignment'}
                  </td>

                  <td>
                    {formatDate(user.last_sign_in_at)}
                  </td>

                  <td>
                    <Link
                      href={`/users/${user.id}`}
                      className="text-link"
                    >
                      Inspect
                    </Link>
                  </td>

                </tr>

              ))}

              {!directory.users.length && (
                <tr>
                  <td colSpan={6}>
                    <div className="empty-state">
                      No accounts match your search.
                    </div>
                  </td>
                </tr>
              )}

            </tbody>

          </table>

        </div>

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
    </>
  );
}