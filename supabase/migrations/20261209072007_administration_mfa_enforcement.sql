-- Administrative multi-factor authentication enforcement.
-- Consumer authentication remains unchanged.

-- =====================================================
-- 1. CENTRAL ADMINISTRATIVE PERMISSION CHECK
-- =====================================================

CREATE OR REPLACE FUNCTION admin.has_permission(
    p_permission text
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

    SELECT
        COALESCE(auth.jwt() ->> 'aal', '') = 'aal2'

        AND EXISTS (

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
-- 2. PRE-MFA ADMINISTRATIVE ELIGIBILITY
-- =====================================================

CREATE FUNCTION public.admin_get_mfa_eligibility()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

    SELECT EXISTS (

        SELECT 1

        FROM admin.user_roles ur

        WHERE ur.user_id = (
            SELECT public.current_application_user_id()
        )

        AND (
            ur.expires_at IS NULL
            OR ur.expires_at > now()
        )
    );

$function$;

REVOKE ALL ON FUNCTION
    public.admin_get_mfa_eligibility()
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION
    public.admin_get_mfa_eligibility()
TO authenticated;

-- =====================================================
-- 3. ADMINISTRATIVE SESSION ENFORCEMENT
-- =====================================================

CREATE OR REPLACE FUNCTION public.admin_get_session()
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

    IF COALESCE(auth.jwt() ->> 'aal', '') <> 'aal2' THEN

        RAISE EXCEPTION
            'Administrative MFA required.'
            USING ERRCODE = '42501';

    END IF;

    v_user_id := public.current_application_user_id();

    IF v_user_id IS NULL THEN

        RAISE EXCEPTION
            'Administrative access denied.'
            USING ERRCODE = '42501';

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
            'Administrative access denied.'
            USING ERRCODE = '42501';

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
-- 4. EXPLICIT FUNCTION PRIVILEGES
-- =====================================================

REVOKE ALL ON FUNCTION
    admin.has_permission(text)
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION
    public.admin_get_session()
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION
    public.admin_get_session()
TO authenticated;
