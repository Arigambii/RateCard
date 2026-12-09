import 'server-only';

import { notFound } from 'next/navigation';
import { createSupabaseServerClient } from './supabase';

import type {
  AuditDirectory,
  AuditEvent,
  AuditFilters,
  AuditQuery,
} from '@/types/audit';

export async function listAuditEvents(
  options: AuditQuery
): Promise<AuditDirectory> {

  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase.rpc(
    'admin_list_audit_logs',
    {
      p_search: options.search || null,
      p_action: options.action || null,
      p_resource_type: options.resourceType || null,
      p_from: options.from || null,
      p_to: options.to || null,
      p_limit: options.limit ?? 50,
      p_offset: options.offset ?? 0,
    }
  );

  if (error || !data) {

    console.error('[ADMIN AUDIT DIRECTORY]', {
      code: error?.code,
      message: error?.message,
    });

    throw new Error(
      'Unable to retrieve administrative audit history.'
    );
  }

  return data as AuditDirectory;
}

export async function getAuditFilters():
  Promise<AuditFilters> {

  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase.rpc(
    'admin_get_audit_filters'
  );

  if (error || !data) {

    console.error('[ADMIN AUDIT FILTERS]', {
      code: error?.code,
      message: error?.message,
    });

    throw new Error('Unable to retrieve audit filters.');
  }

  return data as AuditFilters;
}

export async function getAuditEvent(
  eventId: string
): Promise<AuditEvent> {

  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase.rpc(
    'admin_get_audit_event',
    {
      p_event_id: eventId,
    }
  );

  if (error?.code === 'P0002') {
    notFound();
  }

  if (error || !data) {

    console.error('[ADMIN AUDIT EVENT]', {
      code: error?.code,
      message: error?.message,
    });

    throw new Error('Unable to retrieve audit event.');
  }

  return data as AuditEvent;
}