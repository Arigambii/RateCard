import Link from 'next/link';

import { requirePermission } from '@/lib/admin-auth';

import {
  getPlatformOverview,
  getPlatformHealth,
  getPlatformDiagnostics,
} from '@/lib/observability';

import MetricCard from '@/components/MetricCard';
import RefreshButton from '@/components/RefreshButton';
import RegistrationChart from '@/components/RegistrationChart';

export const dynamic = 'force-dynamic';

export default async function DashboardPage() {

  const administrator =
    await requirePermission('dashboard.read');

  const canViewDiagnostics =
    administrator.session.permissions.includes(
      'diagnostics.read'
    );

  const [overview, health, diagnostics] =
    await Promise.all([
      getPlatformOverview(),
      getPlatformHealth(),
      canViewDiagnostics
        ? getPlatformDiagnostics()
        : Promise.resolve(null),
    ]);

  const restrictedAccounts =
    overview.accounts.suspended +
    overview.accounts.deactivated;

  const criticalIssues =
    diagnostics?.checks
      .filter(check => check.status === 'critical')
      .reduce((sum, check) => sum + check.count, 0) ?? 0;

  const warningIssues =
    diagnostics?.checks
      .filter(check => check.status === 'warning')
      .reduce((sum, check) => sum + check.count, 0) ?? 0;

  const protectedTables =
    health.row_level_security.public_tables_protected +
    health.row_level_security.admin_tables_protected;

  const totalTables =
    health.row_level_security.public_tables +
    health.row_level_security.admin_tables;

  return (
    <>
      <div className="page-heading">

        <div>
          <h1>Overview</h1>

          <p className="description">
            Live platform metrics and operational health.
          </p>
        </div>

        <RefreshButton />

      </div>

      <p className="snapshot-time">
        Last retrieved:{' '}
        {new Date(
          overview.generated_at
        ).toLocaleString('en-ZA', {
          timeZone: 'UTC',
        })} UTC
      </p>

      <div className="metric-grid">

        <MetricCard
          label="Total accounts"
          value={overview.accounts.total}
          description={
            `${overview.accounts.registered_last_7_days} new in the last 7 days`
          }
        />

        <MetricCard
          label="Active accounts"
          value={overview.accounts.active}
          tone="success"
        />

        <MetricCard
          label="Restricted accounts"
          value={restrictedAccounts}
          tone={restrictedAccounts > 0 ? 'warning' : 'normal'}
          description={
            `${overview.accounts.suspended} suspended / ` +
            `${overview.accounts.deactivated} deactivated`
          }
        />

        <MetricCard
          label="Creator profiles"
          value={overview.identities.individual_profiles}
        />

        <MetricCard
          label="Portfolio projects"
          value={overview.portfolio.total}
          description={
            `${overview.portfolio.published} published`
          }
        />

        <MetricCard
          label="Media records"
          value={
            overview.media.identity_media +
            overview.media.portfolio_media
          }
          description={
            `${overview.media.storage_objects} storage metadata records`
          }
        />

      </div>

      <RegistrationChart
        points={overview.registrations}
      />

      <div className="panel-grid">

        <section className="admin-panel">

          <h2>Identity statistics</h2>

          <div className="stat-row">
            <span>Total identities</span>
            <strong>{overview.identities.total}</strong>
          </div>

          <div className="stat-row">
            <span>Organisations</span>
            <strong>{overview.identities.organisations}</strong>
          </div>

          <div className="stat-row">
            <span>Published identities</span>
            <strong>{overview.identities.published}</strong>
          </div>

          <div className="stat-row">
            <span>Draft identities</span>
            <strong>{overview.identities.draft}</strong>
          </div>

          <div className="stat-row">
            <span>Archived identities</span>
            <strong>{overview.identities.archived}</strong>
          </div>

        </section>

        <section className="admin-panel">

          <h2>Portfolio statistics</h2>

          <div className="stat-row">
            <span>Published projects</span>
            <strong>{overview.portfolio.published}</strong>
          </div>

          <div className="stat-row">
            <span>Draft projects</span>
            <strong>{overview.portfolio.draft}</strong>
          </div>

          <div className="stat-row">
            <span>Archived projects</span>
            <strong>{overview.portfolio.archived}</strong>
          </div>

          <div className="stat-row">
            <span>Portfolio images</span>
            <strong>{overview.media.portfolio_media}</strong>
          </div>

          <div className="stat-row">
            <span>Profile images</span>
            <strong>{overview.media.identity_media}</strong>
          </div>

        </section>

      </div>

      <section className="admin-panel">

        <h2>Database health</h2>

        <div className="stat-row">
          <span>Database query execution</span>
          <span className="status-label status-passed">
            Reachable
          </span>
        </div>

        <div className="stat-row">
          <span>PostgreSQL version</span>
          <strong>{health.database.server_version}</strong>
        </div>

        <div className="stat-row">
          <span>Authentication metadata</span>
          <span className="status-label status-passed">
            Readable
          </span>
        </div>

        <div className="stat-row">
          <span>Storage metadata</span>
          <span className="status-label status-passed">
            Readable
          </span>
        </div>

        <div className="stat-row">
          <span>Configured media buckets</span>
          <strong>
            {health.storage_metadata.configured_buckets}/2
          </strong>
        </div>

        <div className="stat-row">
          <span>Tables with row-level security enabled</span>
          <strong className={
            protectedTables === totalTables
              ? 'tone-success'
              : 'tone-danger'
          }>
            {protectedTables}/{totalTables}
          </strong>
        </div>

        <p className="description">
          Database metadata checks only. Authentication
          service availability and physical object storage
          require separate probes.
        </p>

      </section>

      {diagnostics && (
        <section className="admin-panel">

          <div className="panel-heading">
            <h2>Database integrity</h2>

            <Link
              href="/diagnostics"
              className="text-link"
            >
              View diagnostics
            </Link>
          </div>

          <div className="metric-grid">

            <MetricCard
              label="Checks executed"
              value={diagnostics.checks.length}
            />

            <MetricCard
              label="Critical findings"
              value={criticalIssues}
              tone={criticalIssues > 0
                ? 'danger'
                : 'success'}
            />

            <MetricCard
              label="Warning findings"
              value={warningIssues}
              tone={warningIssues > 0
                ? 'warning'
                : 'success'}
            />

          </div>

        </section>
      )}

      <section className="admin-panel">

        <h2>Current administrative session</h2>

        <div className="stat-row">
          <span>Account</span>
          <strong>{administrator.email}</strong>
        </div>

        <div className="stat-row">
          <span>Administrative roles</span>
          <strong>
            {administrator.session.roles
              .map(role => role.name)
              .join(', ')}
          </strong>
        </div>

        <div className="stat-row">
          <span>Effective permissions</span>
          <strong>
            {administrator.session.permissions.length}
          </strong>
        </div>

      </section>

    </>
  );
}