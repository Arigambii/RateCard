import Link from 'next/link';

import { formatBytes } from '@/lib/media-format';

import type {
  BucketStatistics,
} from '@/types/media-storage';

export default function StorageBucketCard({
  bucket,
}: {
  bucket: BucketStatistics;
}) {

  const healthy =
    bucket.bucket_exists &&
    bucket.is_public === false;

  const metrics = [

    ['Registered media', bucket.media_records],

    ['Storage objects', bucket.object_count],

    ['Matched records', bucket.matched_media_records],

    ['Missing metadata', bucket.missing_storage_records],

    ['Unreferenced objects', bucket.unreferenced_objects],

    ['Aged unreferenced', bucket.aged_unreferenced_objects],

    ['Unknown file sizes', bucket.unknown_size_objects],

  ] as const;

  return (

    <article className="admin-panel storage-bucket-card">

      <div className="panel-heading">

        <h2>{bucket.bucket}</h2>

        <span className={
          `status-label status-${
            healthy ? 'passed' : 'critical'
          }`
        }>

          {!bucket.bucket_exists
            ? 'Bucket missing'
            : bucket.is_public
              ? 'Public bucket'
              : bucket.is_public === false
                ? 'Private bucket'
                : 'Privacy unknown'}

        </span>

      </div>

      <p className="storage-bucket-size">

        {formatBytes(bucket.known_size_bytes)}

      </p>

      <p className="description">

        Total recorded size of objects with known sizes.

      </p>

      {metrics.map(([label, value]) => (

        <div
          key={label}
          className="account-detail-row"
        >

          <span>{label}</span>

          <strong>{value.toLocaleString('en-ZA')}</strong>

        </div>

      ))}

      <div className="account-detail-row">

        <span>File size limit</span>

        <strong>
          {bucket.file_size_limit === null
            ? 'Not configured'
            : formatBytes(bucket.file_size_limit)}
        </strong>

      </div>

      <div className="account-detail-row">

        <span>Allowed MIME types</span>

        <strong className="storage-wrap">

          {bucket.allowed_mime_types?.join(', ') ??
            'Not configured'}

        </strong>

      </div>

      <div className="account-detail-row">

        <span>Aged unreferenced size</span>

        <strong>

          {formatBytes(
            bucket.aged_unreferenced_known_bytes
          )}

        </strong>

      </div>

      <div className="action-buttons">

        <Link

          href={`/media?resource=${
            bucket.bucket === 'identity-media'
              ? 'identity_media'
              : 'portfolio_media'
          }`}

          className="secondary-button"

        >

          Inspect assets

        </Link>

        <Link

          href={`/media/unreferenced?bucket=${bucket.bucket}`}

          className="secondary-button"

        >

          Inspect unreferenced

        </Link>

      </div>

    </article>

  );
}