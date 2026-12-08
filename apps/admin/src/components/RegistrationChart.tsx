import type {
  RegistrationPoint,
} from '@/types/observability';

export default function RegistrationChart({
  points,
}: {
  points: RegistrationPoint[];
}) {
  const maximum = Math.max(
    1,
    ...points.map(point => point.count)
  );

  const total = points.reduce(
    (sum, point) => sum + point.count,
    0
  );

  return (
    <section className="admin-panel">

      <div className="panel-heading">
        <div>
          <h2>Account registrations</h2>
          <p className="description">
            Last 30 calendar days, UTC
          </p>
        </div>

        <strong className="chart-total">
          {total}
        </strong>
      </div>

      <div
        className="registration-chart"
        role="img"
        aria-label={
          `${total} registrations over 30 calendar days`
        }
      >
        {points.map(point => (
          <div
            className="chart-column"
            key={point.date}
            title={`${point.date}: ${point.count} registrations`}
          >
            <div
              className="chart-bar"
              style={{
                height: point.count === 0
                  ? '2px'
                  : `${(point.count / maximum) * 100}%`,
                opacity: point.count === 0 ? 0.2 : 1,
              }}
            />
          </div>
        ))}
      </div>

      <div className="chart-labels">
        <span>{points[0]?.date}</span>
        <span>{points.at(-1)?.date}</span>
      </div>

      <details className="chart-data">
        <summary>View daily registration counts</summary>

        <table className="data-table">
          <thead>
            <tr>
              <th>Date (UTC)</th>
              <th>Registrations</th>
            </tr>
          </thead>

          <tbody>
            {points.map(point => (
              <tr key={point.date}>
                <td>{point.date}</td>
                <td>{point.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>

    </section>
  );
}