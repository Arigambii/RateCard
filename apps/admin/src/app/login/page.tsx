import { redirect } from 'next/navigation';
import { getAdministrator } from '@/lib/admin-auth';
import { signIn } from './actions';

const errors: Record<string, string> = {
  required: 'Enter your email address and password.',
  authentication: 'Unable to sign in. Check your credentials.',
  unauthorized: 'This account does not have administrative access.',
  signout: 'Unable to complete sign-out. Please retry.',
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const administrator = await getAdministrator();

  if (administrator) {
    redirect('/dashboard');
  }

  const params = await searchParams;
  const message = params.error
    ? errors[params.error]
    : undefined;

  return (
    <main className="foundation-shell">
      <section className="foundation-card">
        <p className="brand">RateCard.</p>
        <p className="eyebrow">Administration</p>

        <h1>Administrator sign in</h1>

        <p className="description">
          Access is restricted to authorised platform
          administrators.
        </p>

        {message && (
          <div className="error-message" role="alert">
            {message}
          </div>
        )}

        <form action={signIn} className="login-form">
          <label htmlFor="email">Email address</label>

          <input
            id="email"
            name="email"
            type="email"
            autoComplete="username"
            placeholder="administrator@example.com"
            required
          />

          <label htmlFor="password">Password</label>

          <input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
          />

          <button type="submit" className="primary-button">
            Sign in
          </button>
        </form>

        <p className="footer">
          Restricted administration environment
        </p>
      </section>
    </main>
  );
}