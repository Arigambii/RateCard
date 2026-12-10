import Link from 'next/link';

import {
  isUuid,
  reportUrl,
  type ReportType,
} from '../lib/contentReporting';

import styles from './ReportLink.module.css';

const labels: Record<ReportType, string> = {
  identity: 'Report profile',
  studio_post: 'Report post',
  studio_comment: 'Report comment',
  direct_message: 'Report message',
  opportunity: 'Report opportunity',
  portfolio_project: 'Report project',
};

export default function ReportLink({
  type,
  id,
  compact = false,
}: {
  type: ReportType;
  id: string;
  compact?: boolean;
}) {

  if (!id || !isUuid(id)) return null;

  const label = labels[type];

  return (
    <Link
      href={reportUrl(type, id)}
      prefetch={false}
      title={label}
      aria-label={label}
      className={[
        styles.reportLink,
        compact ? styles.compact : '',
      ].join(' ')}
    >

      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M5 21V3" />
        <path d="M5 4c5-4 9 4 15 0v11c-6 4-10-4-15 0" />
      </svg>

      {!compact && <span>{label}</span>}

    </Link>
  );
}
