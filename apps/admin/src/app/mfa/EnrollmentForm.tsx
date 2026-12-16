'use client';

import { useActionState } from 'react';
import {
  beginMfaEnrollment,
  completeMfaEnrollment,
} from './actions';

export default function EnrollmentForm({
  actorId,
}: {
  actorId: string;
}) {
  const [setup, begin, starting] = useActionState(
    beginMfaEnrollment,
    { factorId: '', secret: '', message: '' }
  );

  const [verification, complete, verifying] = useActionState(
    completeMfaEnrollment,
    { message: '' }
  );

  return (
    <section>
      <h2>Set up your authenticator</h2>

      {!setup.factorId ? (
        <form action={begin} className="login-form">
          <input type="hidden" name="actorId" value={actorId} />

          <p className="description">
            Register an authenticator before accessing
            the administration portal.
          </p>

          {setup.message && (
            <div className="error-message" role="alert">
              {setup.message}
            </div>
          )}

          <button
            type="submit"
            className="primary-button"
            disabled={starting}
          >
            {starting ? 'Preparing...' : 'Set up authenticator'}
          </button>
        </form>
      ) : (
        <form action={complete} className="login-form">
          <input type="hidden" name="actorId" value={actorId} />
          <input type="hidden" name="factorId"
            value={setup.factorId} />

          <p className="description">
            Open your authenticator app and add a
            time-based account using this setup key.
            Keep this key confidential.
          </p>

          <label>Authenticator setup key</label>

          <code style={{
            display: 'block',
            padding: 12,
            overflowWrap: 'anywhere',
            userSelect: 'all',
          }}>
            {setup.secret}
          </code>

          <label htmlFor="enrollmentCode">
            Authentication code
          </label>

          <input
            id="enrollmentCode"
            name="code"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            maxLength={6}
            required
          />

          {verification.message && (
            <div className="error-message" role="alert">
              {verification.message}
            </div>
          )}

          <button
            type="submit"
            className="primary-button"
            disabled={verifying}
          >
            {verifying ? 'Verifying...' : 'Verify and continue'}
          </button>
        </form>
      )}
    </section>
  );
}
