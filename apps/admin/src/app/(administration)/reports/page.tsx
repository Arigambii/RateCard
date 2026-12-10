import Link from 'next/link';

import { requirePermission } from '@/lib/admin-auth';

import {
  listReports,
  humanize,
  type ReportStatus,
} from '@/lib/content-reports';

import styles from './reports.module.css';

export const dynamic = 'force-dynamic';

const filters = [
  'pending',
  'investigating',
  'resolved',
  'dismissed',
  'all',
] as const;

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{
    status?: string;
    page?: string;
  }>;
}) {

  await requirePermission('reports.manage');

  const params = await searchParams;

  const status =
    filters.find(
      (item) => item === params.status
    ) ?? 'pending';

  const requestedPage = Number(params.page ?? 1);

  const page = Number.isInteger(requestedPage)
    ? Math.min(334, Math.max(1, requestedPage))
    : 1;

  const items = await listReports(
    status === 'all'
      ? null
      : status as ReportStatus,
    (page - 1) * 30
  );

  return (
    <section className={styles.page}>

      <header className={styles.header}>
        <div>
          <Link href="/moderation">
            Moderation centre
          </Link>

          <h1>Content reports</h1>

          <p>
            Investigate reports and protect the
            professional community.
          </p>
        </div>
      </header>

      <nav className={styles.filters}>
        {filters.map((filter) => (
          <Link
            key={filter}
            href={`/reports?status=${filter}`}
            className={
              filter === status
                ? styles.active
                : styles.filter
            }
          >
            {humanize(filter)}
          </Link>
        ))}
      </nav>

      {items.length === 0 ? (

        <div className={styles.empty}>
          No reports in this queue.
        </div>

      ) : (

        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Resource</th>
                <th>Reason</th>
                <th>Status</th>
                <th>Submitted</th>
                <th>Action</th>
              </tr>
            </thead>

            <tbody>
              {items.map((item) => (
                <tr key={item.id}>

                  <td>
                    {humanize(item.resource_type)}
                  </td>

                  <td>
                    {humanize(item.reason)}
                  </td>

                  <td>
                    {humanize(item.status)}
                  </td>

                  <td>
                    {new Date(item.created_at)
                      .toLocaleString('en-ZA', {
                        timeZone: 'Africa/Johannesburg',
                      })}
                  </td>

                  <td>
                    <Link
                      className={styles.secondary}
                      href={`/reports/${item.id}`}
                      prefetch={false}
                    >
                      Investigate
                    </Link>
                  </td>

                </tr>
              ))}
            </tbody>
          </table>
        </div>

      )}

      <div className={styles.pagination}>

        {page > 1 && (
          <Link
            className={styles.secondary}
            href={`/reports?status=${status}&page=${page - 1}`}
          >
            Previous
          </Link>
        )}

        <span>Page {page}</span>

        {items.length === 30 && page < 334 && (
          <Link
            className={styles.secondary}
            href={`/reports?status=${status}&page=${page + 1}`}
          >
            Next
          </Link>
        )}

      </div>

    </section>
  );
}
