export type HealthStatus =
  | 'healthy'
  | 'degraded'
  | 'unavailable'
  | 'not_configured'
  | 'unknown';

export type ServiceHealth = {
  id: string;
  name: string;
  status: HealthStatus;
  latency_ms: number | null;
  http_status: number | null;
  detail: string;
  checked_at: string;
  version?: string;
};

export type DatabaseConnections = {
  database_client_connections: number;
  instance_client_connections: number;
  active: number;
  idle: number;
  idle_in_transaction: number;
  waiting: number;
  max_connections: number;
  connection_utilization_percent: number | null;
};

export type DatabaseTable = {
  schema_name: string;
  table_name: string;
  relation_bytes: number;
  index_bytes: number;
  total_bytes: number;
  estimated_live_rows: number;
  estimated_dead_rows: number;
  last_autovacuum: string | null;
  last_autoanalyze: string | null;
};

export type DatabaseHealth = {
  generated_at: string;
  status: string;
  database_name: string;
  server_version: string;
  server_started_at: string;
  uptime_seconds: number;
  database_size_bytes: number;
  connections: DatabaseConnections;
  statistics: {
    committed_transactions: number;
    rolled_back_transactions: number;
    blocks_read: number;
    blocks_hit: number;
    cache_hit_percent: number | null;
    temporary_files: number;
    temporary_bytes: number;
    deadlocks: number;
    statistics_reset_at: string | null;
  } | null;
  tables: DatabaseTable[];
};

export type MigrationHealth = {
  generated_at: string;
  status: string;
  applied_count: number | null;
  latest_version: string | null;
  versions: string[];
  returned_version_limit?: number;
};

export type SecurityHealth = {
  generated_at: string;
  rls: {
    total_tables: number;
    rls_enabled: number;
    rls_disabled: number;
    unprotected_tables: {
      schema: string;
      table: string;
    }[];
  };
  storage_buckets: {
    bucket: string;
    exists: boolean;
    private: boolean | null;
    file_size_limit: number | null;
    allowed_mime_types: string[] | null;
  }[];
  administration: {
    system_roles: number;
    defined_permissions: number;
    eligible_permanent_super_admins: number;
    expired_assignments: number;
    restricted_accounts_with_assignments: number;
  };
  administrative_client_table_privileges: {
    object_name: string;
    role_name: string;
    privilege: string;
  }[];
  administrative_schema_access: {
    anonymous: boolean;
    authenticated: boolean;
  };
};

export type SystemHealth = {
  environment: string;
  generated_at: string;
  services: ServiceHealth[];
  database: DatabaseHealth | null;
  migrations: MigrationHealth | null;
  security: SecurityHealth | null;
};