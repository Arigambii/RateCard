export default function MediaIntegrity({
  exists,
}: {
  exists: boolean;
}) {

  return (

    <span className={
      `status-label status-${
        exists ? 'passed' : 'critical'
      }`
    }>

      {exists
        ? 'Metadata found'
        : 'Missing metadata'}

    </span>

  );
}