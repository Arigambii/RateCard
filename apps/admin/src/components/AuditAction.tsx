const actionLabels: Record<string, string> = {
  'admin.role.bootstrap': 'Administrator bootstrap',
  'admin.role.assign': 'Administrator role assigned',
  'admin.role.renew': 'Administrator expiration changed',
  'admin.role.revoke': 'Administrator role revoked',
  'user.suspend': 'Account suspended',
  'user.reactivate': 'Account reactivated',
};

export default function AuditAction({
  action,
}: {
  action: string;
}) {

  const tone =
    action === 'user.suspend' ||
    action === 'admin.role.revoke'
      ? 'critical'
      : action === 'user.reactivate'
        ? 'passed'
        : 'informational';

  return (
    <span className={`status-label status-${tone}`}>
      {actionLabels[action] ?? action}
    </span>
  );
}