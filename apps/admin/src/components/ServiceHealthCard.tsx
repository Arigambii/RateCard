import type {
  ServiceHealth,
  HealthStatus,
} from '@/types/system-health';

const labels: Record<HealthStatus, string> = {
  healthy: 'Healthy',
  degraded: 'Degraded',
  unavailable: 'Unavailable',
  not_configured: 'Not configured',
  unknown: 'Unknown',
};

const tones: Record<HealthStatus, string> = {
  healthy: 'passed',
  degraded: 'warning',
  unavailable: 'critical',
  not_configured: 'informational',
  unknown: 'informational',
};

export default function ServiceHealthCard({
  service,
}: {
  service: ServiceHealth;
}) {

  return (

    <article className="admin-panel service-health-card">

      <div className="panel-heading">

        <h3>{service.name}</h3>

        <span className={`status-label status-${tones[service.status]}`}>

          {labels[service.status]}

        </span>

      </div>

      <div className="service-health-latency">

        {service.latency_ms === null
          ? 'Not measured'
          : `${service.latency_ms} ms`}

      </div>

      <p className="description">
        {service.detail}
      </p>

      {service.http_status !== null && (

        <p className="table-secondary">
          HTTP {service.http_status}
        </p>

      )}

      {service.version && (

        <p className="table-secondary">
          Version: {service.version}
        </p>

      )}

    </article>

  );
}