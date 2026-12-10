export type RegistrationPoint = {
  date: string;
  count: number;
};

export type PlatformOverview = {
  generated_at: string;

  accounts: {
    total: number;
    active: number;
    suspended: number;
    deactivated: number;
    registered_today: number;
    registered_last_7_days: number;
    registered_last_30_days: number;
  };

  identities: {
    total: number;
    individual_profiles: number;
    organisations: number;
    published: number;
    draft: number;
    archived: number;
  };

  portfolio: {
    total: number;
    published: number;
    draft: number;
    archived: number;
  };

  media: {
    portfolio_media: number;
    identity_media: number;
    storage_objects: number;
  };

  registrations: RegistrationPoint[];
};

export type DiagnosticSeverity =
  | 'critical'
  | 'warning'
  | 'info';

export type DiagnosticStatus =
  | 'passed'
  | 'critical'
  | 'warning'
  | 'informational';

export type DiagnosticCheck = {
  code: string;
  name: string;
  severity: DiagnosticSeverity;
  count: number;
  status: DiagnosticStatus;
  description: string;
};

export type PlatformDiagnostics = {
  generated_at: string;
  checks: DiagnosticCheck[];
};

export type PlatformHealth = {
  generated_at: string;

  database: {
    status: string;
    name: string;
    server_version: string;
  };

  authentication_metadata: {
    status: string;
    accounts: number;
  };

  storage_metadata: {
    status: string;
    configured_buckets: number;
  };

  row_level_security: {
    public_tables: number;
    public_tables_protected: number;
    admin_tables: number;
    admin_tables_protected: number;
  };
};