import Link from 'next/link';
import { redirect } from 'next/navigation';

import { requirePermission } from '@/lib/admin-auth';
import { listModerationCases } from '@/lib/moderation-centre';
import { formatDate } from '@/lib/format';

import {
  moderationResources,
  isModerationResource,
} from '@/lib/moderation-config';

import type {
  ModerationResource,
} from '@/types/moderation';

import type {
  ModerationCaseStatus,
  ModerationTargetState,
} from '@/types/moderation-centre';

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

function StatCard({
  label,
  value,
  tone = 'neutral',
}: {
  label: string;
  value: number;
  tone?: 'neutral' | 'danger' | 'success';
}) {

  return (

    <article className="admin-panel centre-stat-card">

      <span>{label}</span>

      <strong className={`centre-stat-${tone}`}>
        {value.toLocaleString('en-ZA')}
      </strong>

    </article>

  );
}

export default async function ModerationCentrePage({
  searchParams,
}: {
  searchParams: Promise<
    Record<string, string | string[] | undefined>
  >;
}) {

  const administrator =
    await requirePermission('moderation.read');

  const permissions =
    administrator.session.permissions;

  const canReadAudit =
    permissions.includes('audit.read');

  const allowedResources = (
    Object.keys(moderationResources) as ModerationResource[]
  ).filter(resource =>

    canReadAudit ||

    permissions.includes(
      moderationResources[resource].read
    )

  );

  const params = await searchParams;

  const search = readParam(params.search);

  const resourceParam = readParam(params.resource);

  const resourceType =
    isModerationResource(resourceParam) &&
    allowedResources.includes(resourceParam)
      ? resourceParam
      : '';

  const statusParam = readParam(params.status);

  const status: ModerationCaseStatus | '' =
    statusParam === 'active' ||
    statusParam === 'restored'
      ? statusParam
      : '';

  const targetParam = readParam(params.target);

  const targetState: ModerationTargetState | '' =
    targetParam === 'existing' ||
    targetParam === 'missing'
      ? targetParam
      : '';

  const parsedPage = Number(
    readParam(params.page) || '1'
  );

  const page = Number.isSafeInteger(parsedPage)
    ? Math.max(1, Math.min(parsedPage, MAX_PAGE))
    : 1;

  function directoryUrl(
    overrides: {
      page?: number;
      status?: ModerationCaseStatus | '';
      target?: ModerationTargetState | '';
    } = {}
  ) {

    const query = new URLSearchParams();

    const currentStatus =
      overrides.status ?? status;

    const currentTarget =
      overrides.target ?? targetState;

    if (search) query.set('search', search);

    if (resourceType) {
      query.set('resource', resourceType);
    }

    if (currentStatus) {
      query.set('status', currentStatus);
    }

    if (currentTarget) {
      query.set('target', currentTarget);
    }

    query.set(
      'page',
      String(overrides.page ?? page)
    );

    return `/moderation?${query.toString()}`;
  }

  const directory = await listModerationCases({

    search,
    resourceType,
    status,
    targetState,

    limit: PAGE_SIZE,

    offset: (page - 1) * PAGE_SIZE,

  });

  const totalPages = Math.max(
    1,
    Math.min(
      MAX_PAGE,
      Math.ceil(directory.total / PAGE_SIZE)
    )
  );

  if (page > totalPages) {
    redirect(directoryUrl({ page: totalPages }));
  }

  const statistics = directory.statistics;

  return (

    <>

      <div className="page-heading">

        <div>

          <h1>Moderation Centre</h1>
        <p>
          <Link href="/reports" className="secondary-button">
            Content reports
          </Link>
        </p>


          <p className="description">
            Review platform content restrictions,
            restoration decisions and moderation history.
          </p>

        </div>

        <RefreshButton />

      </div>

      <div className="centre-stat-grid">

        <StatCard
          label="Total moderation cases"
          value={statistics.total}
        />

        <StatCard
          label="Active restrictions"
          value={statistics.active}
          tone={statistics.active > 0 ? 'danger' : 'neutral'}
        />

        <StatCard
          label="Restored cases"
          value={statistics.restored}
          tone="success"
        />

        <StatCard
          label="Missing targets"
          value={statistics.missing_targets}
        />

        <StatCard
          label="Active missing targets"
          value={statistics.active_missing_targets}
          tone={
            statistics.active_missing_targets > 0
              ? 'danger'
              : 'neutral'
          }
        />

        <StatCard
          label="Restrictions in last 7 days"
          value={statistics.restricted_last_7_days}
        />

      </div>

      {statistics.active_missing_targets > 0 && (

        <section className="admin-panel">

          <h2>Restrictions requiring review</h2>

          <p className="description">

            Some active restrictions reference content
            that no longer exists. Review these records
            before closing the associated restriction.

          </p>

          <Link

            href="/moderation?status=active&target=missing"

            className="secondary-button"

          >

            Review missing targets

          </Link>

        </section>

      )}

      <section className="admin-panel">

        <div className="panel-heading">

          <h2>Moderation directory</h2>

        </div>

        <div className="filter-bar">

          <Link
            className="filter-link"
            href="/moderation"
          >
            All cases
          </Link>

          <Link
            className="filter-link"
            href="/moderation?status=active"
          >
            Active restrictions
          </Link>

          <Link
            className="filter-link"
            href="/moderation?status=restored"
          >
            Restored cases
          </Link>

          <Link
            className="filter-link"
            href="/moderation?target=missing"
          >
            Missing targets
          </Link>

        </div>

        <form

          action="/moderation"

          method="get"

          className="audit-filter-form"

        >

          <div className="audit-search-field">

            <label htmlFor="moderation-search">
              Search moderation cases
            </label>

            <input

              id="moderation-search"

              name="search"

              type="search"

              defaultValue={search}

              maxLength={200}

              placeholder="Resource, creator, moderator, ID or reason..."

            />

          </div>

          <div className="audit-filter-grid">

            <label>

              Resource type

              <select
                name="resource"
                defaultValue={resourceType}
              >

                <option value="">
                  All permitted resources
                </option>

                {allowedResources.map(resource => (

                  <option
                    key={resource}
                    value={resource}
                  >

                    {moderationResources[resource].label}

                  </option>

                ))}

              </select>

            </label>

            <label>

              Restriction status

              <select
                name="status"
                defaultValue={status}
              >

                <option value="">All statuses</option>

                <option value="active">
                  Active
                </option>

                <option value="restored">
                  Restored
                </option>

              </select>

            </label>

            <label>

              Resource availability

              <select
                name="target"
                defaultValue={targetState}
              >

                <option value="">All targets</option>

                <option value="existing">
                  Existing
                </option>

                <option value="missing">
                  Missing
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

              href="/moderation"

              className="secondary-button"

            >

              Reset

            </Link>

          </div>

        </form>

        <p className="directory-summary">

          {directory.total.toLocaleString('en-ZA')}
          {' '}matching moderation cases

        </p>

        <div className="table-scroll">

          <table className="data-table moderation-centre-table">

            <thead>

              <tr>

                <th>Resource</th>
                <th>Type</th>
                <th>Status</th>
                <th>Target</th>
                <th>Restricted by</th>
                <th>Restriction reason</th>
                <th>Action</th>

              </tr>

            </thead>

            <tbody>

              {directory.cases.map(item => (

                <tr key={item.id}>

                  <td>

                    <strong>

                      {item.resource_label ??

                        (item.target_exists
                          ? 'Content resource'
                          : 'Missing resource')}

                    </strong>

                    {item.creator_handle && (

                      <span className="table-secondary">

                        @{item.creator_handle}

                      </span>

                    )}

                    <span className="table-secondary centre-identifier">

                      {item.resource_id}

                    </span>

                    {item.creator_identity_id &&
                     item.target_exists &&
                     permissions.includes('profiles.read') && (

                      <Link

                        className="text-link"

                        href={`/creators/${item.creator_identity_id}`}

                      >

                        Inspect creator

                      </Link>

                    )}

                  </td>

                  <td>

                    {moderationResources[item.resource_type].label}

                  </td>

                  <td>

                    <span className={

                      `status-label status-${
                        item.restriction_status === 'active'
                          ? 'critical'
                          : 'passed'
                      }`

                    }>

                      {item.restriction_status === 'active'
                        ? 'Active'
                        : 'Restored'}

                    </span>

                    {item.restored_at && (

                      <span className="table-secondary">

                        {formatDate(item.restored_at)}

                      </span>

                    )}

                  </td>

                  <td>

                    <span className={

                      `status-label status-${
                        item.target_exists
                          ? 'passed'
                          : 'warning'
                      }`

                    }>

                      {item.target_exists
                        ? 'Exists'
                        : 'Missing'}

                    </span>

                  </td>

                  <td>

                    {item.restricted_by_email ??
                      item.restricted_by}

                    <span className="table-secondary">

                      {formatDate(item.restricted_at)}

                    </span>

                  </td>

                  <td>

                    <div className="centre-reason-preview">

                      {item.reason}

                    </div>

                  </td>

                  <td>

                    <Link

                      className="text-link"

                      href={`/moderation/${item.resource_type}/${item.resource_id}`}

                    >

                      Review

                    </Link>

                    {canReadAudit && (

                      <Link

                        className="table-secondary text-link"

                        href={`/audit?search=${encodeURIComponent(item.resource_id)}&resource=${item.resource_type}`}

                      >

                        Audit

                      </Link>

                    )}

                  </td>

                </tr>

              ))}

              {!directory.cases.length && (

                <tr>

                  <td colSpan={7}>

                    <div className="empty-state">

                      No moderation cases match your filters.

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

                href={directoryUrl({ page: page - 1 })}

                className="secondary-button"

              >

                Previous

              </Link>

            )}

            {page < totalPages && (

              <Link

                href={directoryUrl({ page: page + 1 })}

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

      <section className="admin-panel">

        <h2>Moderation policy</h2>

        <p className="description">

          Restrictions operate independently of creator
          publication and audience preferences. Restoration
          does not automatically make content public.

        </p>

        <p className="description">

          Missing resources retain their moderation history.
          Reviewing or closing an historical restriction
          does not recreate deleted content.

        </p>

        <p className="description">

          Statistics count restriction cases rather than
          unique creators or content resources. Statistics
          are scoped to your effective administrative
          permissions.

        </p>

      </section>

    </>

  );
}
