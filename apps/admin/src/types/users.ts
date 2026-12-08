export type AccountStatus =
  | 'active'
  | 'suspended'
  | 'deactivated';

export type DirectoryUser = {
  id: string;
  auth_subject: string;
  email: string | null;
  status: AccountStatus;
  created_at: string;
  updated_at: string;
  last_sign_in_at: string | null;
  email_confirmed_at: string | null;
  handle: string | null;
  display_name: string | null;
  identity_id: string | null;
  has_admin_assignment: boolean;
};

export type UserDirectory = {
  total: number;
  limit: number;
  offset: number;
  users: DirectoryUser[];
};

export type AdministrativeRoleAssignment = {
  code: string;
  name: string;
  assigned_at: string;
  expires_at: string | null;
  expired: boolean;
};

export type UserDetails = {
  account: {
    id: string;
    auth_subject: string;
    status: AccountStatus;
    created_at: string;
    updated_at: string;
  };

  authentication: {
    email: string | null;
    email_confirmed_at: string | null;
    last_sign_in_at: string | null;
    created_at: string;
    updated_at: string;
  };

  profile: {
    identity_id: string;
    handle: string;
    display_name: string;
    status: string;
    audience: string;
    headline: string | null;
    city: string | null;
    country_code: string | null;
    availability: string;
    created_at: string;
    updated_at: string;
  } | null;

  portfolio: {
    total: number;
    published: number;
    draft: number;
    archived: number;
  };

  media: {
    identity_media: number;
    portfolio_media: number;
  };

  has_admin_assignment: boolean;

  administrative_roles:
    AdministrativeRoleAssignment[] | null;
};

export type UserAuditEvent = {
  id: string;
  actor_user_id: string | null;
  actor_email: string | null;
  action: string;
  resource_type: string;
  resource_id: string;
  reason: string | null;
  previous_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
  created_at: string;
};

export type UserAuditHistory = {
  total: number;
  limit: number;
  offset: number;
  events: UserAuditEvent[];
};