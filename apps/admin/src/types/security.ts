export type AdministrativePermission = {
  code: string;
  description: string;
};

export type SystemRole = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  is_system: boolean;
  permissions: AdministrativePermission[];
  active_assignments: number;
};

export type RoleCatalogue = {
  roles: SystemRole[];
  permission_count: number;
  generated_at: string;
};

export type RoleAssignment = {
  user_id: string;
  role_id: string;
  role_code: string;
  role_name: string;
  email: string | null;
  account_status: string;
  assignment_status: 'active' | 'expired' | 'restricted';
  assigned_at: string;
  assigned_by: string | null;
  assigned_by_email: string | null;
  expires_at: string | null;
};

export type AssignmentDirectory = {
  total: number;
  limit: number;
  offset: number;
  assignments: RoleAssignment[];
  generated_at: string;
};

export type RoleOperation =
  | 'assign'
  | 'renew'
  | 'revoke';