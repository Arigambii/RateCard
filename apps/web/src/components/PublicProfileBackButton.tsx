'use client';

import { useRouter } from 'next/navigation';

export default function PublicProfileBackButton() {
  const router = useRouter();

  function handleBack() {
    const params = new URLSearchParams(
      window.location.search
    );

    const from = params.get('from');

    const allowedRoutes: Record<string, string> = {
      dashboard: '/dashboard',
      discover: '/discover',
      network: '/network',
      profile: '/profile',
      portfolio: '/portfolio',
    };

    if (
      from &&
      Object.prototype.hasOwnProperty.call(
        allowedRoutes,
        from
      )
    ) {
      router.push(allowedRoutes[from]);
      return;
    }

    router.push('/');
  }

  return (
    <button
      type="button"
      onClick={handleBack}
      aria-label="Return to RateCard"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '8px',
        padding: '10px 16px',
        background: '#ffffff',
        color: '#183e2e',
        border: '1px solid #d3d8d0',
        borderRadius: '8px',
        fontSize: '14px',
        fontWeight: 600,
        cursor: 'pointer',
        fontFamily: 'inherit',
      }}
    >
      <span aria-hidden="true">
        {'\u2190'}
      </span>

      Back
    </button>
  );
}
