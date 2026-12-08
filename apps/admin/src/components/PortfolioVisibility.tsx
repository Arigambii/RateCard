export default function PortfolioVisibility({
  visible,
}: {
  visible: boolean;
}) {

  return (

    <span className={
      `status-label status-${
        visible ? 'passed' : 'warning'
      }`
    }>

      {visible
        ? 'Publicly eligible'
        : 'Hidden from public'}

    </span>

  );
}