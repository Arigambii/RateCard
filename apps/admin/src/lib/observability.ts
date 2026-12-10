import 'server-only';

import { createSupabaseServerClient } from './supabase';

import type {
  PlatformOverview,
  PlatformDiagnostics,
  PlatformHealth,
} from '@/types/observability';

type ObservabilityFunction =
  | 'admin_get_overview'
  | 'admin_get_diagnostics'
  | 'admin_get_health';

async function executeRpc<T>(
  functionName: ObservabilityFunction
): Promise<T> {

  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase.rpc(
    functionName
  );

  if (error || !data) {
    console.error('[ADMIN RPC]', {
      function: functionName,
      code: error?.code,
      message: error?.message,
    });

    throw new Error(
      'Unable to retrieve administrative data.'
    );
  }

  return data as T;
}

export function getPlatformOverview() {
  return executeRpc<PlatformOverview>(
    'admin_get_overview'
  );
}

export function getPlatformDiagnostics() {
  return executeRpc<PlatformDiagnostics>(
    'admin_get_diagnostics'
  );
}

export function getPlatformHealth() {
  return executeRpc<PlatformHealth>(
    'admin_get_health'
  );
}