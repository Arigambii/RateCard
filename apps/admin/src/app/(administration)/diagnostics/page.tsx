import Link from 'next/link';

import { requirePermission } from '@/lib/admin-auth';
import { getPlatformDiagnostics } from '@/lib/observability';

import MetricCard from '@/components/MetricCard';
import RefreshButton from '@/components/RefreshButton';

const filters = [
  { value: 'all', label: 'All checks' },
  { value: 'issues', label: 'Issues only' },
  { value: 'critical', label: 'Critical' },
  { value: 'warning', label: 'Warnings' },
  { value: 'info', label: 'Informational' },
] as const;

export const dynamic = 'force-dynamic';

export default async function DiagnosticsPage({
  searchParams,
}: {
  searchParams: Promise<{ filter?: string }>;
}) {

  await requirePermission('diagnostics.read');

  const params = await searchParams;

  const filter = filters.some(
    item => item.value === params.filter
  )
    ? params.filter
    : 'all';

  const diagnostics = await getPlatformDiagnostics();

  const critical = diagnostics.checks.filter(
    check => check.status === 'critical'
  );

  const warnings = diagnostics.checks.filter(
    check => check.status === 'warning'
  );

  const passed = diagnostics.checks.filter(
    check => check.status === 'passed'
  );

  const informational = diagnostics.checks.filter(
    check => check.severity === 'info'
  );

  const visibleChecks = diagnostics.checks.filter(
    check => {
      if (filter === 'all') return true;

      if (filter === 'issues') {
        return check.status === 'critical' ||
          check.status === 'warning';
      }

      return check.severity === filter;
    }
  );

  return (
    <>

      <div className="page-heading">

        <div>
          <h1>Database diagnostics</h1>

          <p className="description">
            Inspect platform data integrity, provisioning,
            identity relationships and media references.
          </p>
        </div>

        <RefreshButton />

      </div>

      <p className="snapshot-time">
        Last retrieved:{' '}
        {new Date(
          diagnostics.generated_at
        ).toLocaleString('en-ZA', {
          timeZone: 'UTC',
        })} UTC
      </p>

      <div className="metric-grid metric-grid-four">

        <MetricCard
          label="Passed checks"
          value={passed.length}
          tone="success"
        />

        <MetricCard
          label="Critical checks with findings"
          value={critical.length}
          tone={critical.length ? 'danger' : 'success'}
        />

        <MetricCard
          label="Warning checks with findings"
          value={warnings.length}
          tone={warnings.length ? 'warning' : 'success'}
        />

        <MetricCard
          label="Informational checks"
          value={informational.length}
        />

      </div>

      <section className="admin-panel">

        <div className="panel-heading">

          <h2>Integrity checks</h2>

          <span className="description">
            {visibleChecks.length} of{' '}
            {diagnostics.checks.length} checks
          </span>

        </div>

        <nav
          className="filter-bar"
          aria-label="Diagnostic filters"
        >
          {filters.map(item => (
            <Link
              key={item.value}
              href={`/diagnostics?filter=${item.value}`}
              aria-current={
                filter === item.value
                  ? 'page'
                  : undefined
              }
              className={
                filter === item.value
                  ? 'filter-link active'
                  : 'filter-link'
              }
            >
              {item.label}
            </Link>
          ))}
        </nav>

        {visibleChecks.length === 0 ? (

          <div className="empty-state">
            No diagnostic findings match this filter.
          </div>

        ) : (

          <div className="diagnostic-list">

            {visibleChecks.map(check => (

              <article
                className="diagnostic-row"
                key={check.code}
              >

                <div className="diagnostic-detail">

                  <h3>{check.name}</h3>

                  <p>{check.description}</p>

                  <code>{check.code}</code>

                </div>

                <div className="diagnostic-result">

                  <strong className="diagnostic-count">
                    {check.count}
                  </strong>

                  <span className={
                    `status-label status-${check.status}`
                  }>
                    {check.status === 'informational'
                      ? 'Informational'
                      : check.status}
                  </span>

                  <span className="diagnostic-severity">
                    Severity: {check.severity}
                  </span>

                </div>

              </article>

            ))}

          </div>

        )}

      </section>

      <section className="admin-panel">

        <h2>Diagnostic scope</h2>

        <p className="description">
          These checks are read-only. No records,
          accounts or media objects are automatically
          modified or deleted.
        </p>

        <p className="description">
          Storage checks validate metadata references,
          not physical image availability. Unreferenced
          media is flagged only after the configured
          24-hour grace period.
        </p>

      </section>

    </>
  );
}