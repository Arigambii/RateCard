import Link from 'next/link';
import { redirect } from 'next/navigation';

import { requirePermission } from '@/lib/admin-auth';

import {
  listPortfolios,
  getPortfolioStatistics,
} from '@/lib/portfolios';

import { formatDate, isUuid } from '@/lib/format';

import PortfolioMetrics from '@/components/PortfolioMetrics';
import PortfolioVisibility from '@/components/PortfolioVisibility';
import ProfileStatus from '@/components/ProfileStatus';
import RefreshButton from '@/components/RefreshButton';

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
  values: string[]
): string {
  return values.includes(value) ? value : '';
}

export default async function PortfoliosPage({
  searchParams,
}: {
  searchParams: Promise<
    Record<string, string | string[] | undefined>
  >;
}) {

  const administrator =
    await requirePermission('portfolios.read');

  const permissions =
    administrator.session.permissions;

  const canReadMedia =
    permissions.includes('media.read');

  const canReadModeration =
    permissions.includes('moderation.read');

  const query = await searchParams;

  const search = readParam(query.search);

  const status = allowed(
    readParam(query.status),
    ['draft', 'published', 'archived']
  );

  const identityKind = allowed(
    readParam(query.kind),
    ['individual', 'organisation']
  );

  const visibility = allowed(
    readParam(query.visibility),
    ['public', 'hidden']
  );

  const featuredParam = allowed(
    readParam(query.featured),
    ['true', 'false']
  );

  const featured =
    featuredParam === ''
      ? null
      : featuredParam === 'true';

  const identityParam = readParam(query.identity);

  const identityId = isUuid(identityParam)
    ? identityParam
    : '';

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
    if (identityKind) params.set('kind', identityKind);
    if (visibility) params.set('visibility', visibility);
    if (featuredParam) params.set('featured', featuredParam);
    if (identityId) params.set('identity', identityId);

    params.set('page', String(targetPage));

    return `/portfolios?${params.toString()}`;
  }

  const [directory, statistics] = await Promise.all([

    listPortfolios({
      search,
      status,
      identityKind,
      visibility,
      featured,
      identityId,
      limit: PAGE_SIZE,
      offset: (page - 1) * PAGE_SIZE,
    }),

    getPortfolioStatistics(),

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

          <h1>Portfolios</h1>

          <p className="description">
            Inspect project publication, ownership,
            media relationships and effective visibility.
          </p>

        </div>

        <RefreshButton />

      </div>

      <PortfolioMetrics
        metrics={[

          { label: 'Total projects', value: statistics.total },
          { label: 'Published', value: statistics.published },
          { label: 'Draft', value: statistics.draft },
          { label: 'Archived', value: statistics.archived },
          { label: 'Featured', value: statistics.featured },

          {
            label: 'Publicly eligible',
            value: statistics.effectively_public,
          },

          {
            label: 'Published but hidden',
            value: statistics.published_but_hidden,
            warning: statistics.published_but_hidden > 0,
          },

          {
            label: 'Individual projects',
            value: statistics.individual_projects,
          },

          {
            label: 'Organisation projects',
            value: statistics.organisation_projects,
          },

          ...(statistics.directly_restricted !== null
            ? [{
                label: 'Directly restricted',
                value: statistics.directly_restricted,
                warning: statistics.directly_restricted > 0,
              }]
            : []),

          ...(statistics.parent_restricted !== null
            ? [{
                label: 'Inherited restrictions',
                value: statistics.parent_restricted,
                warning: statistics.parent_restricted > 0,
              }]
            : []),

        ]}
      />

      {statistics.published_but_hidden > 0 && (

        <section className="admin-panel">

          <h2>Published projects with limited visibility</h2>

          <p className="description">
            Publication alone does not guarantee
            public eligibility. Inspect the associated
            identity and moderation conditions.
          </p>

          <Link
            href="/portfolios?status=published&visibility=hidden"
            className="secondary-button"
          >
            Review hidden published projects
          </Link>

        </section>

      )}

      <section className="admin-panel">

        <h2>Portfolio directory</h2>

        {identityId && (

          <p className="description">
            Filtered by identity: {identityId}
          </p>

        )}

        <form
          action="/portfolios"
          method="get"
          className="audit-filter-form"
        >

          {identityId && (

            <input
              type="hidden"
              name="identity"
              value={identityId}
            />

          )}

          <div className="audit-search-field">

            <label htmlFor="portfolio-search">
              Search projects
            </label>

            <input
              id="portfolio-search"
              name="search"
              type="search"
              defaultValue={search}
              maxLength={200}
              placeholder="Project title, client, identity or ID..."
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

              Identity type

              <select name="kind" defaultValue={identityKind}>

                <option value="">All identities</option>
                <option value="individual">Individual</option>
                <option value="organisation">Organisation</option>

              </select>

            </label>

            <label>

              Effective public visibility

              <select
                name="visibility"
                defaultValue={visibility}
              >

                <option value="">All visibility states</option>
                <option value="public">Publicly eligible</option>
                <option value="hidden">Hidden</option>

              </select>

            </label>

            <label>

              Featured content

              <select
                name="featured"
                defaultValue={featuredParam}
              >

                <option value="">All projects</option>
                <option value="true">Featured</option>
                <option value="false">Not featured</option>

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
              href="/portfolios"
              className="secondary-button"
            >
              Reset
            </Link>

          </div>

        </form>

        <p className="directory-summary">
          {directory.total.toLocaleString('en-ZA')}
          {' '}matching projects
        </p>

        <div className="table-scroll">

          <table className="data-table portfolio-admin-table">

            <thead>

              <tr>

                <th>Project</th>
                <th>Identity</th>
                <th>Status</th>
                <th>Visibility</th>
                <th>Featured</th>

                {canReadModeration && <th>Moderation</th>}
                {canReadMedia && <th>Media</th>}

                <th>Updated</th>
                <th>Action</th>

              </tr>

            </thead>

            <tbody>

              {directory.projects.map(project => (

                <tr key={project.project_id}>

                  <td>

                    <strong>{project.title}</strong>

                    {project.client_name && (

                      <span className="table-secondary">
                        {project.client_name}
                      </span>

                    )}

                  </td>

                  <td>

                    {project.identity_name ??
                      project.identity_kind}

                    {project.identity_handle && (

                      <span className="table-secondary">
                        @{project.identity_handle}
                      </span>

                    )}

                    <span className="table-secondary">
                      {project.identity_kind}
                    </span>

                  </td>

                  <td>

                    <ProfileStatus
                      status={project.project_status}
                    />

                  </td>

                  <td>

                    <PortfolioVisibility
                      visible={project.effectively_public}
                    />

                  </td>

                  <td>{project.featured ? 'Yes' : 'No'}</td>

                  {canReadModeration && (

                    <td>

                      {project.directly_restricted
                        ? 'Direct restriction'
                        : project.parent_restricted
                          ? 'Inherited restriction'
                          : 'No recorded restriction'}

                      {project.directly_restricted &&
                       project.parent_restricted && (

                        <span className="table-secondary">
                          Parent also restricted
                        </span>

                      )}

                    </td>

                  )}

                  {canReadMedia && (

                    <td>
                      {project.media_count ?? 'Unavailable'}
                    </td>

                  )}

                  <td>{formatDate(project.updated_at)}</td>

                  <td>

                    <Link
                      href={`/portfolios/${project.project_id}`}
                      className="text-link"
                    >
                      Inspect
                    </Link>

                  </td>

                </tr>

              ))}

              {!directory.projects.length && (

                <tr>

                  <td colSpan={
                    7 +
                    Number(canReadMedia) +
                    Number(canReadModeration)
                  }>

                    <div className="empty-state">
                      No portfolio projects match your filters.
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