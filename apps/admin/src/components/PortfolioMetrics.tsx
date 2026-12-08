export default function PortfolioMetrics({
  metrics,
}: {
  metrics: {
    label: string;
    value: number;
    warning?: boolean;
  }[];
}) {

  return (

    <div className="portfolio-metric-grid">

      {metrics.map(metric => (

        <article
          key={metric.label}
          className="portfolio-metric"
        >

          <span>{metric.label}</span>

          <strong className={
            metric.warning
              ? 'portfolio-metric-warning'
              : ''
          }>

            {metric.value.toLocaleString('en-ZA')}

          </strong>

        </article>

      ))}

    </div>

  );
}