export default function OrganisationMetrics({
  metrics,
}: {
  metrics: {
    label: string;
    value: number;
    warning?: boolean;
  }[];
}) {

  return (

    <div className="organisation-metric-grid">

      {metrics.map(metric => (

        <article
          key={metric.label}
          className="organisation-metric"
        >

          <span>{metric.label}</span>

          <strong className={
            metric.warning
              ? 'organisation-metric-warning'
              : ''
          }>

            {metric.value.toLocaleString('en-ZA')}

          </strong>

        </article>

      ))}

    </div>

  );
}