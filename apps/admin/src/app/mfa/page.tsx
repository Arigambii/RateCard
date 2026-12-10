import { redirect } from 'next/navigation';
import { createSupabaseServerClient } from '@/lib/supabase';
import { signOut } from '../login/actions';
import { verifyMfa } from './actions';

export const dynamic = 'force-dynamic';

const errors: Record<string, string> = {
  invalid: 'Enter a valid six-digit authentication code.',
  verification: 'Verification failed. Please retry with a new code.',
  unavailable: 'Authentication factors could not be retrieved.',
};

export default async function MfaPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const supabase = await createSupabaseServerClient();

  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    redirect('/login');
  }

  const { data: eligible, error: eligibilityError } =
    await supabase.rpc('admin_get_mfa_eligibility');

  if (eligibilityError || eligible !== true) {
    redirect('/login?error=unauthorized');
  }

  const { data: assurance, error: assuranceError } =
    await supabase.auth.mfa.getAuthenticatorAssuranceLevel();

  if (
    !assuranceError &&
    assurance?.currentLevel === 'aal2'
  ) {
    const { data: session, error: sessionError } =
      await supabase.rpc('admin_get_session');

    if (!sessionError && session) {
      redirect('/dashboard');
    }
  }

  const { data: factors, error: factorsError } =
    await supabase.auth.mfa.listFactors();

  const verifiedFactors = factors?.totp.filter(
    (factor) => factor.status === 'verified'
  ) ?? [];

  const params = await searchParams;
  const message = params.error
    ? errors[params.error]
    : undefined;

  return (
    <main className="foundation-shell">
      <section className="foundation-card">
        <p className="brand">RateCard.</p>
        <p className="eyebrow">Administration security</p>

        <h1>Verify your identity</h1>

        <p className="description">
          Multi-factor authentication is required
          for administrative access.
        </p>

        {message && (
          <div className="error-message" role="alert">
            {message}
          </div>
        )}

        {factorsError ? (
          <div className="error-message" role="alert">
            Unable to retrieve authentication factors.
            Please sign in again.
          </div>
        ) : verifiedFactors.length > 0 ? (
          <form action={verifyMfa} className="login-form">
            <label htmlFor="factorId">
              Authenticator
            </label>

            <select
              id="factorId"
              name="factorId"
              required
            >
              {verifiedFactors.map((factor, index) => (
                <option key={factor.id} value={factor.id}>
                  {factor.friendly_name ??
                    `Authenticator ${index + 1}`}
                </option>
              ))}
            </select>

            <label htmlFor="code">
              Authentication code
            </label>

            <input
              id="code"
              name="code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              placeholder="000000"
              required
            />

            <button
              type="submit"
              className="primary-button"
            >
              Verify and continue
            </button>
          </form>
        ) : (
          <div className="error-message" role="alert">
            No verified authenticator is enrolled.
            Administrative access requires secure
            MFA enrollment.
          </div>
        )}

        <form action={signOut} className="login-form">
          <button
            type="submit"
            className="secondary-button"
          >
            Sign out
          </button>
        </form>

        <p className="footer">
          Restricted administration environment
        </p>
      </section>
    </main>
  );
}
