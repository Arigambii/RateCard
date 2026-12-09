BEGIN;

-- =====================================================
-- ADMINISTRATIVE ROLE CATALOGUE
-- =====================================================

CREATE FUNCTION public.admin_list_roles()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

BEGIN

    PERFORM admin.require_permission('roles.read');

    RETURN jsonb_build_object(

        'roles', (

            SELECT coalesce(
                jsonb_agg(
                    jsonb_build_object(

                        'id', r.id,
                        'code', r.code,
                        'name', r.name,
                        'description', r.description,
                        'is_system', r.is_system,

                        'permissions', (

                            SELECT coalesce(
                                jsonb_agg(
                                    jsonb_build_object(
                                        'code', p.code,
                                        'description', p.description
                                    )
                                    ORDER BY p.code
                                ),
                                '[]'::jsonb
                            )

                            FROM admin.role_permissions rp

                            JOIN admin.permissions p
                                ON p.id = rp.permission_id

                            WHERE rp.role_id = r.id
                        ),

                        'active_assignments', (

                            SELECT COUNT(*)

                            FROM admin.user_roles ur

                            JOIN public.users u
                                ON u.id = ur.user_id

                            WHERE ur.role_id = r.id
                              AND u.status = 'active'
                              AND (
                                  ur.expires_at IS NULL
                                  OR ur.expires_at > now()
                              )
                        )

                    )
                    ORDER BY r.name
                ),
                '[]'::jsonb
            )

            FROM admin.roles r

        ),

        'permission_count', (
            SELECT COUNT(*) FROM admin.permissions
        ),

        'generated_at', now()
    );

END;

$function$;

-- =====================================================
-- ADMINISTRATIVE ASSIGNMENT DIRECTORY
-- =====================================================

CREATE FUNCTION public.admin_list_assignments(
    p_search text DEFAULT NULL,
    p_role text DEFAULT NULL,
    p_status text DEFAULT NULL,
    p_limit integer DEFAULT 50,
    p_offset integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE

    v_search text;
    v_total bigint;
    v_assignments jsonb;
    v_limit integer;
    v_offset integer;

BEGIN

    PERFORM admin.require_permission('roles.read');

    v_search := lower(btrim(coalesce(p_search, '')));

    IF char_length(v_search) > 200 THEN

        RAISE EXCEPTION 'Search query is too long.'
            USING ERRCODE = '22023';

    END IF;

    IF p_status IS NOT NULL
       AND p_status NOT IN (
           'active',
           'expired',
           'restricted'
       ) THEN

        RAISE EXCEPTION 'Invalid assignment status.'
            USING ERRCODE = '22023';

    END IF;

    v_limit := greatest(
        1,
        least(coalesce(p_limit, 50), 100)
    );

    v_offset := greatest(
        0,
        least(coalesce(p_offset, 0), 1000000)
    );

    WITH assignments AS (

        SELECT

            ur.user_id,
            ur.role_id,
            r.code AS role_code,
            r.name AS role_name,

            a.email,
            u.status::text AS account_status,

            ur.assigned_at,
            ur.assigned_by,
            assigned_actor.email AS assigned_by_email,
            ur.expires_at,

            CASE

                WHEN ur.expires_at IS NOT NULL
                 AND ur.expires_at <= now()
                    THEN 'expired'

                WHEN u.status <> 'active'
                    THEN 'restricted'

                ELSE 'active'

            END AS assignment_status

        FROM admin.user_roles ur

        JOIN admin.roles r
            ON r.id = ur.role_id

        JOIN public.users u
            ON u.id = ur.user_id

        JOIN auth.users a
            ON a.id = u.auth_subject

        LEFT JOIN public.users actor
            ON actor.id = ur.assigned_by

        LEFT JOIN auth.users assigned_actor
            ON assigned_actor.id = actor.auth_subject

        WHERE (
            p_role IS NULL
            OR r.code = p_role
        )

        AND (

            v_search = ''

            OR strpos(
                lower(coalesce(a.email, '')),
                v_search
            ) > 0

            OR strpos(
                lower(r.name),
                v_search
            ) > 0

            OR strpos(
                lower(r.code),
                v_search
            ) > 0

            OR ur.user_id::text = v_search

        )

    ),

    filtered AS (

        SELECT *
        FROM assignments
        WHERE p_status IS NULL
           OR assignment_status = p_status

    ),

    paginated AS (

        SELECT *
        FROM filtered

        ORDER BY assigned_at DESC, user_id, role_id

        LIMIT v_limit
        OFFSET v_offset

    )

    SELECT

        (SELECT COUNT(*) FROM filtered),

        (
            SELECT coalesce(
                jsonb_agg(
                    to_jsonb(paginated)
                    ORDER BY assigned_at DESC,
                             user_id,
                             role_id
                ),
                '[]'::jsonb
            )

            FROM paginated
        )

    INTO v_total, v_assignments;

    RETURN jsonb_build_object(
        'total', v_total,
        'limit', v_limit,
        'offset', v_offset,
        'assignments', v_assignments,
        'generated_at', now()
    );

END;

$function$;

-- =====================================================
-- CENTRAL ROLE MANAGEMENT ENGINE
-- =====================================================

CREATE FUNCTION admin.manage_role_assignment(
    p_operation text,
    p_user_id uuid,
    p_role_code text,
    p_expires_at timestamptz,
    p_expected_assigned_at timestamptz,
    p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE

    v_actor_id uuid;
    v_actor_subject uuid;
    v_role_id uuid;
    v_account_status public.user_status;

    v_existing admin.user_roles%ROWTYPE;
    v_assignment_exists boolean;

    v_reason text;
    v_action text;

    v_previous jsonb;
    v_current jsonb;

    v_audit_id uuid;
    v_assigned_at timestamptz;

BEGIN

    PERFORM admin.require_permission('roles.manage');

    IF NOT EXISTS (

        SELECT 1

        FROM admin.user_roles ur

        JOIN admin.roles r
            ON r.id = ur.role_id

        WHERE ur.user_id =
            public.current_application_user_id()

          AND r.code = 'super_admin'

          AND (
              ur.expires_at IS NULL
              OR ur.expires_at > now()
          )

    ) THEN

        RAISE EXCEPTION
            'Super Administrator access required.'
            USING ERRCODE = '42501';

    END IF;

    IF p_operation IS NULL
       OR p_operation NOT IN (
           'assign',
           'renew',
           'revoke'
       ) THEN

        RAISE EXCEPTION 'Invalid role operation.'
            USING ERRCODE = '22023';

    END IF;

    v_reason := btrim(coalesce(p_reason, ''));

    IF char_length(v_reason) < 10
       OR char_length(v_reason) > 1000 THEN

        RAISE EXCEPTION
            'A reason between 10 and 1000 characters is required.'
            USING ERRCODE = '22023';

    END IF;

    IF p_user_id IS NULL THEN

        RAISE EXCEPTION 'User ID is required.'
            USING ERRCODE = '22023';

    END IF;

    -- Serialize all administrative role mutations.

    PERFORM pg_catalog.pg_advisory_xact_lock(
        827341,
        1
    );

    -- Recheck authorization after obtaining the lock.

    PERFORM admin.require_permission('roles.manage');

    v_actor_id := public.current_application_user_id();
    v_actor_subject := auth.uid();

    IF NOT EXISTS (

        SELECT 1

        FROM admin.user_roles ur

        JOIN admin.roles r
            ON r.id = ur.role_id

        WHERE ur.user_id = v_actor_id
          AND r.code = 'super_admin'
          AND (
              ur.expires_at IS NULL
              OR ur.expires_at > clock_timestamp()
          )

    ) THEN

        RAISE EXCEPTION
            'Super Administrator access required.'
            USING ERRCODE = '42501';

    END IF;

    -- Prevent self-elevation and self-revocation.

    IF p_user_id = v_actor_id THEN

        RAISE EXCEPTION
            'Administrators cannot modify their own role assignments.'
            USING ERRCODE = '42501';

    END IF;

    -- Coordinate with existing account management RPCs.

    SELECT u.status

    INTO v_account_status

    FROM public.users u

    WHERE u.id = p_user_id

    FOR UPDATE;

    IF NOT FOUND THEN

        RAISE EXCEPTION 'User account not found.'
            USING ERRCODE = 'P0002';

    END IF;

    -- Revalidate actor eligibility following target lock.

    PERFORM admin.require_permission('roles.manage');

    IF NOT EXISTS (

        SELECT 1

        FROM admin.user_roles ur

        JOIN admin.roles r
            ON r.id = ur.role_id

        WHERE ur.user_id =
            public.current_application_user_id()

          AND r.code = 'super_admin'

          AND (
              ur.expires_at IS NULL
              OR ur.expires_at > clock_timestamp()
          )

    ) THEN

        RAISE EXCEPTION
            'Super Administrator access required.'
            USING ERRCODE = '42501';

    END IF;

    SELECT id

    INTO v_role_id

    FROM admin.roles

    WHERE code = p_role_code
      AND is_system = true;

    IF NOT FOUND THEN

        RAISE EXCEPTION 'Invalid administrative role.'
            USING ERRCODE = '22023';

    END IF;

    SELECT *

    INTO v_existing

    FROM admin.user_roles

    WHERE user_id = p_user_id
      AND role_id = v_role_id

    FOR UPDATE;

    v_assignment_exists := FOUND;

    -- Assignments and renewals require active accounts.

    IF p_operation IN ('assign', 'renew')
       AND v_account_status <> 'active' THEN

        RAISE EXCEPTION
            'Only active accounts can receive administrative privileges.'
            USING ERRCODE = '22023';

    END IF;

    -- Validate expiration.

    IF p_operation IN ('assign', 'renew') THEN

        IF p_expires_at IS NOT NULL THEN

            IF NOT pg_catalog.isfinite(p_expires_at)
               OR p_expires_at <= clock_timestamp() THEN

                RAISE EXCEPTION
                    'Assignment expiration must be a finite future timestamp.'
                    USING ERRCODE = '22023';

            END IF;

        END IF;

        IF p_role_code = 'super_admin'
           AND p_expires_at IS NOT NULL THEN

            RAISE EXCEPTION
                'Super Administrator assignments must be permanent.'
                USING ERRCODE = '22023';

        END IF;

    END IF;

    -- Validate existing assignment and stale requests.

    IF p_operation = 'assign'
       AND v_assignment_exists THEN

        RAISE EXCEPTION
            'Role already assigned. Use the renewal operation.'
            USING ERRCODE = '23505';

    END IF;

    IF p_operation IN ('renew', 'revoke') THEN

        IF NOT v_assignment_exists THEN

            RAISE EXCEPTION 'Role assignment not found.'
                USING ERRCODE = 'P0002';

        END IF;

        IF p_expected_assigned_at IS DISTINCT FROM
           v_existing.assigned_at THEN

            RAISE EXCEPTION
                'Role assignment has changed. Refresh and retry.'
                USING ERRCODE = '40001';

        END IF;

        v_previous := jsonb_build_object(
            'role', p_role_code,
            'role_id', v_role_id,
            'assigned_at', v_existing.assigned_at,
            'assigned_by', v_existing.assigned_by,
            'expires_at', v_existing.expires_at
        );

    END IF;

    -- Protect the last permanent active Super Administrator.

    IF p_operation = 'revoke'
       AND p_role_code = 'super_admin'
       AND NOT EXISTS (

           SELECT 1

           FROM admin.user_roles ur

           JOIN public.users u
               ON u.id = ur.user_id

           WHERE ur.role_id = v_role_id
             AND ur.user_id <> p_user_id
             AND u.status = 'active'
             AND ur.expires_at IS NULL

       ) THEN

        RAISE EXCEPTION
            'Cannot revoke the last permanent active Super Administrator.'
            USING ERRCODE = '42501';

    END IF;

    -- =================================================
    -- ASSIGN ROLE
    -- =================================================

    IF p_operation = 'assign' THEN

        INSERT INTO admin.user_roles (
            user_id,
            role_id,
            assigned_by,
            assigned_at,
            expires_at
        )
        VALUES (
            p_user_id,
            v_role_id,
            v_actor_id,
            clock_timestamp(),
            p_expires_at
        )

        RETURNING assigned_at INTO v_assigned_at;

        v_action := 'admin.role.assign';

    -- =================================================
    -- RENEW ROLE
    -- =================================================

    ELSIF p_operation = 'renew' THEN

        IF v_existing.expires_at IS NOT DISTINCT FROM
           p_expires_at THEN

            RAISE EXCEPTION
                'The assignment expiration has not changed.'
                USING ERRCODE = '22023';

        END IF;

        UPDATE admin.user_roles

        SET
            assigned_by = v_actor_id,

            assigned_at = greatest(
                clock_timestamp(),
                v_existing.assigned_at
                    + interval '1 microsecond'
            ),

            expires_at = p_expires_at

        WHERE user_id = p_user_id
          AND role_id = v_role_id

        RETURNING assigned_at INTO v_assigned_at;

        v_action := 'admin.role.renew';

    -- =================================================
    -- REVOKE ROLE
    -- =================================================

    ELSE

        DELETE FROM admin.user_roles

        WHERE user_id = p_user_id
          AND role_id = v_role_id;

        v_action := 'admin.role.revoke';

    END IF;

    IF p_operation <> 'revoke' THEN

        v_current := jsonb_build_object(
            'role', p_role_code,
            'role_id', v_role_id,
            'assigned_at', v_assigned_at,
            'assigned_by', v_actor_id,
            'expires_at', p_expires_at
        );

    END IF;

    -- =================================================
    -- TRANSACTIONAL AUDIT LOGGING
    -- =================================================

    INSERT INTO admin.audit_logs (
        actor_user_id,
        actor_auth_subject,
        action,
        resource_type,
        resource_id,
        reason,
        previous_values,
        new_values,
        metadata
    )
    VALUES (
        v_actor_id,
        v_actor_subject,
        v_action,
        'user',
        p_user_id::text,
        v_reason,
        v_previous,
        v_current,
        jsonb_build_object(
            'source', 'administration_portal',
            'role_code', p_role_code
        )
    )

    RETURNING id INTO v_audit_id;

    RETURN jsonb_build_object(
        'operation', p_operation,
        'user_id', p_user_id,
        'role_code', p_role_code,
        'assignment', v_current,
        'audit_id', v_audit_id
    );

END;

$function$;

-- =====================================================
-- PUBLIC ASSIGNMENT RPC
-- =====================================================

CREATE FUNCTION public.admin_assign_role(
    p_user_id uuid,
    p_role_code text,
    p_reason text,
    p_expires_at timestamptz DEFAULT NULL
)
RETURNS jsonb
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$

    SELECT admin.manage_role_assignment(
        'assign',
        p_user_id,
        p_role_code,
        p_expires_at,
        NULL,
        p_reason
    );

$function$;

-- =====================================================
-- PUBLIC RENEWAL RPC
-- =====================================================

CREATE FUNCTION public.admin_renew_role(
    p_user_id uuid,
    p_role_code text,
    p_expected_assigned_at timestamptz,
    p_reason text,
    p_expires_at timestamptz DEFAULT NULL
)
RETURNS jsonb
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$

    SELECT admin.manage_role_assignment(
        'renew',
        p_user_id,
        p_role_code,
        p_expires_at,
        p_expected_assigned_at,
        p_reason
    );

$function$;

-- =====================================================
-- PUBLIC REVOCATION RPC
-- =====================================================

CREATE FUNCTION public.admin_revoke_role(
    p_user_id uuid,
    p_role_code text,
    p_expected_assigned_at timestamptz,
    p_reason text
)
RETURNS jsonb
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$

    SELECT admin.manage_role_assignment(
        'revoke',
        p_user_id,
        p_role_code,
        NULL,
        p_expected_assigned_at,
        p_reason
    );

$function$;

-- =====================================================
-- RPC ACCESS CONTROL
-- =====================================================

REVOKE ALL ON FUNCTION admin.manage_role_assignment(
    text, uuid, text, timestamptz, timestamptz, text
)
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_list_roles()
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_list_assignments(
    text, text, text, integer, integer
)
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_assign_role(
    uuid, text, text, timestamptz
)
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_renew_role(
    uuid, text, timestamptz, text, timestamptz
)
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_revoke_role(
    uuid, text, timestamptz, text
)
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.admin_list_roles()
TO authenticated;

GRANT EXECUTE ON FUNCTION public.admin_list_assignments(
    text, text, text, integer, integer
)
TO authenticated;

GRANT EXECUTE ON FUNCTION public.admin_assign_role(
    uuid, text, text, timestamptz
)
TO authenticated;

GRANT EXECUTE ON FUNCTION public.admin_renew_role(
    uuid, text, timestamptz, text, timestamptz
)
TO authenticated;

GRANT EXECUTE ON FUNCTION public.admin_revoke_role(
    uuid, text, timestamptz, text
)
TO authenticated;

COMMIT;