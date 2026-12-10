export default function ForbiddenPage() {
  return (
    <section className="admin-panel">
      <h1>Access denied</h1>

      <p className="description">
        Your administrative role does not grant the
        required permission for this operation.
      </p>
    </section>
  );
}