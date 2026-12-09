import Link from 'next/link';
import { requirePermission } from '@/lib/admin-auth';

import {
  getCreatorFilters,
  listCreators,
} from '@/lib/creators';

import {
  formatDate,
  isUuid,
} from '@/lib/format';

import MetricCard from '@/components/MetricCard';
import RefreshButton from '@/components/RefreshButton';
import ProfileStatus from '@/components/ProfileStatus';

export const dynamic = 'force-dynamic';

const PAGE_SIZE = 25;

function readParam(
  value: string | string[] | undefined
): string {
  return typeof value === 'string'
    ? value.trim().slice(0, 200)
    : '';
}

function permittedValue(
  value: string,
  permitted: string[]
): string {
  return permitted.includes(value) ? value : '';
}

export default async function CreatorsPage({
  searchParams,
}: {
  searchParams: Promise<
    Record<string, string | string[] | undefined>
  >;
}) {

  const administrator =
    await requirePermission('profiles.read');

  const permissions =
    administrator.session.permissions;

  const canReadUsers =
    permissions.includes('users.read');

  const canReadPortfolios =
    permissions.includes('portfolios.read');

  const canReadMedia =
    permissions.includes('media.read');

  const params = await searchParams;

  const search = readParam(params.search);

  const status = permittedValue(
    readParam(params.status),
    ['draft', 'published', 'archived']
  );

  const audience = permittedValue(
    readParam(params.audience),
    ['public', 'connections', 'private']
  );

  const accountStatus = canReadUsers
    ? permittedValue(
        readParam(params.accountStatus),
        ['active', 'suspended', 'deactivated']
      )
    : '';

  const categoryParam = readParam(params.category);

  const filters = await getCreatorFilters();

  const categoryId =
    isUuid(categoryParam) &&
    filters.categories.some(
      category => category.id === categoryParam
    )
      ? categoryParam
      : '';

  const parsedPage = Number(
    readParam(params.page) || '1'
  );

  const requestedPage =
    Number.isSafeInteger(parsedPage)
      ? Math.max(1, Math.min(parsedPage, 40001))
      : 1;

  let page = requestedPage;

  let directory = await listCreators({
    search,
    status,
    audience,
    accountStatus,
    categoryId,
    limit: PAGE_SIZE,
    offset: (page - 1) * PAGE_SIZE,
  });

  const totalPages = Math.max(
    1,
    Math.ceil(directory.total / PAGE_SIZE)
  );

  if (page > totalPages) {

    page = totalPages;

    directory = await listCreators({
      search,
      status,
      audience,
      accountStatus,
      categoryId,
      limit: PAGE_SIZE,
      offset: (page - 1) * PAGE_SIZE,
    });
  }

  function pageUrl(targetPage: number) {

    const query = new URLSearchParams();

    if (search) query.set('search', search);
    if (status) query.set('status', status);
    if (audience) query.set('audience', audience);

    if (accountStatus) {
      query.set('accountStatus', accountStatus);
    }

    if (categoryId) {
      query.set('category', categoryId);
    }

    query.set('page', String(targetPage));

    return `/creators?${query.toString()}`;
  }

  return (
    <>

      <div className="page-heading">

        <div>
          <h1>Creators</h1>

          <p className="description">
            Inspect professional identities and their
            associated platform content.
          </p>
        </div>

        <RefreshButton />

      </div>

      <div className="metric-grid metric-grid-four">

        <MetricCard
          label="Total creators"
          value={filters.statistics.total}
        />

        <MetricCard
          label="Published profiles"
          value={filters.statistics.published}
          tone="success"
        />

        <MetricCard
          label="Draft profiles"
          value={filters.statistics.draft}
        />

        <MetricCard
          label="Archived profiles"
          value={filters.statistics.archived}
        />

      </div>

      <div className="metric-grid">

        <MetricCard
          label="Public audience"
          value={filters.statistics.public}
        />

        <MetricCard
          label="Connections audience"
          value={filters.statistics.connections}
        />

        <MetricCard
          label="Private audience"
          value={filters.statistics.private}
        />

      </div>

      <section className="admin-panel">

        <h2>Creator directory</h2>

        <form
          action="/creators"
          method="get"
          className="audit-filter-form"
        >

          <div className="audit-search-field">

            <label htmlFor="creator-search">
              Search creators
            </label>

            <input
              id="creator-search"
              name="search"
              type="search"
              defaultValue={search}
              maxLength={200}
              placeholder={
                canReadUsers
                  ? 'Name, handle, headline, city or email...'
                  : 'Name, handle, headline or city...'
              }
            />

          </div>

          <div className="audit-filter-grid">

            <label>

              Profile status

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
                <option value="connections">
                  Connections
                </option>
                <option value="private">Private</option>

              </select>

            </label>

            {canReadUsers && (

              <label>

                Account status

                <select
                  name="accountStatus"
                  defaultValue={accountStatus}
                >

                  <option value="">All accounts</option>
                  <option value="active">Active</option>
                  <option value="suspended">Suspended</option>
                  <option value="deactivated">
                    Deactivated
                  </option>

                </select>

              </label>

            )}

            <label>

              Category

              <select
                name="category"
                defaultValue={categoryId}
              >

                <option value="">All categories</option>

                {filters.categories.map(category => (

                  <option
                    value={category.id}
                    key={category.id}
                  >

                    {category.kind}: {category.name}
                    {!category.active ? ' (inactive)' : ''}

                  </option>

                ))}

              </select>

            </label>

          </div>

          <div className="action-buttons">

            <button className="primary-button">
              Apply filters
            </button>

            <Link
              href="/creators"
              className="secondary-button"
            >
              Reset
            </Link>

          </div>

        </form>

        <p className="directory-summary">
          {directory.total.toLocaleString('en-ZA')}
          {' '}matching creator profiles
        </p>

        <div className="table-scroll">

          <table className="data-table creator-table">

            <thead>

              <tr>
                <th>Creator</th>
                <th>Status</th>
                <th>Audience</th>
                {canReadUsers && <th>Account</th>}
                <th>Categories</th>
                {canReadPortfolios && <th>Projects</th>}
                {canReadMedia && <th>Profile media</th>}
                <th>Action</th>
              </tr>

            </thead>

            <tbody>

              {directory.creators.map(creator => (

                <tr key={creator.identity_id}>

                  <td>

                    <strong>{creator.display_name}</strong>

                    <span className="table-secondary">
                      @{creator.handle}
                    </span>

                    {creator.headline && (

                      <span className="table-secondary">
                        {creator.headline}
                      </span>

                    )}

                    {creator.city && (

                      <span className="table-secondary">
                        {creator.city.trim()}
                        {creator.country_code
                          ? `, ${creator.country_code}`
                          : ''}
                      </span>

                    )}

                  </td>

                  <td>
                    <ProfileStatus
                      status={creator.profile_status}
                    />
                  </td>

                  <td>{creator.audience}</td>

                  {canReadUsers && (

                    <td>
                      {creator.account_status ?? 'Not recorded'}

                      <span className="table-secondary">
                        {creator.email ?? 'No email recorded'}
                      </span>
                    </td>

                  )}

                  <td>{creator.category_count}</td>

                  {canReadPortfolios && (
                    <td>
                      {creator.portfolio_count ?? 'Unavailable'}
                    </td>
                  )}

                  {canReadMedia && (
                    <td>
                      {creator.profile_media_count ?? 'Unavailable'}
                    </td>
                  )}

                  <td>

                    <Link
                      className="text-link"
                      href={`/creators/${creator.identity_id}`}
                    >
                      Inspect
                    </Link>

                  </td>

                </tr>

              ))}

              {!directory.creators.length && (

                <tr>

                  <td colSpan={
                    5 +
                    Number(canReadUsers) +
                    Number(canReadPortfolios) +
                    Number(canReadMedia)
                  }>

                    <div className="empty-state">
                      No creator profiles match your filters.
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

        <p className="snapshot-time">
          Last retrieved: {formatDate(directory.generated_at)}
        </p>

      </section>

    </>
  );
}