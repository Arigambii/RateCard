type MetricCardProps = {
  label: string;
  value: number | string;
  description?: string;
  tone?: 'normal' | 'success' | 'warning' | 'danger';
};

export default function MetricCard({
  label,
  value,
  description,
  tone = 'normal',
}: MetricCardProps) {
  return (
    <section className="metric-card">
      <p>{label}</p>

      <strong className={`metric-value tone-${tone}`}>
        {typeof value === 'number'
          ? value.toLocaleString('en-ZA')
          : value}
      </strong>

      {description && (
        <span className="metric-description">
          {description}
        </span>
      )}
    </section>
  );
}