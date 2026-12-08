import 'server-only';

import { createSupabaseServerClient } from './supabase';
import { requirePermission } from './admin-auth';

import type {
  DatabaseHealth,
  MigrationHealth,
  SecurityHealth,
  ServiceHealth,
  SystemHealth,
  HealthStatus,
} from '@/types/system-health';

type ProbeOptions = {
  id: string;
  name: string;
  url?: string;
  headers?: Record<string, string>;
  warningMs: number;
  criticalMs: number;
  validate?: (
    response: Response
  ) => Promise<{
    valid: boolean;
    version?: string;
  }>;
};

const configuredEnvironment =
  process.env.RATECARD_MONITORING_ENVIRONMENT ?? 'local';

const environment = [
  'local',
  'staging',
  'production',
].includes(configuredEnvironment)
  ? configuredEnvironment
  : 'unknown';

const timeoutValue = Number(
  process.env.RATECARD_MONITORING_TIMEOUT_MS ?? '5000'
);

const timeoutMs = Number.isFinite(timeoutValue)
  ? Math.max(1000, Math.min(timeoutValue, 15000))
  : 5000;

function checkedAt(): string {
  return new Date().toISOString();
}

function endpointAllowed(
  value: string
): boolean {

  try {

    const url = new URL(value);

    if (
      url.username ||
      url.password ||
      url.hash
    ) {
      return false;
    }

    if (environment === 'local') {

      return (
        ['http:', 'https:'].includes(url.protocol) &&
        ['127.0.0.1', 'localhost', '[::1]'].includes(
          url.hostname
        )
      );
    }

    if (
      environment === 'staging' ||
      environment === 'production'
    ) {
      return url.protocol === 'https:';
    }

    return false;

  } catch {

    return false;

  }
}

function latencyAssessment(
  elapsed: number,
  warning: number,
  critical: number
): {
  status: HealthStatus;
  detail: string;
} {

  if (elapsed >= critical) {
    return {
      status: 'degraded',
      detail: 'Critical response latency.',
    };
  }

  if (elapsed >= warning) {
    return {
      status: 'degraded',
      detail: 'Elevated response latency.',
    };
  }

  return {
    status: 'healthy',
    detail: 'Expected response received.',
  };
}

async function probe(
  options: ProbeOptions
): Promise<ServiceHealth> {

  const base = {
    id: options.id,
    name: options.name,
    checked_at: checkedAt(),
  };

  if (!options.url) {
    return {
      ...base,
      status: 'not_configured',
      latency_ms: null,
      http_status: null,
      detail: 'Monitoring endpoint is not configured.',
    };
  }

  if (!endpointAllowed(options.url)) {
    return {
      ...base,
      status: 'unknown',
      latency_ms: null,
      http_status: null,
      detail: 'Endpoint rejected by environment policy.',
    };
  }

  const started = performance.now();

  let httpStatus: number | null = null;

  try {

    const response = await fetch(options.url, {

      method: 'GET',

      headers: options.headers,

      cache: 'no-store',

      redirect: 'manual',

      signal: AbortSignal.timeout(timeoutMs),

    });

    httpStatus = response.status;

    if (!response.ok) {

      await response.body?.cancel();

      const status: HealthStatus =
        response.status >= 500
          ? 'unavailable'
          : 'unknown';

      return {
        ...base,
        status,
        latency_ms: Math.round(performance.now() - started),
        http_status: httpStatus,
        detail:
          response.status >= 500
            ? 'Service returned a server error.'
            : 'Endpoint returned an unexpected HTTP response.',
      };
    }

    const validation = options.validate
      ? await options.validate(response)
      : { valid: true };

    if (!options.validate) {
      await response.body?.cancel();
    }

    const elapsed = Math.round(
      performance.now() - started
    );

    if (!validation.valid) {
      return {
        ...base,
        status: 'unknown',
        latency_ms: elapsed,
        http_status: httpStatus,
        detail: 'Response did not match the expected health format.',
      };
    }

    return {
      ...base,
      ...latencyAssessment(
        elapsed,
        options.warningMs,
        options.criticalMs
      ),
      latency_ms: elapsed,
      http_status: httpStatus,
      version: validation.version,
    };

  } catch (error) {

    const timedOut =
      error instanceof Error &&
      (
        error.name === 'TimeoutError' ||
        error.name === 'AbortError'
      );

    return {
      ...base,
      status: 'unavailable',
      latency_ms: Math.round(performance.now() - started),
      http_status: httpStatus,
      detail: timedOut
        ? 'Health request timed out.'
        : 'Service request could not be completed.',
    };
  }
}

async function readDiagnostic<T>(
  name: string
): Promise<{
  data: T | null;
  latency: number;
  failed: boolean;
  denied: boolean;
}> {

  const started = performance.now();

  try {

    const supabase =
      await createSupabaseServerClient();

    const { data, error } = await supabase
      .rpc(name)
      .abortSignal(AbortSignal.timeout(timeoutMs));

    return {
      data: error || !data ? null : data as T,
      latency: Math.round(performance.now() - started),
      failed: Boolean(error || !data),
      denied: error?.code === '42501',
    };

  } catch {

    return {
      data: null,
      latency: Math.round(performance.now() - started),
      failed: true,
      denied: false,
    };

  }
}

function supabaseEndpoint(
  suffix: string
): string | undefined {

  const configured =
    process.env.NEXT_PUBLIC_SUPABASE_URL;

  if (!configured) return undefined;

  return `${configured.replace(/\/+$/, '')}${suffix}`;
}

async function validateApi(
  response: Response
): Promise<{
  valid: boolean;
  version?: string;
}> {

  try {

    const data = await response.json();

    return {
      valid:
        data?.status === 'ok' &&
        data?.service === 'platform-api',
      version:
        typeof data?.version === 'string'
          ? data.version.slice(0, 50)
          : undefined,
    };

  } catch {

    return { valid: false };

  }
}

export async function getSystemHealth():
  Promise<SystemHealth> {

  await requirePermission('diagnostics.read');

  const publishableKey =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  // Only the configured Supabase gateway receives
  // the publishable project key.
  const supabaseHeaders: Record<string, string> =
    publishableKey
      ? { apikey: publishableKey }
      : {};

  const [
    database,
    migrations,
    security,
    auth,
    rest,
    storage,
    api,
    web,
  ] = await Promise.all([

    readDiagnostic<DatabaseHealth>(
      'admin_get_database_health'
    ),

    readDiagnostic<MigrationHealth>(
      'admin_get_migration_health'
    ),

    readDiagnostic<SecurityHealth>(
      'admin_get_security_health'
    ),

    probe({
      id: 'auth',
      name: 'Supabase Authentication',
      url: supabaseEndpoint('/auth/v1/health'),
      headers: supabaseHeaders,
      warningMs: 500,
      criticalMs: 2000,
    }),

    probe({
      id: 'rest',
      name: 'Supabase REST',
      url: supabaseEndpoint('/rest/v1/'),
      headers: supabaseHeaders,
      warningMs: 500,
      criticalMs: 2000,
    }),

    probe({
      id: 'storage',
      name: 'Supabase Storage',
      url: supabaseEndpoint('/storage/v1/status'),
      headers: supabaseHeaders,
      warningMs: 500,
      criticalMs: 2000,
    }),

    probe({
      id: 'api',
      name: 'RateCard API',
      url: process.env.RATECARD_MONITORING_API_URL,
      warningMs: 300,
      criticalMs: 1000,
      validate: validateApi,
    }),

    probe({
      id: 'web',
      name: 'RateCard Web',
      url: process.env.RATECARD_MONITORING_WEB_URL,
      warningMs: 500,
      criticalMs: 2000,
    }),

  ]);

  const databaseAssessment = latencyAssessment(
    database.latency,
    250,
    1000
  );

  const databaseService: ServiceHealth = {
    id: 'database',
    name: 'PostgreSQL diagnostic RPC',
    status: database.failed
      ? 'unknown'
      : databaseAssessment.status,
    latency_ms: database.latency,
    http_status: null,
    detail: database.failed
      ? database.denied
        ? 'Diagnostic authorization denied.'
        : 'Diagnostic RPC failed; database outage not established.'
      : databaseAssessment.detail,
    checked_at: checkedAt(),
    version: database.data?.server_version,
  };

  const adminService: ServiceHealth = {
    id: 'admin',
    name: 'RateCard Administration',
    status: 'healthy',
    latency_ms: null,
    http_status: null,
    detail: 'Current authenticated monitoring request is operational.',
    checked_at: checkedAt(),
  };

  return {
    environment,
    generated_at: checkedAt(),
    services: [
      databaseService,
      auth,
      rest,
      storage,
      api,
      web,
      adminService,
    ],
    database: database.data,
    migrations: migrations.data,
    security: security.data,
  };
}