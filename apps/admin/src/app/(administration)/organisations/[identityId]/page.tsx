import OrganisationActivationPanel from '@/components/OrganisationActivationPanel';
import IdentityVerificationPanel from '@/components/IdentityVerificationPanel';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import type { ReactNode } from 'react';

import { requirePermission } from '@/lib/admin-auth';
import { getOrganisationDetails } from '@/lib/organisations';
import { formatDate, isUuid } from '@/lib/format';

import OrganisationMetrics from
  '@/components/OrganisationMetrics';

import OwnershipStatus from
  '@/components/OwnershipStatus';

import ProfileStatus from
  '@/components/ProfileStatus';

import RefreshButton from
  '@/components/RefreshButton';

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

      <strong className="organisation-detail-value">

        {value === null ||
         value === undefined ||
         value === ''
          ? 'Not recorded'
          : value}

      </strong>

    </div>

  );
}

function MembershipStatus({
  status,
}: {
  status: string;
}) {

  const tone = status === 'active'
    ? 'passed'
    : status === 'pending'
      ? 'warning'
      : 'critical';

  return (

    <span className={`status-label status-${tone}`}>
      {status}
    </span>

  );
}

export default async function OrganisationDetailsPage({
  params,
}: {
  params: Promise<{ identityId: string }>;
}) {

  const administrator =
    await requirePermission('organisations.read');

  const { identityId } = await params;

  if (!isUuid(identityId)) {
    notFound();
  }

  const details =
    await getOrganisationDetails(identityId);

  const {
    identity,
    organisation,
    membership_statistics: statistics,
    memberships,
    categories,
    portfolio,
    media,
  } = details;

  const permissions =
    administrator.session.permissions;

  const canReadUsers =
    permissions.includes('users.read');

  const canReadAudit =
    permissions.includes('audit.read');

  return (

    <>

      <Link
        href="/organisations"
        className="text-link"
      >
        Back to organisations
      </Link>

      <div className="page-heading account-heading">

        <div>

          <h1>{identity.display_name}</h1>

          <p className="description">
            @{identity.handle}
          </p>

          <div className="organisation-status-row">

            <ProfileStatus status={identity.status} />

            <span className="status-label status-informational">
              {identity.audience} audience
            </span>

            <OwnershipStatus
              eligibleOwners={statistics.eligible_owners}
            />

          </div>

        </div>

        <RefreshButton />

      </div>

      <IdentityVerificationPanel identityId={identityId} />

      <OrganisationActivationPanel identityId={identityId} />

      <OrganisationMetrics
        metrics={[

          {
            label: 'Total memberships',
            value: statistics.total,
          },

          {
            label: 'Active memberships',
            value: statistics.active,
          },

          {
            label: 'Eligible owners',
            value: statistics.eligible_owners,
            warning: statistics.eligible_owners === 0,
          },

          {
            label: 'Pending memberships',
            value: statistics.pending,
          },

          {
            label: 'Revoked memberships',
            value: statistics.revoked,
          },

          {
            label: 'Restricted active members',
            value: statistics.restricted_active_members,
            warning: statistics.restricted_active_members > 0,
          },

        ]}
      />

      <section className="admin-panel">

        <h2>Organisation ownership health</h2>

        <OwnershipStatus
          eligibleOwners={statistics.eligible_owners}
        />

        {statistics.eligible_owners === 0 ? (

          <p className="description">
            No active owner membership is associated with
            an active application account. Administrative
            investigation is required.
          </p>

        ) : (

          <p className="description">
            This organisation has at least one eligible
            owner.
          </p>

        )}

        <Detail
          label="Active owner memberships"
          value={statistics.owners}
        />

        <Detail
          label="Active administrator memberships"
          value={statistics.administrators}
        />

        <Detail
          label="Active standard memberships"
          value={statistics.members}
        />

        <Detail
          label="Eligible owners"
          value={statistics.eligible_owners}
        />

        <p className="description">
          An eligible owner must have the owner role,
          an active membership and an active application
          account.
        </p>

      </section>

      <div className="panel-grid">

        <section className="admin-panel">

          <h2>Corporate information</h2>

          <Detail
            label="Display name"
            value={identity.display_name}
          />

          <Detail
            label="Legal name"
            value={organisation.legal_name}
          />

          <Detail
            label="Country"
            value={organisation.country_code}
          />

          <Detail
            label="Website"
            value={organisation.website}
          />

          <Detail
            label="Created"
            value={formatDate(organisation.created_at)}
          />

          <Detail
            label="Updated"
            value={formatDate(organisation.updated_at)}
          />

        </section>

        <section className="admin-panel">

          <h2>Professional identity</h2>

          <Detail label="Identity ID" value={identity.id} />

          <Detail label="Kind" value={identity.kind} />

          <Detail label="Handle" value={identity.handle} />

          <Detail
            label="Publication"
            value={<ProfileStatus status={identity.status} />}
          />

          <Detail label="Audience" value={identity.audience} />

          <Detail label="Version" value={identity.version} />

          <Detail
            label="Updated"
            value={formatDate(identity.updated_at)}
          />

        </section>

      </div>

      <section className="admin-panel">

        <h2>Organisation description</h2>

        <div className="organisation-description">

          {organisation.description?.trim() ||
            'No organisation description recorded.'}

        </div>

        <h3>Professional biography</h3>

        <div className="organisation-description">

          {identity.bio?.trim() ||
            'No professional biography recorded.'}

        </div>

      </section>

      <section className="admin-panel">

        <h2>Organisation memberships</h2>

        {memberships === null ? (

          <p className="description">

            Individual membership information requires
            the users.read permission.

          </p>

        ) : memberships.length === 0 ? (

          <div className="empty-state">

            No organisation memberships recorded.

          </div>

        ) : (

          <>

            <div className="table-scroll">

              <table className="data-table organisation-member-table">

                <thead>

                  <tr>

                    <th>Member</th>
                    <th>Role</th>
                    <th>Membership</th>
                    <th>Account</th>
                    <th>Eligibility</th>
                    <th>Last sign-in</th>
                    <th>Action</th>

                  </tr>

                </thead>

                <tbody>

                  {memberships.map(member => {

                    const eligible =
                      member.membership_status === 'active' &&
                      member.account_status === 'active';

                    return (

                      <tr key={member.user_id}>

                        <td>

                          <strong>

                            {member.email ?? 'Unknown email'}

                          </strong>

                          <span className="table-secondary">

                            {member.user_id}

                          </span>

                        </td>

                        <td className="organisation-capitalize">
                          {member.role}
                        </td>

                        <td>

                          <MembershipStatus
                            status={member.membership_status}
                          />

                        </td>

                        <td>

                          <MembershipStatus
                            status={member.account_status}
                          />

                        </td>

                        <td>

                          <span className={
                            `status-label status-${
                              eligible ? 'passed' : 'warning'
                            }`
                          }>

                            {eligible
                              ? 'Eligible'
                              : 'Not eligible'}

                          </span>

                        </td>

                        <td>

                          {member.last_sign_in_at
                            ? formatDate(member.last_sign_in_at)
                            : 'Never recorded'}

                        </td>

                        <td>

                          {canReadUsers && (

                            <Link
                              href={`/users/${member.user_id}`}
                              className="text-link"
                            >
                              Inspect account
                            </Link>

                          )}

                        </td>

                      </tr>

                    );

                  })}

                </tbody>

              </table>

            </div>

            <p className="description">

              Showing {memberships.length} of{' '}
              {statistics.total} membership records.

            </p>

          </>

        )}

      </section>

      <section className="admin-panel">

        <h2>Professional categories</h2>

        <div className="organisation-category-grid">

          {categories.map(category => (

            <div
              key={category.id}
              className="organisation-category"
            >

              <strong>{category.name}</strong>

              <span className="table-secondary">
                {category.kind}
                {!category.active ? ' - inactive' : ''}
              </span>

            </div>

          ))}

        </div>

        {!categories.length && (

          <p className="description">
            No categories assigned.
          </p>

        )}

      </section>

      {portfolio && (

        <section className="admin-panel">

          <h2>Associated portfolio projects</h2>

          <OrganisationMetrics
            metrics={[

              {
                label: 'Total projects',
                value: portfolio.total,
              },

              {
                label: 'Published',
                value: portfolio.published,
              },

              {
                label: 'Draft',
                value: portfolio.draft,
              },

              {
                label: 'Archived',
                value: portfolio.archived,
              },

            ]}
          />

          <div className="table-scroll">

            <table className="data-table">

              <thead>

                <tr>
                  <th>Project</th>
                  <th>Status</th>
                  <th>Featured</th>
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

                    <td>{formatDate(project.updated_at)}</td>

                  </tr>

                ))}

                {!portfolio.projects.length && (

                  <tr>

                    <td colSpan={4}>
                      No portfolio projects recorded.
                    </td>

                  </tr>

                )}

              </tbody>

            </table>

          </div>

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
            label="Identity media"
            value={media.identity_media_count}
          />

          <Detail
            label="Portfolio media"
            value={media.portfolio_media_count}
          />

          {media.identity_media.map(item => (

            <article
              key={item.id}
              className="organisation-media-record"
            >

              <div className="panel-heading">

                <strong className="organisation-capitalize">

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

            </article>

          ))}

          {!media.identity_media.length && (

            <p className="description">

              No organisation identity media recorded.

            </p>

          )}

          <p className="description">

            Storage metadata inspection does not verify
            physical image availability.

          </p>

        </section>

      )}

      <section className="admin-panel">

        <h2>Administrative controls</h2>

        <p className="description">

          Organisation inspection is currently read-only.
          Membership changes, ownership transfers and
          organisation-specific moderation require
          additional authorization infrastructure.

        </p>

        {canReadAudit && (

          <Link
            href={`/audit?search=${encodeURIComponent(identity.id)}`}
            className="text-link"
          >

            Search associated audit events

          </Link>

        )}

      </section>

    </>

  );
}
