import Link from 'next/link';
import { notFound } from 'next/navigation';

import type { ReactNode } from 'react';

import { requirePermission } from '@/lib/admin-auth';
import { getMediaDetails } from '@/lib/media-storage';
import { formatDate, isUuid } from '@/lib/format';

import {
  formatBytes,
  isMediaResource,
  mediaLabel,
} from '@/lib/media-format';

import RefreshButton from '@/components/RefreshButton';
import MediaIntegrity from '@/components/MediaIntegrity';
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

      <strong className="storage-wrap">

        {value === null ||
         value === undefined ||
         value === ''
          ? 'Not recorded'
          : value}

      </strong>

    </div>

  );
}

function restrictionLabel(
  value: boolean | null
): string {

  return value === null
    ? 'Unavailable'
    : value
      ? 'Restricted'
      : 'No restriction';

}

export default async function MediaDetailsPage({
  params,
}: {
  params: Promise<{
    resourceType: string;
    mediaId: string;
  }>;
}) {

  const administrator =
    await requirePermission('media.read');

  const { resourceType, mediaId } = await params;

  if (
    !isMediaResource(resourceType) ||
    !isUuid(mediaId)
  ) {
    notFound();
  }

  const item = await getMediaDetails(
    resourceType,
    mediaId
  );

  const permissions =
    administrator.session.permissions;

  const canReadModeration =
    permissions.includes('moderation.read');

  const canModerate =
    canReadModeration &&
    permissions.includes('media.moderate') &&
    item.identity_kind === 'individual';

  const canReadAudit =
    permissions.includes('audit.read');

  const canReadIdentity =
    item.identity_kind === 'individual'
      ? permissions.includes('profiles.read')
      : permissions.includes('organisations.read');

  const canReadPortfolio =
    permissions.includes('portfolios.read');

  const identityUrl =
    item.identity_kind === 'individual'
      ? `/creators/${item.identity_id}`
      : `/organisations/${item.identity_id}`;

  return (

    <>

      <Link href="/media" className="text-link">
        Back to Media Storage
      </Link>

      <div className="page-heading account-heading">

        <div>

          <h1>{mediaLabel(item.media_type)}</h1>

          <p className="description">

            {item.identity_name ??
              item.identity_kind}

          </p>

          <div className="portfolio-status-row">

            <MediaIntegrity
              exists={item.storage_record_exists}
            />

            <PortfolioVisibility
              visible={item.effectively_public}
            />

          </div>

        </div>

        <RefreshButton />

      </div>

      <div className="panel-grid">

        <section className="admin-panel">

          <h2>Storage object</h2>

          <div className="storage-total-size">

            {formatBytes(item.size_bytes)}

          </div>

          <Detail label="Bucket" value={item.bucket} />

          <Detail
            label="Storage path"
            value={item.storage_path}
          />

          <Detail
            label="Storage object ID"
            value={item.storage_object_id}
          />

          <Detail
            label="MIME type"
            value={item.mime_type}
          />

          <Detail
            label="Recorded file size"
            value={formatBytes(item.size_bytes)}
          />

          <Detail
            label="Storage created"
            value={
              item.storage_created_at
                ? formatDate(item.storage_created_at)
                : null
            }
          />

          <Detail
            label="Storage metadata"
            value={
              <MediaIntegrity
                exists={item.storage_record_exists}
              />
            }
          />

        </section>

        <section className="admin-panel">

          <h2>Application media record</h2>

          <Detail
            label="Media ID"
            value={item.media_id}
          />

          <Detail
            label="Resource type"
            value={mediaLabel(item.resource_type)}
          />

          <Detail
            label="Media type"
            value={mediaLabel(item.media_type)}
          />

          <Detail
            label="Sort order"
            value={item.sort_order}
          />

          <Detail
            label="Created"
            value={formatDate(item.created_at)}
          />

          <Detail
            label="Updated"
            value={formatDate(item.updated_at)}
          />

        </section>

      </div>

      <section className="admin-panel">

        <h2>Content metadata</h2>

        <h3>Alternative text</h3>

        <div className="portfolio-description">

          {item.alt_text?.trim() ||
            'No alternative text recorded.'}

        </div>

        <h3>Caption</h3>

        <div className="portfolio-description">

          {item.caption?.trim() ||
            'No caption recorded.'}

        </div>

      </section>

      <section className="admin-panel">

        <h2>Resource relationships</h2>

        <Detail
          label="Identity ID"
          value={item.identity_id}
        />

        <Detail
          label="Identity type"
          value={item.identity_kind}
        />

        {canReadIdentity && (

          <>

            <Detail
              label="Identity name"
              value={item.identity_name}
            />

            <Detail
              label="Handle"
              value={item.identity_handle}
            />

            <div className="action-buttons">

              <Link
                href={identityUrl}
                className="secondary-button"
              >

                Inspect identity

              </Link>

              <Link
                href={`/media?identity=${item.identity_id}`}
                className="secondary-button"
              >

                All media for identity

              </Link>

            </div>

          </>

        )}

        {item.project_id && (

          <>

            <Detail
              label="Project ID"
              value={item.project_id}
            />

            {canReadPortfolio && (

              <>

                <Detail
                  label="Project title"
                  value={item.project_title}
                />

                <div className="action-buttons">

                  <Link
                    href={`/portfolios/${item.project_id}`}
                    className="secondary-button"
                  >

                    Inspect portfolio project

                  </Link>

                  <Link
                    href={`/media?project=${item.project_id}`}
                    className="secondary-button"
                  >

                    All media for project

                  </Link>

                </div>

              </>

            )}

          </>

        )}

      </section>

      <section className="admin-panel">

        <h2>Visibility and moderation</h2>

        <Detail

          label="Public eligibility"

          value={
            <PortfolioVisibility
              visible={item.effectively_public}
            />
          }

        />

        {canReadModeration && (

          <>

            <Detail

              label="Direct media restriction"

              value={restrictionLabel(
                item.directly_restricted
              )}

            />

            <Detail

              label="Inherited identity restriction"

              value={restrictionLabel(
                item.identity_restricted
              )}

            />

            {item.project_id && (

              <Detail

                label="Inherited project restriction"

                value={restrictionLabel(
                  item.project_restricted
                )}

              />

            )}

            {item.identity_kind === 'individual' && (

              <Link

                href={`/moderation/${item.resource_type}/${item.media_id}`}

                className="secondary-button"

              >

                {canModerate
                  ? 'Manage media restriction'
                  : 'Inspect moderation history'}

              </Link>

            )}

          </>

        )}

        {item.identity_kind === 'organisation' && (

          <p className="description">

            Organisation-specific moderation and
            consumer visibility are not yet supported.

          </p>

        )}

        {canReadAudit && (

          <div className="audit-resource-link">

            <Link

              href={`/audit?search=${encodeURIComponent(item.media_id)}`}

              className="text-link"

            >

              Search associated audit events

            </Link>

          </div>

        )}

      </section>

      <section className="admin-panel">

        <h2>Storage integrity assessment</h2>

        <MediaIntegrity
          exists={item.storage_record_exists}
        />

        <p className="description">

          {item.storage_record_exists

            ? 'A corresponding storage metadata record exists. Physical file availability has not been verified.'

            : 'The application media record has no corresponding storage metadata. Investigation is required.'}

        </p>

        <p className="description">

          No signed URLs, media previews or deletion
          controls are generated by this interface.

        </p>

      </section>

    </>

  );
}