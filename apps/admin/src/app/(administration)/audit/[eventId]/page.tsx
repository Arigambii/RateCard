import Link from 'next/link';
import { notFound } from 'next/navigation';

import { requirePermission } from '@/lib/admin-auth';
import { getAuditEvent } from '@/lib/audit';

import {
  formatDate,
  isUuid,
} from '@/lib/format';

import AuditAction from '@/components/AuditAction';

export const dynamic = 'force-dynamic';

function Detail({
  label,
  value,
}: {
  label: string;
  value: React.ReactNode;
}) {
  return (
    <div className="account-detail-row">
      <span>{label}</span>
      <strong>{value ?? 'Not recorded'}</strong>
    </div>
  );
}

function JsonValue({
  value,
}: {
  value: unknown;
}) {

  return (

    <pre className="audit-json">

      {value === null || value === undefined
        ? 'No recorded value'
        : JSON.stringify(value, null, 2)}

    </pre>

  );
}

export default async function AuditEventPage({
  params,
}: {
  params: Promise<{ eventId: string }>;
}) {

  const administrator =
    await requirePermission('audit.read');

  const { eventId } = await params;

  if (!isUuid(eventId)) {
    notFound();
  }

  const event = await getAuditEvent(eventId);

  const canInspectUser =
    administrator.session.permissions.includes(
      'users.read'
    );

  const previous = event.previous_values ?? {};
  const current = event.new_values ?? {};

  const changedFields = Array.from(
    new Set([
      ...Object.keys(previous),
      ...Object.keys(current),
    ])
  )
    .filter(
      key =>
        JSON.stringify(previous[key]) !==
        JSON.stringify(current[key])
    )
    .sort();

  return (
    <>

      <Link href="/audit" className="text-link">
        Back to audit logs
      </Link>

      <div className="page-heading account-heading">

        <div>

          <h1>Audit event</h1>

          <p className="description">
            {formatDate(event.created_at)}
          </p>

          <AuditAction action={event.action} />

        </div>

      </div>

      <section className="admin-panel">

        <h2>Event details</h2>

        <Detail
          label="Event ID"
          value={event.id}
        />

        <Detail
          label="Action"
          value={event.action}
        />

        <Detail
          label="Recorded at"
          value={formatDate(event.created_at)}
        />

        <Detail
          label="Resource type"
          value={event.resource_type}
        />

        <Detail
          label="Resource ID"
          value={event.resource_id}
        />

        <Detail
          label="Administrative reason"
          value={event.reason}
        />

        {canInspectUser &&
         event.resource_type === 'user' &&
         event.resource_id &&
         isUuid(event.resource_id) && (

          <div className="audit-resource-link">

            <Link
              href={`/users/${event.resource_id}`}
              className="text-link"
            >
              Inspect associated user account
            </Link>

          </div>

        )}

      </section>

      <section className="admin-panel">

        <h2>Administrative actor</h2>

        <Detail
          label="Current email"
          value={
            event.actor_email ??
            (
              event.actor_user_id ||
              event.actor_auth_subject
                ? 'Unresolved administrator'
                : 'System or database bootstrap'
            )
          }
        />

        <Detail
          label="Application user ID"
          value={event.actor_user_id}
        />

        <Detail
          label="Authentication subject"
          value={event.actor_auth_subject}
        />

        {canInspectUser &&
         event.actor_user_id &&
         isUuid(event.actor_user_id) && (

          <div className="audit-resource-link">

            <Link
              href={`/users/${event.actor_user_id}`}
              className="text-link"
            >
              Inspect administrator account
            </Link>

          </div>

        )}

      </section>

      <section className="admin-panel">

        <h2>Recorded changes</h2>

        {changedFields.length > 0 ? (

          <div className="table-scroll">

            <table className="data-table audit-change-table">

              <thead>
                <tr>
                  <th>Field</th>
                  <th>Previous value</th>
                  <th>New value</th>
                </tr>
              </thead>

              <tbody>

                {changedFields.map(key => (

                  <tr key={key}>

                    <td><code>{key}</code></td>

                    <td>
                      <JsonValue value={previous[key]} />
                    </td>

                    <td>
                      <JsonValue value={current[key]} />
                    </td>

                  </tr>

                ))}

              </tbody>

            </table>

          </div>

        ) : (

          <p className="description">
            No field-level changes were detected
            in the recorded values.
          </p>

        )}

      </section>

      <div className="panel-grid">

        <section className="admin-panel">

          <h2>Previous values</h2>

          <JsonValue value={event.previous_values} />

        </section>

        <section className="admin-panel">

          <h2>New values</h2>

          <JsonValue value={event.new_values} />

        </section>

      </div>

      <section className="admin-panel">

        <h2>Event metadata</h2>

        <JsonValue value={event.metadata} />

      </section>

    </>
  );
}