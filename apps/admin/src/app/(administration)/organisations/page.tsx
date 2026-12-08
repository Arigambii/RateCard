import Link from 'next/link';
import { redirect } from 'next/navigation';

import { requirePermission } from '@/lib/admin-auth';

import {
  listOrganisations,
  getOrganisationStatistics,
} from '@/lib/organisations';

import { formatDate } from '@/lib/format';

import OrganisationMetrics from
  '@/components/OrganisationMetrics';

import OwnershipStatus from
  '@/components/OwnershipStatus';

import ProfileStatus from
  '@/components/ProfileStatus';

import RefreshButton from
  '@/components/RefreshButton';

export const dynamic = 'force-dynamic';

const PAGE_SIZE = 25;
const MAX_PAGE = 40001;

function readParam(
  value: string | string[] | undefined
): string {

  return typeof value === 'string'
    ? value.trim().slice(0, 200)
    : '';
}

function allowed(
  value: string,
  choices: string[]
): string {

  return choices.includes(value)
    ? value
    : '';
}

export default async function OrganisationsPage({
  searchParams,
}: {
  searchParams: Promise<
    Record<string, string | string[] | undefined>
  >;
}) {

  const administrator =
    await requirePermission('organisations.read');

  const permissions =
    administrator.session.permissions;

  const canReadUsers =
    permissions.includes('users.read');

  const canReadPortfolios =
    permissions.includes('portfolios.read');

  const canReadMedia =
    permissions.includes('media.read');

  const query = await searchParams;

  const search = readParam(query.search);

  const status = allowed(
    readParam(query.status),
    ['draft', 'published', 'archived']
  );

  const audience = allowed(
    readParam(query.audience),
    ['public', 'connections', 'private']
  );

  const ownership = allowed(
    readParam(query.ownership),
    ['healthy', 'missing_owner']
  );

  const requestedPage = Number(
    readParam(query.page) || '1'
  );

  const page = Number.isSafeInteger(requestedPage)
    ? Math.max(1, Math.min(requestedPage, MAX_PAGE))
    : 1;

  function pageUrl(targetPage: number) {

    const params = new URLSearchParams();

    if (search) params.set('search', search);
    if (status) params.set('status', status);
    if (audience) params.set('audience', audience);
    if (ownership) params.set('ownership', ownership);

    params.set('page', String(targetPage));

    return `/organisations?${params.toString()}`;
  }

  const [directory, statistics] = await Promise.all([

    listOrganisations({
      search,
      status,
      audience,
      ownership,
      limit: PAGE_SIZE,
      offset: (page - 1) * PAGE_SIZE,
    }),

    getOrganisationStatistics(),

  ]);

  const totalPages = Math.max(
    1,
    Math.min(
      MAX_PAGE,
      Math.ceil(directory.total / PAGE_SIZE)
    )
  );

  if (page > totalPages) {
    redirect(pageUrl(totalPages));
  }

  return (

    <>

      <div className="page-heading">

        <div>

          <h1>Organisations</h1>

          <p className="description">
            Inspect businesses, brands, memberships
            and organisation ownership integrity.
          </p>

        </div>

        <RefreshButton />

      </div>

      <OrganisationMetrics
        metrics={[

          {
            label: 'Total organisations',
            value: statistics.total,
          },

          {
            label: 'Published identities',
            value: statistics.published,
          },

          {
            label: 'Draft identities',
            value: statistics.draft,
          },

          {
            label: 'Archived identities',
            value: statistics.archived,
          },

          {
            label: 'Active memberships',
            value: statistics.active_memberships,
          },

          {
            label: 'Pending memberships',
            value: statistics.pending_memberships,
          },

          {
            label: 'Revoked memberships',
            value: statistics.revoked_memberships,
          },

          {
            label: 'Without eligible owners',
            value: statistics.without_eligible_owners,
            warning: statistics.without_eligible_owners > 0,
          },

          {
            label: 'Restricted active members',
            value: statistics.restricted_active_memberships,
            warning:
              statistics.restricted_active_memberships > 0,
          },

        ]}
      />

      {statistics.without_eligible_owners > 0 && (

        <section className="admin-panel">

          <h2>Ownership issues detected</h2>

          <p className="description">
            Some organisations have no active owner
            with an eligible application account.
          </p>

          <Link
            href="/organisations?ownership=missing_owner"
            className="secondary-button"
          >
            Review ownership issues
          </Link>

        </section>

      )}

      <section className="admin-panel">

        <h2>Organisation directory</h2>

        <form
          action="/organisations"
          method="get"
          className="audit-filter-form"
        >

          <div className="audit-search-field">

            <label htmlFor="organisation-search">
              Search organisations
            </label>

            <input
              id="organisation-search"
              name="search"
              type="search"
              maxLength={200}
              defaultValue={search}
              placeholder={
                canReadUsers
                  ? 'Name, handle, website or member email...'
                  : 'Name, handle or website...'
              }
            />

          </div>

          <div className="audit-filter-grid">

            <label>

              Publication status

              <select name="status" defaultValue={status}>

                <option value="">All statuses</option>
                <option value="published">Published</option>
                <option value="draft">Draft</option>
                <option value="archived">Archived</option>

              </select>

            </label>

            <label>

              Audience

              <select
                name="audience"
                defaultValue={audience}
              >

                <option value="">All audiences</option>
                <option value="public">Public</option>
                <option value="connections">Connections</option>
                <option value="private">Private</option>

              </select>

            </label>

            <label>

              Ownership health

              <select
                name="ownership"
                defaultValue={ownership}
              >

                <option value="">All organisations</option>
                <option value="healthy">Healthy ownership</option>
                <option value="missing_owner">
                  Missing eligible owner
                </option>

              </select>

            </label>

          </div>

          <div className="action-buttons">

            <button
              type="submit"
              className="primary-button"
            >
              Apply filters
            </button>

            <Link
              href="/organisations"
              className="secondary-button"
            >
              Reset
            </Link>

          </div>

        </form>

        <p className="directory-summary">

          {directory.total.toLocaleString('en-ZA')}
          {' '}matching organisations

        </p>

        <div className="table-scroll">

          <table className="data-table organisation-table">

            <thead>

              <tr>

                <th>Organisation</th>
                <th>Status</th>
                <th>Audience</th>
                <th>Memberships</th>
                <th>Ownership</th>

                {canReadPortfolios && <th>Projects</th>}
                {canReadMedia && <th>Profile media</th>}

                <th>Action</th>

              </tr>

            </thead>

            <tbody>

              {directory.organisations.map(item => (

                <tr key={item.identity_id}>

                  <td>

                    <strong>{item.display_name}</strong>

                    <span className="table-secondary">
                      @{item.handle}
                    </span>

                    <span className="table-secondary">
                      {item.legal_name}
                    </span>

                    {item.country_code && (

                      <span className="table-secondary">
                        {item.country_code}
                      </span>

                    )}

                  </td>

                  <td>

                    <ProfileStatus
                      status={item.identity_status}
                    />

                  </td>

                  <td>{item.audience}</td>

                  <td>

                    {item.active_members} active

                    <span className="table-secondary">
                      {item.pending_members} pending
                    </span>

                  </td>

                  <td>

                    <OwnershipStatus
                      eligibleOwners={item.eligible_owners}
                    />

                    <span className="table-secondary">
                      {item.eligible_owners} eligible owners
                    </span>

                  </td>

                  {canReadPortfolios && (

                    <td>
                      {item.portfolio_count ?? 'Unavailable'}
                    </td>

                  )}

                  {canReadMedia && (

                    <td>
                      {item.identity_media_count ?? 'Unavailable'}
                    </td>

                  )}

                  <td>

                    <Link
                      className="text-link"
                      href={`/organisations/${item.identity_id}`}
                    >
                      Inspect
                    </Link>

                  </td>

                </tr>

              ))}

              {!directory.organisations.length && (

                <tr>

                  <td colSpan={
                    6 +
                    Number(canReadPortfolios) +
                    Number(canReadMedia)
                  }>

                    <div className="empty-state">
                      No organisations match your filters.
                    </div>

                  </td>

                </tr>

              )}

            </tbody>

          </table>

        </div>

        <div className="pagination">

          <span>Page {page} of {totalPages}</span>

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

        <p className="description">
          Last retrieved: {formatDate(directory.generated_at)}
        </p>

      </section>

    </>

  );
}