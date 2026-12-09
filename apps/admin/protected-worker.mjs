import { jwtVerify, createRemoteJWKSet } from 'jose';
import handler from './.open-next/worker.js';

const keySets = new Map();

function forbidden() {
  return new Response('Forbidden', {
    status: 403,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

const protectedWorker = {
  async fetch(request, env, ctx) {
    const issuer = env.RATECARD_ACCESS_ISSUER;
    const audience = env.RATECARD_ACCESS_AUDIENCE;
    const hostname = env.RATECARD_ACCESS_HOSTNAME;

    const allowedEmails = (
      env.RATECARD_ACCESS_ALLOWED_EMAILS ?? ''
    )
      .split(',')
      .map(email => email.trim().toLowerCase())
      .filter(Boolean);

    if (
      !issuer ||
      !audience ||
      !hostname ||
      allowedEmails.length === 0
    ) {
      return forbidden();
    }

    if (new URL(request.url).hostname !== hostname) {
      return forbidden();
    }

    const token = request.headers.get(
      'Cf-Access-Jwt-Assertion'
    );

    if (!token) {
      return forbidden();
    }

    try {
      const issuerUrl = new URL(issuer);

      if (
        issuerUrl.protocol !== 'https:' ||
        !issuerUrl.hostname.endsWith(
          '.cloudflareaccess.com'
        ) ||
        issuerUrl.origin !== issuer
      ) {
        return forbidden();
      }

      let jwks = keySets.get(issuer);

      if (!jwks) {
        jwks = createRemoteJWKSet(
          new URL('/cdn-cgi/access/certs', issuer),
          {
            timeoutDuration: 5000,
            cooldownDuration: 30000,
            cacheMaxAge: 600000,
          }
        );

        keySets.set(issuer, jwks);
      }

      const { payload } = await jwtVerify(
        token,
        jwks,
        {
          issuer,
          audience,
          algorithms: ['RS256'],
          requiredClaims: [
            'iss',
            'aud',
            'exp',
            'iat',
            'sub',
          ],
          clockTolerance: 5,
        }
      );

      if (
        typeof payload.email !== 'string' ||
        !allowedEmails.includes(
          payload.email.toLowerCase()
        )
      ) {
        return forbidden();
      }
    } catch {
      return forbidden();
    }

    return handler.fetch(request, env, ctx);
  },
};

export default protectedWorker;
