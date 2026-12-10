import Link from 'next/link';
import { redirect } from 'next/navigation';

import { requirePermission } from '@/lib/admin-auth';

import {
  listMedia,
  getStorageStatistics,
} from '@/lib/media-storage';

import {
  allowedParam,
  formatBytes,
  mediaLabel,
  readPage,
  readParam,
} from '@/lib/media-format';

import { formatDate, isUuid } from '@/lib/format';

import RefreshButton from '@/components/RefreshButton';
import PortfolioMetrics from '@/components/PortfolioMetrics';
import PortfolioVisibility from '@/components/PortfolioVisibility';
import MediaIntegrity from '@/components/MediaIntegrity';
import StorageBucketCard from '@/components/StorageBucketCard';

export const dynamic = 'force-dynamic';

const PAGE_SIZE = 25;

export default async function MediaPage({
  searchParams,
}: {
  searchParams: Promise<
    Record<string, string | string[] | undefined>
  >;
}) {

  const administrator =
    await requirePermission('media.read');

  const canReadModeration =
    administrator.session.permissions.includes(
      'moderation.read'
    );

  const query = await searchParams;

  const search = readParam(query.search);

  const resourceType = allowedParam(
    readParam(query.resource),
    ['identity_media', 'portfolio_media']
  );

  const integrity = allowedParam(
    readParam(query.integrity),
    ['referenced', 'missing']
  );

  const visibility = allowedParam(
    readParam(query.visibility),
    ['public', 'hidden']
  );

  const identityParam = readParam(query.identity);
  const projectParam = readParam(query.project);

  const identityId = isUuid(identityParam)
    ? identityParam
    : '';

  const projectId = isUuid(projectParam)
    ? projectParam
    : '';

  const page = readPage(query.page);

  function pageUrl(targetPage: number) {

    const params = new URLSearchParams();

    if (search) params.set('search', search);
    if (resourceType) params.set('resource', resourceType);
    if (integrity) params.set('integrity', integrity);
    if (visibility) params.set('visibility', visibility);
    if (identityId) params.set('identity', identityId);
    if (projectId) params.set('project', projectId);

    params.set('page', String(targetPage));

    return `/media?${params.toString()}`;
  }

  const [directory, statistics] = await Promise.all([

    listMedia({
      search,
      resourceType,
      integrity,
      visibility,
      identityId,
      projectId,
      limit: PAGE_SIZE,
      offset: (page - 1) * PAGE_SIZE,
    }),

    getStorageStatistics(),

  ]);

  const totalPages = Math.max(
    1,
    Math.min(
      40001,
      Math.ceil(directory.total / PAGE_SIZE)
    )
  );

  if (page > totalPages) {
    redirect(pageUrl(totalPages));
  }

  const totals = statistics.buckets.reduce(

    (result, bucket) => ({

      media:
        result.media +
        bucket.media_records,

      objects:
        result.objects +
        bucket.object_count,

      missing:
        result.missing +
        bucket.missing_storage_records,

      unreferenced:
        result.unreferenced +
        bucket.unreferenced_objects,

      aged:
        result.aged +
        bucket.aged_unreferenced_objects,

      bytes:
        result.bytes +
        bucket.known_size_bytes,

      unknown:
        result.unknown +
        bucket.unknown_size_objects,

    }),

    {
      media: 0,
      objects: 0,
      missing: 0,
      unreferenced: 0,
      aged: 0,
      bytes: 0,
      unknown: 0,
    }

  );

  return (

    <>

      <div className="page-heading">

        <div>

          <h1>Media Storage</h1>

          <p className="description">

            Inspect platform assets, storage utilization
            and media integrity.

          </p>

        </div>

        <RefreshButton />

      </div>

      <section className="admin-panel">

        <h2>Recorded storage utilization</h2>

        <div className="storage-total-size">

          {formatBytes(totals.bytes)}

        </div>

        <p className="description">

          {totals.objects} storage objects.
          {' '}
          {totals.unknown} objects with unknown sizes.
          This is recorded object metadata, not billing
          or physical storage consumption.

        </p>

        <div className="storage-usage-bar">

          {statistics.buckets.map((bucket, index) => (

            <div

              key={bucket.bucket}

              className={`storage-usage-segment storage-usage-${index}`}

              style={{
                width: totals.bytes > 0
                  ? `${bucket.known_size_bytes / totals.bytes * 100}%`
                  : '0%',
              }}

              title={`${bucket.bucket}: ${formatBytes(bucket.known_size_bytes)}`}

            />

          ))}

        </div>

        <div className="storage-usage-legend">

          {statistics.buckets.map((bucket, index) => (

            <div key={bucket.bucket}>

              <span className={`storage-legend-dot storage-usage-${index}`} />

              {bucket.bucket}: {formatBytes(bucket.known_size_bytes)}

            </div>

          ))}

        </div>

      </section>

      <PortfolioMetrics
        metrics={[

          {
            label: 'Registered media',
            value: totals.media,
          },

          {
            label: 'Storage objects',
            value: totals.objects,
          },

          {
            label: 'Missing storage metadata',
            value: totals.missing,
            warning: totals.missing > 0,
          },

          {
            label: 'Unreferenced objects',
            value: totals.unreferenced,
          },

          {
            label: 'Aged unreferenced objects',
            value: totals.aged,
            warning: totals.aged > 0,
          },

          {
            label: 'Unknown file sizes',
            value: totals.unknown,
            warning: totals.unknown > 0,
          },

        ]}
      />

      <div className="panel-grid">

        {statistics.buckets.map(bucket => (

          <StorageBucketCard
            key={bucket.bucket}
            bucket={bucket}
          />

        ))}

      </div>

      <section className="admin-panel">

        <h2>Storage integrity investigation</h2>

        <p className="description">

          Unreferenced objects older than
          {' '}
          {statistics.unreferenced_grace_hours}
          {' '}
          hours are candidates for investigation,
          not automatic deletion.

        </p>

        <div className="action-buttons">

          <Link
            href="/media?integrity=missing"
            className="secondary-button"
          >

            Review missing metadata

          </Link>

          <Link
            href="/media/unreferenced"
            className="secondary-button"
          >

            Review unreferenced objects

          </Link>

        </div>

      </section>

      <section className="admin-panel">

        <h2>Global media directory</h2>

        {(identityId || projectId) && (

          <p className="description">

            Filtered by:
            {' '}
            {identityId && `Identity ${identityId}`}
            {' '}
            {projectId && `Project ${projectId}`}

          </p>

        )}

        <form

          action="/media"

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

          {projectId && (

            <input
              type="hidden"
              name="project"
              value={projectId}
            />

          )}

          <div className="audit-search-field">

            <label htmlFor="media-search">
              Search media assets
            </label>

            <input

              id="media-search"

              name="search"

              type="search"

              defaultValue={search}

              maxLength={200}

              placeholder="Storage path, creator, project, caption or ID..."

            />

          </div>

          <div className="audit-filter-grid">

            <label>

              Media resource

              <select
                name="resource"
                defaultValue={resourceType}
              >

                <option value="">All media</option>

                <option value="identity_media">
                  Profile media
                </option>

                <option value="portfolio_media">
                  Portfolio media
                </option>

              </select>

            </label>

            <label>

              Storage integrity

              <select
                name="integrity"
                defaultValue={integrity}
              >

                <option value="">All records</option>

                <option value="referenced">
                  Metadata found
                </option>

                <option value="missing">
                  Missing metadata
                </option>

              </select>

            </label>

            <label>

              Public eligibility

              <select
                name="visibility"
                defaultValue={visibility}
              >

                <option value="">All states</option>
                <option value="public">Publicly eligible</option>
                <option value="hidden">Hidden</option>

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
              href="/media"
              className="secondary-button"
            >
              Reset
            </Link>

          </div>

        </form>

        <p className="directory-summary">

          {directory.total.toLocaleString('en-ZA')}
          {' '}matching media records

        </p>

        <div className="table-scroll">

          <table className="data-table media-admin-table">

            <thead>

              <tr>

                <th>Asset</th>
                <th>Identity / project</th>
                <th>Size</th>
                <th>Storage</th>
                <th>Visibility</th>

                {canReadModeration && <th>Moderation</th>}

                <th>Created</th>
                <th>Action</th>

              </tr>

            </thead>

            <tbody>

              {directory.media.map(item => (

                <tr key={`${item.resource_type}:${item.media_id}`}>

                  <td>

                    <strong>
                      {mediaLabel(item.media_type)}
                    </strong>

                    <span className="table-secondary">
                      {item.mime_type ?? 'Unknown MIME type'}
                    </span>

                    <span className="table-secondary storage-id">
                      {item.media_id}
                    </span>

                  </td>

                  <td>

                    {item.identity_name ??
                      item.identity_kind}

                    {item.identity_handle && (

                      <span className="table-secondary">
                        @{item.identity_handle}
                      </span>

                    )}

                    {item.project_title && (

                      <span className="table-secondary">
                        {item.project_title}
                      </span>

                    )}

                  </td>

                  <td>{formatBytes(item.size_bytes)}</td>

                  <td>

                    <MediaIntegrity
                      exists={item.storage_record_exists}
                    />

                  </td>

                  <td>

                    <PortfolioVisibility
                      visible={item.effectively_public}
                    />

                  </td>

                  {canReadModeration && (

                    <td>

                      {item.directly_restricted
                        ? 'Direct restriction'
                        : item.identity_restricted ||
                          item.project_restricted
                          ? 'Inherited restriction'
                          : item.directly_restricted === null
                            ? 'Unavailable'
                            : 'None'}

                    </td>

                  )}

                  <td>{formatDate(item.created_at)}</td>

                  <td>

                    <Link

                      href={`/media/${item.resource_type}/${item.media_id}`}

                      className="text-link"

                    >

                      Inspect

                    </Link>

                  </td>

                </tr>

              ))}

              {!directory.media.length && (

                <tr>

                  <td colSpan={7 + Number(canReadModeration)}>

                    <div className="empty-state">

                      No media records match your filters.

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