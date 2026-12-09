export default function OwnershipStatus({
  eligibleOwners,
}: {
  eligibleOwners: number;
}) {

  const healthy = eligibleOwners > 0;

  return (

    <span className={
      `status-label status-${
        healthy ? 'passed' : 'critical'
      }`
    }>

      {healthy
        ? 'Healthy ownership'
        : 'Missing eligible owner'}

    </span>

  );
}