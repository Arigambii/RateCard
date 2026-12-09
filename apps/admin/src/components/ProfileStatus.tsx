import type {
  ProfileStatus as Status,
} from '@/types/creators';

export default function ProfileStatus({
  status,
}: {
  status: Status;
}) {

  const tone =
    status === 'published'
      ? 'passed'
      : status === 'draft'
        ? 'warning'
        : 'informational';

  return (
    <span className={`status-label status-${tone}`}>
      {status}
    </span>
  );
}