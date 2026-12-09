export type AuditEvent = {
  id: string;
  actor_user_id: string | null;
  actor_auth_subject: string | null;
  actor_email: string | null;

  action: string;
  resource_type: string;
  resource_id: string | null;
  reason: string | null;

  previous_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
  metadata: Record<string, unknown>;

  created_at: string;
};

export type AuditDirectory = {
  generated_at: string;
  total: number;
  limit: number;
  offset: number;
  events: AuditEvent[];
};

export type AuditFilters = {
  actions: string[];
  resource_types: string[];
  total_events: number;
  events_last_24_hours: number;
  events_last_7_days: number;
};

export type AuditQuery = {
  search?: string;
  action?: string;
  resourceType?: string;
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
};