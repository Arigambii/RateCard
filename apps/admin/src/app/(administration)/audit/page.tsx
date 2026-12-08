import Link from 'next/link';

import { requirePermission } from '@/lib/admin-auth';

import {
  getAuditFilters,
  listAuditEvents,
} from '@/lib/audit';

import { getAuditDateRange } from '@/lib/audit-dates';
import { formatDate } from '@/lib/format';

import MetricCard from '@/components/MetricCard';
import RefreshButton from '@/components/RefreshButton';
import AuditAction from '@/components/AuditAction';

export const dynamic = 'force-dynamic';

const PAGE_SIZE = 50;

function readParam(
  value: string | string[] | undefined,
  limit = 200
) {
  return typeof value === 'string'
    ? value.trim().slice(0, limit)
    : '';
}

export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<
    Record<string, string | string[] | undefined>
  >;
}) {

  await requirePermission('audit.read');

  const params = await searchParams;
  const filters = await getAuditFilters();

  const search = readParam(params.search);
  const actionParam = readParam(params.action);
  const resourceParam = readParam(params.resource);
  const from = readParam(params.from, 10);
  const to = readParam(params.to, 10);

  const action = filters.actions.includes(actionParam)
    ? actionParam
    : '';

  const resource = filters.resource_types.includes(
    resourceParam
  )
    ? resourceParam
    : '';

  const parsedPage = Number(
    readParam(params.page) || '1'
  );

  const page = Number.isSafeInteger(parsedPage)
    ? Math.max(1, Math.min(parsedPage, 20001))
    : 1;

  const range = getAuditDateRange(from, to);

  const directory = range.valid

    ? await listAuditEvents({
        search,
        action,
        resourceType: resource,
        from: range.from,
        to: range.to,
        limit: PAGE_SIZE,
        offset: (page - 1) * PAGE_SIZE,
      })

    : null;

  const totalPages = Math.max(
    1,
    Math.ceil(
      (directory?.total ?? 0) / PAGE_SIZE
    )
  );

  function pageUrl(targetPage: number) {

    const query = new URLSearchParams();

    if (search) query.set('search', search);
    if (action) query.set('action', action);
    if (resource) query.set('resource', resource);
    if (from) query.set('from', from);
    if (to) query.set('to', to);

    query.set('page', String(targetPage));

    return `/audit?${query.toString()}`;
  }

  return (
    <>

      <div className="page-heading">

        <div>
          <h1>Audit logs</h1>

          <p className="description">
            Review recorded administrative activity
            across the RateCard platform.
          </p>
        </div>

        <RefreshButton />

      </div>

      <div className="metric-grid">

        <MetricCard
          label="Total audit events"
          value={filters.total_events}
        />

        <MetricCard
          label="Last 24 hours"
          value={filters.events_last_24_hours}
        />

        <MetricCard
          label="Last 7 days"
          value={filters.events_last_7_days}
        />

      </div>

      <section className="admin-panel">

        <h2>Administrative activity</h2>

        <form
          action="/audit"
          method="get"
          className="audit-filter-form"
        >

          <div className="audit-search-field">

            <label htmlFor="audit-search">
              Search activity
            </label>

            <input
              id="audit-search"
              name="search"
              type="search"
              defaultValue={search}
              maxLength={200}
              placeholder="Administrator, action, reason or resource ID..."
            />

          </div>

          <div className="audit-filter-grid">

            <label>

              Action

              <select
                name="action"
                defaultValue={action}
              >
                <option value="">All actions</option>

                {filters.actions.map(item => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}

              </select>

            </label>

            <label>

              Resource type

              <select
                name="resource"
                defaultValue={resource}
              >
                <option value="">All resources</option>

                {filters.resource_types.map(item => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}

              </select>

            </label>

            <label>

              From date

              <input
                name="from"
                type="date"
                defaultValue={from}
              />

            </label>

            <label>

              To date

              <input
                name="to"
                type="date"
                defaultValue={to}
              />

            </label>

          </div>

          <p className="description">
            Date filters use South African Standard Time.
            Both selected calendar dates are included.
          </p>

          <div className="action-buttons">

            <button className="primary-button">
              Apply filters
            </button>

            <Link
              href="/audit"
              className="secondary-button"
            >
              Reset
            </Link>

          </div>

        </form>

        {!range.valid && (

          <div className="error-message" role="alert">
            {range.error}
          </div>

        )}

        {directory && (

          <>

            <div className="directory-summary">

              {directory.total.toLocaleString('en-ZA')}
              {' '}matching audit events

            </div>

            <div className="table-scroll">

              <table className="data-table audit-table">

                <thead>
                  <tr>
                    <th>Action</th>
                    <th>Administrator</th>
                    <th>Resource</th>
                    <th>Recorded at</th>
                    <th>Details</th>
                  </tr>
                </thead>

                <tbody>

                  {directory.events.map(event => (

                    <tr key={event.id}>

                      <td>

                        <AuditAction
                          action={event.action}
                        />

                        <span className="table-secondary">
                          {event.action}
                        </span>

                        {event.reason && (
                          <span className="audit-reason-preview">
                            {event.reason}
                          </span>
                        )}

                      </td>

                      <td>

                        {event.actor_email ??
                          (
                            event.actor_user_id ||
                            event.actor_auth_subject
                              ? 'Unresolved administrator'
                              : 'System / bootstrap'
                          )
                        }

                        {event.actor_user_id && (

                          <span className="table-secondary">
                            {event.actor_user_id}
                          </span>

                        )}

                      </td>

                      <td>

                        {event.resource_type}

                        <span className="table-secondary">
                          {event.resource_id ?? 'No identifier'}
                        </span>

                      </td>

                      <td>
                        {formatDate(event.created_at)}
                      </td>

                      <td>

                        <Link
                          href={`/audit/${event.id}`}
                          className="text-link"
                        >
                          Inspect
                        </Link>

                      </td>

                    </tr>

                  ))}

                  {!directory.events.length && (

                    <tr>
                      <td colSpan={5}>

                        <div className="empty-state">
                          No audit events match your filters.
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

            <p className="snapshot-time">

              Last retrieved:{' '}
              {formatDate(directory.generated_at)}

            </p>

          </>

        )}

      </section>

      <section className="admin-panel">

        <h2>Audit scope</h2>

        <p className="description">
          Audit records are read-only through this portal.
          They capture implemented administrative changes,
          including account status changes and privileged
          account provisioning.
        </p>

        <p className="description">
          Administrator emails are resolved from current
          authentication records. Historical actor
          identifiers are retained independently.
        </p>

      </section>

    </>
  );
}