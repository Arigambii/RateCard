import Link from 'next/link';

import { getModerationDetails } from '@/lib/moderation';

import type {
  CreatorDetails,
} from '@/types/creators';

export default async function CreatorModerationPanel({
  details,
  permissions,
}: {
  details: CreatorDetails;
  permissions: string[];
}) {

  if (!permissions.includes('moderation.read')) {
    return null;
  }

  const moderation = await getModerationDetails(
    'identity',
    details.identity.id,
    1
  );

  const canModerate =
    permissions.includes('profiles.moderate');

  return (

    <section className="admin-panel">

      <div className="panel-heading">

        <h2>Administrative moderation</h2>

        <span className={
          `status-label status-${
            moderation.restricted
              ? 'critical'
              : 'passed'
          }`
        }>

          {moderation.restricted
            ? 'Restricted'
            : 'No direct restriction'}

        </span>

      </div>

      <div className="account-detail-row">

        <span>Creator publication</span>

        <strong>{details.identity.status}</strong>

      </div>

      <div className="account-detail-row">

        <span>Creator audience</span>

        <strong>{details.identity.audience}</strong>

      </div>

      <div className="account-detail-row">

        <span>Historical restrictions</span>

        <strong>{moderation.total}</strong>

      </div>

      <p className="description">
        Administrative restrictions are independent
        of creator-controlled publication and audience.
      </p>

      <Link
        href={`/moderation/identity/${details.identity.id}`}
        className="secondary-button"
      >
        {canModerate
          ? 'Manage creator restriction'
          : 'Inspect moderation history'}
      </Link>

      {details.portfolio &&
       permissions.includes('portfolios.read') && (

        <div className="moderation-resource-list">

          <h3>Portfolio moderation</h3>

          {details.portfolio.projects.map(project => (

            <div
              className="moderation-resource-row"
              key={project.id}
            >

              <div>

                <strong>{project.title}</strong>

                <span className="table-secondary">
                  {project.status}
                </span>

              </div>

              <Link
                className="text-link"
                href={`/moderation/portfolio_project/${project.id}`}
              >
                Review
              </Link>

            </div>

          ))}

          {!details.portfolio.projects.length && (
            <p className="description">
              No portfolio projects recorded.
            </p>
          )}

        </div>

      )}

      {details.media &&
       permissions.includes('media.read') && (

        <div className="moderation-resource-list">

          <h3>Profile media moderation</h3>

          {details.media.profile_media.map(item => (

            <div
              key={item.id}
              className="moderation-resource-row"
            >

              <div>

                <strong className="creator-capitalize">
                  {item.media_type}
                </strong>

                <span className="table-secondary">
                  {item.id}
                </span>

              </div>

              <Link
                className="text-link"
                href={`/moderation/identity_media/${item.id}`}
              >
                Review
              </Link>

            </div>

          ))}

          {!details.media.profile_media.length && (
            <p className="description">
              No profile media recorded.
            </p>
          )}

        </div>

      )}

      {permissions.includes('audit.read') && (

        <div className="audit-resource-link">

          <Link
            href={`/audit?search=${encodeURIComponent(details.identity.id)}&resource=identity`}
            className="text-link"
          >
            Inspect identity audit events
          </Link>

        </div>

      )}

    </section>

  );
}