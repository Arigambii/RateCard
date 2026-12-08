import Link from 'next/link';

import type { ReactNode } from 'react';

import { getSystemHealth } from '@/lib/system-health';
import { formatDate } from '@/lib/format';
import { formatBytes } from '@/lib/media-format';

import RefreshButton from '@/components/RefreshButton';
import ServiceHealthCard from '@/components/ServiceHealthCard';

export const dynamic = 'force-dynamic';

function Detail({
  label,
  value,
}: {
  label: string;
  value: ReactNode;
}) {

  return (
    <div className="account-detail-row">
      <span>{label}</span>
      <strong className="storage-wrap">
        {value ?? 'Unavailable'}
      </strong>
    </div>
  );
}

function formatUptime(seconds: number): string {

  const days = Math.floor(seconds / 86400);

  const hours = Math.floor(
    (seconds % 86400) / 3600
  );

  const minutes = Math.floor(
    (seconds % 3600) / 60
  );

  return `${days}d ${hours}h ${minutes}m`;
}

function SecurityCheck({
  label,
  passed,
}: {
  label: string;
  passed: boolean;
}) {

  return (
    <Detail
      label={label}
      value={
        <span className={`status-label status-${passed ? 'passed' : 'critical'}`}>
          {passed ? 'Passed' : 'Review required'}
        </span>
      }
    />
  );
}

export default async function SystemHealthPage() {

  const health = await getSystemHealth();

  const {
    database,
    migrations,
    security,
    services,
  } = health;

  const healthyCount = services.filter(
    service => service.status === 'healthy'
  ).length;

  const degradedCount = services.filter(
    service => service.status === 'degraded'
  ).length;

  const unavailableCount = services.filter(
    service => service.status === 'unavailable'
  ).length;

  const unknownCount = services.filter(
    service =>
      service.status === 'unknown' ||
      service.status === 'not_configured'
  ).length;

  const utilization =
    database?.connections.connection_utilization_percent ??
    null;

  const utilizationTone =
    utilization === null
      ? 'informational'
      : utilization >= 90
        ? 'critical'
        : utilization >= 70
          ? 'warning'
          : 'passed';

  return (

    <>

      <div className="page-heading">

        <div>

          <h1>System Health</h1>

          <p className="description">

            Live infrastructure diagnostics,
            service availability and database capacity.

          </p>

          <span className="status-label status-informational">

            Environment: {health.environment}

          </span>

        </div>

        <RefreshButton />

      </div>

      <div className="system-health-summary">

        {[
          ['Healthy checks', healthyCount],
          ['Degraded checks', degradedCount],
          ['Unavailable checks', unavailableCount],
          ['Unknown / not configured', unknownCount],
        ].map(([label, value]) => (

          <article className="admin-panel" key={label}>

            <span>{label}</span>

            <strong>{value}</strong>

          </article>

        ))}

      </div>

      <section className="admin-panel">

        <h2>Live service availability</h2>

        <p className="description">

          These checks run from the administration server.
          They do not measure connectivity from individual
          mobile devices or external user networks.

        </p>

        <div className="system-service-grid">

          {services.map(service => (

            <ServiceHealthCard
              key={service.id}
              service={service}
            />

          ))}

        </div>

      </section>

      <div className="panel-grid">

        <section className="admin-panel">

          <h2>Database capacity</h2>

          {database ? (

            <>

              <div className="storage-total-size">
                {formatBytes(database.database_size_bytes)}
              </div>

              <Detail
                label="PostgreSQL version"
                value={database.server_version}
              />

              <Detail
                label="Database"
                value={database.database_name}
              />

              <Detail
                label="Server uptime"
                value={formatUptime(database.uptime_seconds)}
              />

              <Detail
                label="Server started"
                value={formatDate(database.server_started_at)}
              />

              <Detail
                label="Database connections"
                value={database.connections.database_client_connections}
              />

              <Detail
                label="Instance connections"
                value={database.connections.instance_client_connections}
              />

              <Detail
                label="Maximum connections"
                value={database.connections.max_connections}
              />

              <Detail
                label="Connection utilization"
                value={
                  <span className={`status-label status-${utilizationTone}`}>
                    {utilization === null
                      ? 'Unknown'
                      : `${utilization.toFixed(2)}%`}
                  </span>
                }
              />

              {utilization !== null && (

                <progress
                  className="system-capacity-progress"
                  max={100}
                  value={Math.max(0, Math.min(100, utilization))}
                  aria-label="Database connection utilization"
                />

              )}

              <Detail
                label="Active connections"
                value={database.connections.active}
              />

              <Detail
                label="Idle connections"
                value={database.connections.idle}
              />

              <Detail
                label="Idle in transaction"
                value={database.connections.idle_in_transaction}
              />

              <Detail
                label="Active connections waiting"
                value={database.connections.waiting}
              />

              <p className="description">

                Nominal connection utilization does not
                account for reserved slots or external
                connection pooler limits.

              </p>

            </>

          ) : (

            <p className="description">
              Database diagnostics unavailable.
            </p>

          )}

        </section>

        <section className="admin-panel">

          <h2>Security configuration</h2>

          {security ? (

            <>

              <SecurityCheck
                label="Application table RLS"
                passed={security.rls.rls_disabled === 0}
              />

              <Detail
                label="RLS enabled"
                value={`${security.rls.rls_enabled} / ${security.rls.total_tables}`}
              />

              <SecurityCheck
                label="Private media buckets"
                passed={
                  security.storage_buckets.length === 2 &&
                  security.storage_buckets.every(
                    bucket =>
                      bucket.exists &&
                      bucket.private === true
                  )
                }
              />

              <SecurityCheck
                label="Protected admin objects"
                passed={
                  security.administrative_client_table_privileges.length === 0
                }
              />

              <SecurityCheck
                label="Protected admin schema"
                passed={
                  !security.administrative_schema_access.anonymous &&
                  !security.administrative_schema_access.authenticated
                }
              />

              <Detail
                label="System roles"
                value={security.administration.system_roles}
              />

              <Detail
                label="Defined permissions"
                value={security.administration.defined_permissions}
              />

              <Detail
                label="Eligible permanent Super Admins"
                value={
                  <span className={`status-label status-${
                    security.administration.eligible_permanent_super_admins >= 2
                      ? 'passed'
                      : security.administration.eligible_permanent_super_admins === 1
                        ? 'warning'
                        : 'critical'
                  }`}>
                    {security.administration.eligible_permanent_super_admins}
                  </span>
                }
              />

              <Detail
                label="Expired assignments"
                value={security.administration.expired_assignments}
              />

              <Detail
                label="Restricted administrative accounts"
                value={security.administration.restricted_accounts_with_assignments}
              />

              {security.rls.unprotected_tables.map(table => (

                <p
                  key={`${table.schema}.${table.table}`}
                  className="system-health-warning"
                >
                  RLS disabled: {table.schema}.{table.table}
                </p>

              ))}

              {security.administrative_client_table_privileges.map(grant => (

                <p
                  key={`${grant.role_name}:${grant.object_name}:${grant.privilege}`}
                  className="system-health-warning"
                >
                  Unexpected grant: {grant.role_name}
                  {' - '}{grant.privilege}
                  {' on '}{grant.object_name}
                </p>

              ))}

              <p className="description">

                These are configuration checks.
                They do not replace authorization testing.

              </p>

            </>

          ) : (

            <p className="description">
              Security diagnostics unavailable.
            </p>

          )}

        </section>

      </div>

      {database?.statistics && (

        <section className="admin-panel">

          <h2>Database activity</h2>

          <Detail
            label="Cache hit ratio"
            value={
              database.statistics.cache_hit_percent === null
                ? 'Unavailable'
                : `${database.statistics.cache_hit_percent.toFixed(2)}%`
            }
          />

          <Detail
            label="Committed transactions"
            value={database.statistics.committed_transactions.toLocaleString('en-ZA')}
          />

          <Detail
            label="Rolled-back transactions"
            value={database.statistics.rolled_back_transactions.toLocaleString('en-ZA')}
          />

          <Detail
            label="Deadlocks"
            value={database.statistics.deadlocks}
          />

          <Detail
            label="Temporary files"
            value={database.statistics.temporary_files}
          />

          <Detail
            label="Temporary file volume"
            value={formatBytes(database.statistics.temporary_bytes)}
          />

          <Detail
            label="Statistics reset"
            value={
              database.statistics.statistics_reset_at
                ? formatDate(database.statistics.statistics_reset_at)
                : 'Unknown'
            }
          />

          <p className="description">

            PostgreSQL cumulative statistics, not
            historical monitoring samples or application
            transaction counts.

          </p>

        </section>

      )}

      {database && (

        <section className="admin-panel">

          <h2>Application table capacity</h2>

          <div className="table-scroll">

            <table className="data-table system-table">

              <thead>
                <tr>
                  <th>Table</th>
                  <th>Total size</th>
                  <th>Relation size</th>
                  <th>Indexes</th>
                  <th>Estimated rows</th>
                  <th>Estimated dead rows</th>
                </tr>
              </thead>

              <tbody>

                {database.tables.map(table => (

                  <tr key={`${table.schema_name}.${table.table_name}`}>

                    <td>
                      <strong>
                        {table.schema_name}.{table.table_name}
                      </strong>
                    </td>

                    <td>{formatBytes(table.total_bytes)}</td>
                    <td>{formatBytes(table.relation_bytes)}</td>
                    <td>{formatBytes(table.index_bytes)}</td>

                    <td>{table.estimated_live_rows.toLocaleString('en-ZA')}</td>

                    <td>{table.estimated_dead_rows.toLocaleString('en-ZA')}</td>

                  </tr>

                ))}

              </tbody>

            </table>

          </div>

          <p className="description">
            Showing up to 50 application tables by total size.
          </p>

        </section>

      )}

      <section className="admin-panel">

        <h2>Migration inventory</h2>

        {migrations ? (

          <>

            <Detail
              label="Applied migrations"
              value={migrations.applied_count}
            />

            <Detail
              label="Latest migration version"
              value={migrations.latest_version}
            />

            <Detail
              label="Inventory status"
              value={migrations.status}
            />

            <details className="system-migration-list">

              <summary>
                Inspect applied migration versions
              </summary>

              {migrations.versions.map(version => (

                <div key={version}>
                  <code>{version}</code>
                </div>

              ))}

            </details>

            <p className="description">

              Applied migration inventory only.
              Deployment drift comparison has not
              yet been implemented.

            </p>

          </>

        ) : (

          <p className="description">
            Migration inventory unavailable.
          </p>

        )}

      </section>

      <section className="admin-panel">

        <h2>Monitoring scope</h2>

        <p className="description">

          Checks are executed on demand when this page
          is rendered or refreshed. There is no background
          monitoring, incident history or uptime SLA
          calculation in this implementation.

        </p>

        <p className="description">

          Authentication and storage HTTP checks do
          not perform test logins, uploads or downloads.

        </p>

        <Link
          href="/diagnostics"
          className="secondary-button"
        >
          Open application integrity diagnostics
        </Link>

        <p className="description">

          Last checked: {formatDate(health.generated_at)}

        </p>

      </section>

    </>

  );
}