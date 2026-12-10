'use client';

import { useEffect } from 'react';

export default function AdministrationError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('[ADMIN PAGE]', error.message);
  }, [error]);

  return (
    <section className="admin-panel">
      <h1>Unable to load administrative data</h1>

      <p className="description">
        The administrative request could not be completed.
        Check the database connection and server logs,
        then retry.
      </p>

      <button
        type="button"
        className="secondary-button"
        onClick={reset}
      >
        Retry
      </button>
    </section>
  );
}