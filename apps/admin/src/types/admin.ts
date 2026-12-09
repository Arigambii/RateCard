export type AdminRole = {
  code: string;
  name: string;
  expires_at: string | null;
};

export type AdminSession = {
  user_id: string;
  roles: AdminRole[];
  permissions: string[];
};

export type AuthenticatedAdministrator = {
  email: string;
  session: AdminSession;
};