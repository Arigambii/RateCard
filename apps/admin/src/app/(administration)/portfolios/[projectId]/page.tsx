import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';

import type { ReactNode } from 'react';

import { requirePermission } from '@/lib/admin-auth';

import {
  getPortfolioDetails,
  listPortfolioMedia,
} from '@/lib/portfolios';

import { formatDate, isUuid } from '@/lib/format';

import ProfileStatus from '@/components/ProfileStatus';
import RefreshButton from '@/components/RefreshButton';
import PortfolioMetrics from '@/components/PortfolioMetrics';
import PortfolioVisibility from '@/components/PortfolioVisibility';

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

      <strong className="portfolio-detail-value">

        {value === null ||
         value === undefined ||
         value === ''
          ? 'Not recorded'
          : value}

      </strong>

    </div>

  );
}

function Condition({
  label,
  passed,
}: {
  label: string;
  passed: boolean | null;
}) {

  return (

    <div className="portfolio-visibility-condition">

      <span>{label}</span>

      <span className={
        `status-label status-${
          passed === null
            ? 'informational'
            : passed
              ? 'passed'
              : 'warning'
        }`
      }>

        {passed === null
          ? 'Unavailable'
          : passed
            ? 'Satisfied'
            : 'Not satisfied'}

      </span>

    </div>

  );
}

export default async function PortfolioDetailsPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string }>;
  searchParams: Promise<
    Record<string, string | string[] | undefined>
  >;
}) {

  const administrator =
    await requirePermission('portfolios.read');

  const { projectId } = await params;

  if (!isUuid(projectId)) {
    notFound();
  }

  const permissions =
    administrator.session.permissions;

  const canReadMedia =
    permissions.includes('media.read');

  const canReadModeration =
    permissions.includes('moderation.read');

  const canReadAudit =
    permissions.includes('audit.read');

  const query = await searchParams;

  const requestedPage = Number(
    typeof query.mediaPage === 'string'
      ? query.mediaPage
      : '1'
  );

  const mediaPage = Number.isSafeInteger(requestedPage)
    ? Math.max(1, Math.min(requestedPage, 40001))
    : 1;

  const [details, mediaDirectory] = await Promise.all([

    getPortfolioDetails(projectId),

    canReadMedia
      ? listPortfolioMedia(
          projectId,
          25,
          (mediaPage - 1) * 25
        )
      : Promise.resolve(null),

  ]);

  const {
    project,
    identity,
    identity_kind: identityKind,
    visibility,
    media,
  } = details;

  const totalMediaPages = Math.max(
    1,
    Math.min(
      40001,
      Math.ceil((mediaDirectory?.total ?? 0) / 25)
    )
  );

  if (mediaDirectory && mediaPage > totalMediaPages) {

    redirect(
      `/portfolios/${projectId}?mediaPage=${totalMediaPages}`
    );

  }

  const organisationSupported =
    identityKind !== 'organisation' ||
    visibility.organisation_visibility_supported;

  const canReviewModeration =
    canReadModeration &&
    identityKind === 'individual';

  const identityDestination =
    identityKind === 'individual'
      ? `/creators/${project.identity_id}`
      : `/organisations/${project.identity_id}`;

  return (

    <>

      <Link
        href="/portfolios"
        className="text-link"
      >
        Back to portfolios
      </Link>

      <div className="page-heading account-heading">

        <div>

          <h1>{project.title}</h1>

          <p className="description">
            {identity?.display_name ?? identityKind}
          </p>

          <div className="portfolio-status-row">

            <ProfileStatus status={project.status} />

            <PortfolioVisibility
              visible={visibility.effectively_public}
            />

            {project.featured && (

              <span className="status-label status-informational">
                Featured
              </span>

            )}

          </div>

        </div>

        <RefreshButton />

      </div>

      {media && (

        <PortfolioMetrics
          metrics={[

            {
              label: 'Associated media',
              value: media.total,
            },

            {
              label: 'Publicly eligible media',
              value: media.publicly_eligible,
            },

            {
              label: 'Missing storage metadata',
              value: media.missing_storage_records,
              warning: media.missing_storage_records > 0,
            },

          ]}
        />

      )}

      <section className="admin-panel">

        <div className="panel-heading">

          <h2>Effective public visibility</h2>

          <PortfolioVisibility
            visible={visibility.effectively_public}
          />

        </div>

        <Condition
          label="Project publication"
          passed={visibility.project_published}
        />

        <Condition
          label="Parent identity public eligibility"
          passed={visibility.identity_publicly_eligible}
        />

        <Condition
          label="Organisation authorization supported"
          passed={organisationSupported}
        />

        {canReadModeration && (

          <>

            <Condition
              label="No direct project restriction"
              passed={
                visibility.directly_restricted === null
                  ? null
                  : !visibility.directly_restricted
              }
            />

            <Condition
              label="No parent identity restriction"
              passed={
                visibility.parent_restricted === null
                  ? null
                  : !visibility.parent_restricted
              }
            />

          </>

        )}

        {!organisationSupported && (

          <p className="description">

            Consumer-facing organisation visibility
            authorization is not yet implemented.

          </p>

        )}

        <p className="description">

          This assessment represents database eligibility
          for public access. It does not verify delivery
          through the browser, mobile app or storage service.

        </p>

      </section>

      <div className="panel-grid">

        <section className="admin-panel">

          <h2>Project information</h2>

          <Detail label="Title" value={project.title} />

          <Detail
            label="Client"
            value={project.client_name}
          />

          <Detail
            label="Project URL"
            value={project.project_url}
          />

          <Detail
            label="Start date"
            value={project.start_date}
          />

          <Detail
            label="End date"
            value={project.end_date}
          />

          <Detail
            label="Featured"
            value={project.featured ? 'Yes' : 'No'}
          />

          <Detail
            label="Sort order"
            value={project.sort_order}
          />

        </section>

        <section className="admin-panel">

          <h2>Database record</h2>

          <Detail label="Project ID" value={project.id} />

          <Detail
            label="Identity ID"
            value={project.identity_id}
          />

          <Detail label="Version" value={project.version} />

          <Detail
            label="Created"
            value={formatDate(project.created_at)}
          />

          <Detail
            label="Updated"
            value={formatDate(project.updated_at)}
          />

          <Detail
            label="Published"
            value={
              project.published_at
                ? formatDate(project.published_at)
                : 'Not published'
            }
          />

        </section>

      </div>

      <section className="admin-panel">

        <h2>Project description</h2>

        <div className="portfolio-description">

          {project.description?.trim() ||
            'No project description recorded.'}

        </div>

      </section>

      <section className="admin-panel">

        <h2>Associated professional identity</h2>

        <Detail label="Identity type" value={identityKind} />

        {identity ? (

          <>

            <Detail
              label="Display name"
              value={identity.display_name}
            />

            <Detail
              label="Handle"
              value={`@${identity.handle}`}
            />

            <Detail
              label="Publication"
              value={<ProfileStatus status={identity.status} />}
            />

            <Detail
              label="Audience"
              value={identity.audience}
            />

            <div className="action-buttons">

              <Link
                href={identityDestination}
                className="secondary-button"
              >
                Inspect associated identity
              </Link>

              <Link
                href={`/portfolios?identity=${identity.id}`}
                className="secondary-button"
              >
                All projects for this identity
              </Link>

            </div>

          </>

        ) : (

          <p className="description">

            Additional identity information requires the
            corresponding identity inspection permission.

          </p>

        )}

      </section>

      <section className="admin-panel">

        <h2>Administrative moderation</h2>

        {canReadModeration && (

          <>

            <Detail
              label="Direct restriction"
              value={
                visibility.directly_restricted === null
                  ? 'Unavailable'
                  : visibility.directly_restricted
                    ? 'Active'
                    : 'None'
              }
            />

            <Detail
              label="Parent restriction"
              value={
                visibility.parent_restricted === null
                  ? 'Unavailable'
                  : visibility.parent_restricted
                    ? 'Active'
                    : 'None'
              }
            />

          </>

        )}

        {canReviewModeration ? (

          <div className="action-buttons">

            <Link
              href={`/moderation/portfolio_project/${project.id}`}
              className="secondary-button"
            >

              {permissions.includes('portfolios.moderate')
                ? 'Manage project restriction'
                : 'Inspect moderation history'}

            </Link>

            {permissions.includes('profiles.read') && (

              <Link
                href={`/moderation/identity/${project.identity_id}`}
                className="secondary-button"
              >
                Review parent restriction
              </Link>

            )}

          </div>

        ) : (

          <p className="description">

            {identityKind === 'organisation'
              ? 'Organisation moderation is not yet supported.'
              : 'Moderation inspection requires additional permission.'}

          </p>

        )}

        {canReadAudit && (

          <div className="audit-resource-link">

            <Link
              href={`/audit?search=${encodeURIComponent(project.id)}&resource=portfolio_project`}
              className="text-link"
            >
              Search associated audit events
            </Link>

          </div>

        )}

      </section>

      {mediaDirectory && (

        <section className="admin-panel">

          <h2>Portfolio media</h2>

          <p className="description">
            Inspect associated media records and storage
            metadata. No media access URLs are generated.
          </p>

          {mediaDirectory.media.map(item => (

            <article
              key={item.id}
              className="portfolio-media-record"
            >

              <div className="panel-heading">

                <strong>Media item {item.sort_order + 1}</strong>

                <PortfolioVisibility
                  visible={item.effectively_public}
                />

              </div>

              <Detail label="Media ID" value={item.id} />

              <Detail label="Bucket" value={item.bucket} />

              <Detail
                label="Storage path"
                value={item.storage_path}
              />

              <Detail
                label="Storage metadata"
                value={
                  <span className={
                    `status-label status-${
                      item.storage_record_exists
                        ? 'passed'
                        : 'critical'
                    }`
                  }>

                    {item.storage_record_exists
                      ? 'Found'
                      : 'Missing'}

                  </span>
                }
              />

              <Detail
                label="Alternative text"
                value={item.alt_text}
              />

              <Detail
                label="Caption"
                value={item.caption}
              />

              <Detail
                label="Created"
                value={formatDate(item.created_at)}
              />

              {canReadModeration && (

                <Detail
                  label="Direct restriction"
                  value={
                    item.directly_restricted === null
                      ? 'Unavailable'
                      : item.directly_restricted
                        ? 'Active'
                        : 'None'
                  }
                />

              )}

              {canReviewModeration && (

                <Link
                  href={`/moderation/portfolio_media/${item.id}`}
                  className="text-link"
                >
                  Review media moderation
                </Link>

              )}

            </article>

          ))}

          {!mediaDirectory.media.length && (

            <div className="empty-state">
              No associated portfolio media recorded.
            </div>

          )}

          <div className="pagination">

            <span>

              Page {mediaPage} of {totalMediaPages}
              {' - '}
              {mediaDirectory.total} media records

            </span>

            <div className="pagination-actions">

              {mediaPage > 1 && (

                <Link
                  href={`/portfolios/${projectId}?mediaPage=${mediaPage - 1}`}
                  className="secondary-button"
                >
                  Previous
                </Link>

              )}

              {mediaPage < totalMediaPages && (

                <Link
                  href={`/portfolios/${projectId}?mediaPage=${mediaPage + 1}`}
                  className="secondary-button"
                >
                  Next
                </Link>

              )}

            </div>

          </div>

        </section>

      )}

    </>

  );
}