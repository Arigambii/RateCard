BEGIN;

-- =====================================================
-- RATECARD ADMINISTRATION FOUNDATION
-- =====================================================

CREATE SCHEMA admin;

REVOKE ALL ON SCHEMA admin
FROM PUBLIC, anon, authenticated, service_role;

-- =====================================================
-- ADMINISTRATIVE ROLES
-- =====================================================

CREATE TABLE admin.roles (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    code text NOT NULL UNIQUE,
    name text NOT NULL,
    description text,
    is_system boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT admin_role_code_format
        CHECK (code ~ '^[a-z][a-z0-9_]{2,63}$')
);

-- =====================================================
-- GRANULAR PERMISSIONS
-- =====================================================

CREATE TABLE admin.permissions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    code text NOT NULL UNIQUE,
    description text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT admin_permission_code_format
        CHECK (code ~ '^[a-z_]+\.[a-z_]+$')
);

-- =====================================================
-- ROLE PERMISSION MAPPING
-- =====================================================

CREATE TABLE admin.role_permissions (
    role_id uuid NOT NULL
        REFERENCES admin.roles(id) ON DELETE CASCADE,

    permission_id uuid NOT NULL
        REFERENCES admin.permissions(id) ON DELETE CASCADE,

    created_at timestamptz NOT NULL DEFAULT now(),

    PRIMARY KEY (role_id, permission_id)
);

-- =====================================================
-- ADMINISTRATOR ASSIGNMENTS
-- =====================================================

CREATE TABLE admin.user_roles (
    user_id uuid NOT NULL
        REFERENCES public.users(id) ON DELETE CASCADE,

    role_id uuid NOT NULL
        REFERENCES admin.roles(id) ON DELETE RESTRICT,

    assigned_by uuid,
    assigned_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz,

    PRIMARY KEY (user_id, role_id),

    CONSTRAINT admin_assignment_expiry
        CHECK (
            expires_at IS NULL
            OR expires_at > assigned_at
        )
);

CREATE INDEX admin_user_roles_role_idx
ON admin.user_roles(role_id);

-- =====================================================
-- ADMINISTRATIVE AUDIT LOG
-- =====================================================

CREATE TABLE admin.audit_logs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    actor_user_id uuid,
    actor_auth_subject uuid,

    action text NOT NULL,
    resource_type text NOT NULL,
    resource_id text,

    reason text,

    previous_values jsonb,
    new_values jsonb,

    metadata jsonb NOT NULL DEFAULT '{}'::jsonb,

    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX admin_audit_created_idx
ON admin.audit_logs(created_at DESC);

CREATE INDEX admin_audit_actor_idx
ON admin.audit_logs(actor_user_id);

CREATE INDEX admin_audit_resource_idx
ON admin.audit_logs(resource_type, resource_id);

CREATE INDEX admin_audit_action_idx
ON admin.audit_logs(action);

-- =====================================================
-- ENABLE ROW LEVEL SECURITY
-- =====================================================

ALTER TABLE admin.roles ENABLE ROW LEVEL SECURITY;

ALTER TABLE admin.permissions ENABLE ROW LEVEL SECURITY;

ALTER TABLE admin.role_permissions ENABLE ROW LEVEL SECURITY;

ALTER TABLE admin.user_roles ENABLE ROW LEVEL SECURITY;

ALTER TABLE admin.audit_logs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON ALL TABLES IN SCHEMA admin
FROM PUBLIC, anon, authenticated, service_role;

-- No direct client-facing table policies.
-- Administrative access is mediated through approved RPCs.

-- =====================================================
-- SEED ADMINISTRATIVE ROLES
-- =====================================================

INSERT INTO admin.roles (
    code,
    name,
    description
)
VALUES
(
    'super_admin',
    'Super Administrator',
    'Full platform administrative authority'
),
(
    'platform_admin',
    'Platform Administrator',
    'Platform operations and account management'
),
(
    'moderator',
    'Moderator',
    'Content inspection and moderation'
),
(
    'support_admin',
    'Support Administrator',
    'User assistance and troubleshooting'
),
(
    'auditor',
    'Auditor',
    'Read-only administrative oversight'
);

-- =====================================================
-- SEED PERMISSIONS
-- =====================================================

INSERT INTO admin.permissions (
    code,
    description
)
VALUES
    ('dashboard.read', 'View platform dashboard'),
    ('users.read', 'Inspect user accounts'),
    ('users.suspend', 'Suspend user accounts'),
    ('users.reactivate', 'Reactivate suspended accounts'),
    ('profiles.read', 'Inspect creator profiles'),
    ('portfolios.read', 'Inspect portfolio projects'),
    ('media.read', 'Inspect media records'),
    ('media.moderate', 'Moderate media content'),
    ('organisations.read', 'Inspect organisations'),
    ('diagnostics.read', 'Inspect database integrity'),
    ('audit.read', 'Read administrative audit logs'),
    ('roles.read', 'Inspect administrative roles'),
    ('roles.manage', 'Manage administrative assignments'),
    ('settings.manage', 'Manage platform configuration');

-- =====================================================
-- SUPER ADMINISTRATOR PERMISSIONS
-- =====================================================

INSERT INTO admin.role_permissions (
    role_id,
    permission_id
)
SELECT
    r.id,
    p.id
FROM admin.roles r
CROSS JOIN admin.permissions p
WHERE r.code = 'super_admin';

-- =====================================================
-- PLATFORM ADMINISTRATOR PERMISSIONS
-- =====================================================

INSERT INTO admin.role_permissions (
    role_id,
    permission_id
)
SELECT
    r.id,
    p.id
FROM admin.roles r
CROSS JOIN admin.permissions p
WHERE r.code = 'platform_admin'
AND p.code IN (
    'dashboard.read',
    'users.read',
    'users.suspend',
    'users.reactivate',
    'profiles.read',
    'portfolios.read',
    'media.read',
    'media.moderate',
    'organisations.read',
    'diagnostics.read',
    'audit.read',
    'roles.read'
);

-- =====================================================
-- MODERATOR PERMISSIONS
-- =====================================================

INSERT INTO admin.role_permissions (
    role_id,
    permission_id
)
SELECT
    r.id,
    p.id
FROM admin.roles r
CROSS JOIN admin.permissions p
WHERE r.code = 'moderator'
AND p.code IN (
    'dashboard.read',
    'users.read',
    'profiles.read',
    'portfolios.read',
    'media.read',
    'media.moderate'
);

-- =====================================================
-- SUPPORT ADMINISTRATOR PERMISSIONS
-- =====================================================

INSERT INTO admin.role_permissions (
    role_id,
    permission_id
)
SELECT
    r.id,
    p.id
FROM admin.roles r
CROSS JOIN admin.permissions p
WHERE r.code = 'support_admin'
AND p.code IN (
    'dashboard.read',
    'users.read',
    'profiles.read',
    'portfolios.read',
    'media.read',
    'organisations.read',
    'diagnostics.read'
);

-- =====================================================
-- AUDITOR PERMISSIONS
-- =====================================================

INSERT INTO admin.role_permissions (
    role_id,
    permission_id
)
SELECT
    r.id,
    p.id
FROM admin.roles r
CROSS JOIN admin.permissions p
WHERE r.code = 'auditor'
AND p.code IN (
    'dashboard.read',
    'diagnostics.read',
    'audit.read',
    'roles.read'
);

-- =====================================================
-- CENTRAL PERMISSION CHECK
-- =====================================================

CREATE FUNCTION admin.has_permission(
    p_permission text
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

    SELECT EXISTS (
        SELECT 1
        FROM admin.user_roles ur

        JOIN admin.role_permissions rp
            ON rp.role_id = ur.role_id

        JOIN admin.permissions p
            ON p.id = rp.permission_id

        WHERE ur.user_id = (
            SELECT public.current_application_user_id()
        )

        AND p.code = p_permission

        AND (
            ur.expires_at IS NULL
            OR ur.expires_at > now()
        )
    );

$function$;

-- =====================================================
-- REQUIRE ADMINISTRATIVE PERMISSION
-- =====================================================

CREATE FUNCTION admin.require_permission(
    p_permission text
)
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

BEGIN

    IF NOT admin.has_permission(p_permission) THEN

        RAISE EXCEPTION
            USING
                ERRCODE = '42501',
                MESSAGE = 'Administrative permission denied.';

    END IF;

END;

$function$;

-- =====================================================
-- ADMINISTRATIVE SESSION RPC
-- =====================================================

CREATE FUNCTION public.admin_get_session()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE

    v_user_id uuid;
    v_roles jsonb;
    v_permissions jsonb;

BEGIN

    v_user_id := public.current_application_user_id();

    IF v_user_id IS NULL THEN

        RAISE EXCEPTION
            USING
                ERRCODE = '42501',
                MESSAGE = 'Administrative access denied.';

    END IF;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'code', r.code,
                'name', r.name,
                'expires_at', ur.expires_at
            )
            ORDER BY r.code
        ),
        '[]'::jsonb
    )
    INTO v_roles

    FROM admin.user_roles ur

    JOIN admin.roles r
        ON r.id = ur.role_id

    WHERE ur.user_id = v_user_id

    AND (
        ur.expires_at IS NULL
        OR ur.expires_at > now()
    );

    IF jsonb_array_length(v_roles) = 0 THEN

        RAISE EXCEPTION
            USING
                ERRCODE = '42501',
                MESSAGE = 'Administrative access denied.';

    END IF;

    SELECT COALESCE(
        jsonb_agg(
            DISTINCT p.code
            ORDER BY p.code
        ),
        '[]'::jsonb
    )
    INTO v_permissions

    FROM admin.user_roles ur

    JOIN admin.role_permissions rp
        ON rp.role_id = ur.role_id

    JOIN admin.permissions p
        ON p.id = rp.permission_id

    WHERE ur.user_id = v_user_id

    AND (
        ur.expires_at IS NULL
        OR ur.expires_at > now()
    );

    RETURN jsonb_build_object(
        'user_id', v_user_id,
        'roles', v_roles,
        'permissions', v_permissions
    );

END;

$function$;

-- =====================================================
-- FUNCTION ACCESS SECURITY
-- =====================================================

REVOKE ALL ON FUNCTION admin.has_permission(text)
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION admin.require_permission(text)
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_get_session()
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.admin_get_session()
TO authenticated;

COMMIT;