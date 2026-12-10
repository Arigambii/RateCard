import IdentityVerificationPanel from '@/components/IdentityVerificationPanel';
import CreatorModerationPanel from '@/components/CreatorModerationPanel';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { requirePermission } from '@/lib/admin-auth';
import { getCreatorDetails } from '@/lib/creators';

import {
  formatDate,
  isUuid,
} from '@/lib/format';

import MetricCard from '@/components/MetricCard';
import RefreshButton from '@/components/RefreshButton';
import ProfileStatus from '@/components/ProfileStatus';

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
      <strong>
        {value === null || value === undefined || value === ''
          ? 'Not recorded'
          : value}
      </strong>
    </div>
  );
}

export default async function CreatorDetailsPage({
  params,
}: {
  params: Promise<{ identityId: string }>;
}) {

  const administrator =
    await requirePermission('profiles.read');

  const { identityId } = await params;

  if (!isUuid(identityId)) {
    notFound();
  }

  const details = await getCreatorDetails(identityId);

  const {
    identity,
    profile,
    owner,
    categories,
    portfolio,
    media,
  } = details;

  const canInspectUser =
    administrator.session.permissions.includes(
      'users.read'
    );

  const categoryKinds = Array.from(
    new Set(categories.map(category => category.kind))
  );

  return (
    <>

      <Link href="/creators" className="text-link">
        Back to creators
      </Link>

      <div className="page-heading account-heading">

        <div>

          <h1>{identity.display_name}</h1>

          <p className="description">
            @{identity.handle}
          </p>

          <p className="creator-headline">
            {profile.headline}
          </p>

          <div className="creator-status-row">

            <ProfileStatus status={identity.status} />

            <span className="status-label status-informational">
              {identity.audience} audience
            </span>

          </div>

        </div>

        <RefreshButton />

      </div>

      <IdentityVerificationPanel identityId={identityId} />

      <div className="metric-grid">

        <MetricCard
          label="Assigned categories"
          value={categories.length}
        />

        {portfolio && (

          <MetricCard
            label="Portfolio projects"
            value={portfolio.total}
          />

        )}

        {media && (

          <MetricCard
            label="Media records"
            value={
              media.profile_media_count +
              media.portfolio_media_count
            }
          />

        )}

      </div>

      <section className="admin-panel">

        <h2>Professional profile</h2>

        <Detail
          label="Display name"
          value={identity.display_name}
        />

        <Detail
          label="Profile handle"
          value={`@${identity.handle}`}
        />

        <Detail
          label="Headline"
          value={profile.headline}
        />

        <Detail
          label="City"
          value={profile.city?.trim()}
        />

        <Detail
          label="Country"
          value={profile.country_code}
        />

        <Detail
          label="Availability"
          value={profile.availability?.replaceAll('_', ' ')}
        />

        <h3 className="creator-section-label">
          Biography
        </h3>

        <div className="creator-biography">

          {identity.bio?.trim() || 'No biography recorded.'}

        </div>

      </section>

      <div className="panel-grid">

        <section className="admin-panel">

          <h2>Identity record</h2>

          <Detail label="Identity ID" value={identity.id} />

          <Detail label="Identity type" value={identity.kind} />

          <Detail
            label="Publication status"
            value={
              <ProfileStatus status={identity.status} />
            }
          />

          <Detail label="Audience" value={identity.audience} />

          <Detail label="Version" value={identity.version} />

          <Detail
            label="Created"
            value={formatDate(identity.created_at)}
          />

          <Detail
            label="Last updated"
            value={formatDate(identity.updated_at)}
          />

        </section>

        <section className="admin-panel">

          <h2>Account ownership</h2>

          {owner ? (

            <>

              <Detail label="Email" value={owner.email} />

              <Detail label="User ID" value={owner.user_id} />

              <Detail
                label="Authentication subject"
                value={owner.auth_subject}
              />

              <Detail
                label="Account status"
                value={owner.status}
              />

              <Detail
                label="Account created"
                value={formatDate(owner.created_at)}
              />

              <Detail
                label="Last sign-in"
                value={formatDate(owner.last_sign_in_at)}
              />

              {canInspectUser && (

                <div className="audit-resource-link">

                  <Link
                    href={`/users/${owner.user_id}`}
                    className="text-link"
                  >
                    Inspect owner account
                  </Link>

                </div>

              )}

            </>

          ) : (

            <p className="description">
              Account ownership information is unavailable
              under your current permissions.
            </p>

          )}

        </section>

      </div>

      <section className="admin-panel">

        <h2>Professional categories</h2>

        {!categories.length && (

          <p className="description">
            No professional categories have been assigned.
          </p>

        )}

        {categoryKinds.map(kind => (

          <div key={kind} className="creator-category-group">

            <h3>{kind}</h3>

            <div className="permission-grid">

              {categories
                .filter(category => category.kind === kind)
                .map(category => (

                  <span
                    key={category.id}
                    className="permission-label"
                  >
                    {category.name}
                    {!category.active ? ' (inactive)' : ''}
                  </span>

                ))}

            </div>

          </div>

        ))}

      </section>

      {portfolio && (

        <section className="admin-panel">

          <h2>Associated portfolio projects</h2>

          <div className="metric-grid">

            <MetricCard
              label="Published"
              value={portfolio.published}
              tone="success"
            />

            <MetricCard
              label="Draft"
              value={portfolio.draft}
            />

            <MetricCard
              label="Archived"
              value={portfolio.archived}
            />

          </div>

          {portfolio.projects.length > 0 ? (

            <div className="table-scroll">

              <table className="data-table creator-project-table">

                <thead>

                  <tr>
                    <th>Project</th>
                    <th>Status</th>
                    <th>Featured</th>
                    <th>Version</th>
                    {media && <th>Media</th>}
                    <th>Updated</th>
                  </tr>

                </thead>

                <tbody>

                  {portfolio.projects.map(project => (

                    <tr key={project.id}>

                      <td>

                        <strong>{project.title}</strong>

                        <span className="table-secondary">
                          {project.id}
                        </span>

                      </td>

                      <td>

                        <ProfileStatus status={project.status} />

                      </td>

                      <td>{project.featured ? 'Yes' : 'No'}</td>

                      <td>{project.version}</td>

                      {media && (
                        <td>{project.media_count ?? 'Unavailable'}</td>
                      )}

                      <td>{formatDate(project.updated_at)}</td>

                    </tr>

                  ))}

                </tbody>

              </table>

            </div>

          ) : (

            <p className="description">
              No portfolio projects recorded.
            </p>

          )}

          <p className="description">
            Showing {portfolio.projects.length} of{' '}
            {portfolio.total} project summaries.
          </p>

        </section>

      )}

      {media && (

        <section className="admin-panel">

          <h2>Media relationships</h2>

          <Detail
            label="Profile media records"
            value={media.profile_media_count}
          />

          <Detail
            label="Portfolio media records"
            value={media.portfolio_media_count}
          />

          {media.profile_media.map(item => (

            <article
              key={item.id}
              className="creator-media-record"
            >

              <div className="panel-heading">

                <strong className="creator-capitalize">
                  {item.media_type}
                </strong>

                <span className={
                  `status-label status-${
                    item.storage_record_exists
                      ? 'passed'
                      : 'critical'
                  }`
                }>

                  {item.storage_record_exists
                    ? 'Storage metadata found'
                    : 'Missing storage metadata'}

                </span>

              </div>

              <Detail label="Media ID" value={item.id} />

              <Detail label="Bucket" value="identity-media" />

              <Detail
                label="Storage path"
                value={item.storage_path}
              />

              <Detail
                label="Alternative text"
                value={item.alt_text}
              />

              <Detail
                label="Created"
                value={formatDate(item.created_at)}
              />

              <Detail
                label="Last updated"
                value={formatDate(item.updated_at)}
              />

            </article>

          ))}

          {!media.profile_media.length && (

            <p className="description">
              No avatar or cover media recorded.
            </p>

          )}

          <p className="description">
            Storage checks confirm metadata references only.
            Physical image availability has not been verified.
          </p>

        </section>

      )}

      <CreatorModerationPanel
        details={details}
        permissions={administrator.session.permissions}
      />

    </>
  );
}
