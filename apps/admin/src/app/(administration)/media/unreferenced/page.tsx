import Link from 'next/link';
import { redirect } from 'next/navigation';

import { requirePermission } from '@/lib/admin-auth';

import {
  listUnreferencedObjects,
} from '@/lib/media-storage';

import {
  allowedParam,
  formatBytes,
  readPage,
  readParam,
} from '@/lib/media-format';

import { formatDate } from '@/lib/format';

import RefreshButton from '@/components/RefreshButton';

export const dynamic = 'force-dynamic';

const PAGE_SIZE = 25;

export default async function UnreferencedObjectsPage({
  searchParams,
}: {
  searchParams: Promise<
    Record<string, string | string[] | undefined>
  >;
}) {

  await requirePermission('media.read');

  const query = await searchParams;

  const search = readParam(query.search);

  const bucket = allowedParam(
    readParam(query.bucket),
    ['identity-media', 'portfolio-media']
  );

  const agedOnly =
    readParam(query.age) !== 'all';

  const page = readPage(query.page);

  function pageUrl(targetPage: number) {

    const params = new URLSearchParams();

    if (bucket) params.set('bucket', bucket);
    if (search) params.set('search', search);

    params.set('age', agedOnly ? 'aged' : 'all');

    params.set('page', String(targetPage));

    return `/media/unreferenced?${params.toString()}`;
  }

  const directory = await listUnreferencedObjects({

    bucket,
    search,
    agedOnly,

    limit: PAGE_SIZE,

    offset: (page - 1) * PAGE_SIZE,

  });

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

  const pageKnownBytes = directory.objects.reduce(

    (total, object) =>
      total + (object.size_bytes ?? 0),

    0

  );

  return (

    <>

      <Link
        href="/media"
        className="text-link"
      >
        Back to Media Storage
      </Link>

      <div className="page-heading account-heading">

        <div>

          <h1>Unreferenced storage objects</h1>

          <p className="description">

            Investigate objects without a corresponding
            application media reference.

          </p>

        </div>

        <RefreshButton />

      </div>

      <section className="admin-panel">

        <h2>Investigation safeguards</h2>

        <p className="description">

          Objects without application references may
          represent incomplete uploads, failed transactions
          or genuinely abandoned files.

        </p>

        <p className="description">

          Objects older than
          {' '}
          {directory.grace_hours}
          {' '}
          hours are classified as aged unreferenced objects.
          This classification does not authorize deletion.

        </p>

        <p className="description">

          This directory is read-only. No physical files
          or storage metadata records are modified.

        </p>

      </section>

      <section className="admin-panel">

        <h2>Object inventory</h2>

        <form

          action="/media/unreferenced"

          method="get"

          className="audit-filter-form"

        >

          <div className="audit-search-field">

            <label htmlFor="object-search">

              Search storage objects

            </label>

            <input

              id="object-search"

              name="search"

              type="search"

              maxLength={200}

              defaultValue={search}

              placeholder="Object ID or storage path..."

            />

          </div>

          <div className="audit-filter-grid">

            <label>

              Storage bucket

              <select
                name="bucket"
                defaultValue={bucket}
              >

                <option value="">All buckets</option>

                <option value="identity-media">
                  identity-media
                </option>

                <option value="portfolio-media">
                  portfolio-media
                </option>

              </select>

            </label>

            <label>

              Object age

              <select
                name="age"
                defaultValue={agedOnly ? 'aged' : 'all'}
              >

                <option value="aged">

                  Beyond grace period

                </option>

                <option value="all">

                  Include recent uploads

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
              href="/media/unreferenced"
              className="secondary-button"
            >
              Reset
            </Link>

          </div>

        </form>

        <p className="directory-summary">

          {directory.total.toLocaleString('en-ZA')}
          {' '}matching objects.

        </p>

        <p className="description">

          Known size on this page:
          {' '}
          {formatBytes(pageKnownBytes)}
          {' - '}
          {directory.objects.filter(
            item => item.size_bytes === null
          ).length}
          {' '}objects with unknown sizes.

        </p>

        <div className="table-scroll">

          <table className="data-table unreferenced-table">

            <thead>

              <tr>

                <th>Storage object</th>
                <th>Bucket</th>
                <th>Size</th>
                <th>MIME type</th>
                <th>Created</th>
                <th>Classification</th>

              </tr>

            </thead>

            <tbody>

              {directory.objects.map(item => (

                <tr key={item.object_id}>

                  <td>

                    <strong className="storage-wrap">

                      {item.storage_path}

                    </strong>

                    <span className="table-secondary storage-id">

                      {item.object_id}

                    </span>

                  </td>

                  <td>{item.bucket}</td>

                  <td>{formatBytes(item.size_bytes)}</td>

                  <td>{item.mime_type ?? 'Unknown'}</td>

                  <td>

                    {item.created_at
                      ? formatDate(item.created_at)
                      : 'Unknown'}

                  </td>

                  <td>

                    <span className={

                      `status-label status-${
                        item.beyond_grace_period
                          ? 'warning'
                          : 'informational'
                      }`

                    }>

                      {item.beyond_grace_period

                        ? 'Aged unreferenced'

                        : item.created_at

                          ? 'Within grace period'

                          : 'Age unknown'}

                    </span>

                  </td>

                </tr>

              ))}

              {!directory.objects.length && (

                <tr>

                  <td colSpan={6}>

                    <div className="empty-state">

                      No unreferenced objects match your filters.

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

          Last retrieved:
          {' '}
          {formatDate(directory.generated_at)}

        </p>

      </section>

    </>

  );
}