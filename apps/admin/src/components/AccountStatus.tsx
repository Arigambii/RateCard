import type {
  AccountStatus as Status,
} from '@/types/users';

export default function AccountStatus({
  status,
}: {
  status: Status;
}) {

  return (
    <span className={`account-status account-${status}`}>
      {status}
    </span>
  );
}