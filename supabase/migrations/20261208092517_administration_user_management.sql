BEGIN;

-- =====================================================
-- ADMINISTRATIVE USER DIRECTORY
-- =====================================================

CREATE FUNCTION public.admin_list_users(
    p_search text DEFAULT NULL,
    p_status text DEFAULT NULL,
    p_limit integer DEFAULT 25,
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
    v_limit integer;
    v_offset integer;
    v_total bigint;
    v_users jsonb;

BEGIN

    PERFORM admin.require_permission('users.read');

    v_search := lower(btrim(coalesce(p_search, '')));

    IF char_length(v_search) > 200 THEN
        RAISE EXCEPTION 'Search query is too long.'
            USING ERRCODE = '22023';
    END IF;

    IF p_status IS NOT NULL
       AND p_status NOT IN (
           'active',
           'suspended',
           'deactivated'
       ) THEN

        RAISE EXCEPTION 'Invalid account status.'
            USING ERRCODE = '22023';

    END IF;

    v_limit := greatest(
        1,
        least(coalesce(p_limit, 25), 100)
    );

    v_offset := greatest(
        0,
        least(coalesce(p_offset, 0), 1000000)
    );

    WITH filtered AS (

        SELECT
            u.id,
            u.auth_subject,
            a.email,
            u.status::text AS status,
            u.created_at,
            u.updated_at,
            a.last_sign_in_at,
            a.email_confirmed_at,
            i.handle::text AS handle,
            i.display_name,
            i.id AS identity_id,

            EXISTS (
                SELECT 1
                FROM admin.user_roles ur
                WHERE ur.user_id = u.id
                  AND (
                      ur.expires_at IS NULL
                      OR ur.expires_at > now()
                  )
            ) AS has_admin_assignment

        FROM public.users u

        JOIN auth.users a
            ON a.id = u.auth_subject

        LEFT JOIN public.individual_profiles p
            ON p.user_id = u.id

        LEFT JOIN public.identities i
            ON i.id = p.identity_id

        WHERE (
            p_status IS NULL
            OR u.status::text = p_status
        )

        AND (
            v_search = ''

            OR strpos(
                lower(coalesce(a.email, '')),
                v_search
            ) > 0

            OR strpos(
                lower(coalesce(i.handle::text, '')),
                v_search
            ) > 0

            OR strpos(
                lower(coalesce(i.display_name, '')),
                v_search
            ) > 0

            OR u.id::text = v_search

            OR u.auth_subject::text = v_search
        )

    ),

    paginated AS (

        SELECT *
        FROM filtered
        ORDER BY created_at DESC, id DESC
        LIMIT v_limit
        OFFSET v_offset

    )

    SELECT

        (SELECT COUNT(*) FROM filtered),

        (
            SELECT coalesce(
                jsonb_agg(
                    to_jsonb(paginated)
                    ORDER BY created_at DESC, id DESC
                ),
                '[]'::jsonb
            )
            FROM paginated
        )

    INTO v_total, v_users;

    RETURN jsonb_build_object(
        'total', v_total,
        'limit', v_limit,
        'offset', v_offset,
        'users', v_users
    );

END;

$function$;

-- =====================================================
-- INDIVIDUAL USER INSPECTION
-- =====================================================

CREATE FUNCTION public.admin_get_user(
    p_user_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE

    v_result jsonb;

BEGIN

    PERFORM admin.require_permission('users.read');

    SELECT jsonb_build_object(

        'account', jsonb_build_object(
            'id', u.id,
            'auth_subject', u.auth_subject,
            'status', u.status,
            'created_at', u.created_at,
            'updated_at', u.updated_at
        ),

        'authentication', jsonb_build_object(
            'email', a.email,
            'email_confirmed_at', a.email_confirmed_at,
            'last_sign_in_at', a.last_sign_in_at,
            'created_at', a.created_at,
            'updated_at', a.updated_at
        ),

        'profile',

        CASE
            WHEN p.identity_id IS NULL THEN NULL

            ELSE jsonb_build_object(
                'identity_id', i.id,
                'handle', i.handle,
                'display_name', i.display_name,
                'status', i.status,
                'audience', i.audience,
                'headline', p.headline,
                'city', p.city,
                'country_code', p.country_code,
                'availability', p.availability,
                'created_at', p.created_at,
                'updated_at', p.updated_at
            )
        END,

        'portfolio', jsonb_build_object(

            'total', (
                SELECT COUNT(*)
                FROM public.portfolio_projects pp
                WHERE pp.identity_id = i.id
            ),

            'published', (
                SELECT COUNT(*)
                FROM public.portfolio_projects pp
                WHERE pp.identity_id = i.id
                  AND pp.status = 'published'
            ),

            'draft', (
                SELECT COUNT(*)
                FROM public.portfolio_projects pp
                WHERE pp.identity_id = i.id
                  AND pp.status = 'draft'
            ),

            'archived', (
                SELECT COUNT(*)
                FROM public.portfolio_projects pp
                WHERE pp.identity_id = i.id
                  AND pp.status = 'archived'
            )
        ),

        'media', jsonb_build_object(

            'identity_media', (
                SELECT COUNT(*)
                FROM public.identity_media im
                WHERE im.identity_id = i.id
            ),

            'portfolio_media', (
                SELECT COUNT(*)
                FROM public.portfolio_media pm
                WHERE pm.identity_id = i.id
            )
        ),

        'has_admin_assignment', EXISTS (
            SELECT 1
            FROM admin.user_roles ur
            WHERE ur.user_id = u.id
              AND (
                  ur.expires_at IS NULL
                  OR ur.expires_at > now()
              )
        ),

        'administrative_roles',

        CASE

            WHEN admin.has_permission('roles.read')
            THEN (

                SELECT coalesce(
                    jsonb_agg(
                        jsonb_build_object(
                            'code', r.code,
                            'name', r.name,
                            'assigned_at', ur.assigned_at,
                            'expires_at', ur.expires_at,
                            'expired',
                                ur.expires_at IS NOT NULL
                                AND ur.expires_at <= now()
                        )
                        ORDER BY r.code
                    ),
                    '[]'::jsonb
                )

                FROM admin.user_roles ur

                JOIN admin.roles r
                    ON r.id = ur.role_id

                WHERE ur.user_id = u.id
            )

            ELSE NULL

        END

    )

    INTO v_result

    FROM public.users u

    JOIN auth.users a
        ON a.id = u.auth_subject

    LEFT JOIN public.individual_profiles p
        ON p.user_id = u.id

    LEFT JOIN public.identities i
        ON i.id = p.identity_id

    WHERE u.id = p_user_id;

    IF v_result IS NULL THEN

        RAISE EXCEPTION 'User account not found.'
            USING ERRCODE = 'P0002';

    END IF;

    RETURN v_result;

END;

$function$;

-- =====================================================
-- ACCOUNT SUSPENSION AND REACTIVATION
-- =====================================================

CREATE FUNCTION public.admin_set_user_status(
    p_user_id uuid,
    p_expected_status text,
    p_status text,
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
    v_previous_status public.user_status;
    v_new_status public.user_status;
    v_reason text;
    v_audit_id uuid;
    v_action text;

BEGIN

    -- Authorize the requested operation.

    IF p_status = 'suspended' THEN

        PERFORM admin.require_permission('users.suspend');

        v_action := 'user.suspend';

    ELSIF p_status = 'active' THEN

        PERFORM admin.require_permission('users.reactivate');

        v_action := 'user.reactivate';

    ELSE

        RAISE EXCEPTION 'Unsupported account status.'
            USING ERRCODE = '22023';

    END IF;

    v_actor_id := public.current_application_user_id();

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

    -- Prevent self-suspension and self-reactivation.

    IF p_user_id = v_actor_id THEN

        RAISE EXCEPTION
            'Administrators cannot change their own account status.'
            USING ERRCODE = '42501';

    END IF;

    -- Lock the target account for the duration
    -- of the administrative transaction.

    SELECT u.status

    INTO v_previous_status

    FROM public.users u

    WHERE u.id = p_user_id

    FOR UPDATE;

    IF NOT FOUND THEN

        RAISE EXCEPTION 'User account not found.'
            USING ERRCODE = 'P0002';

    END IF;

    -- Check permission again after acquiring the lock.

    IF p_status = 'suspended' THEN

        PERFORM admin.require_permission('users.suspend');

    ELSE

        PERFORM admin.require_permission('users.reactivate');

    END IF;

    -- Privileged accounts require a separate workflow.
    -- This includes accounts with expired role assignments.

    IF EXISTS (

        SELECT 1
        FROM admin.user_roles ur
        WHERE ur.user_id = p_user_id

    ) THEN

        RAISE EXCEPTION
            'Privileged accounts require a separate security workflow.'
            USING ERRCODE = '42501';

    END IF;

    -- Prevent updates against stale account information.

    IF p_expected_status IS DISTINCT FROM
       v_previous_status::text THEN

        RAISE EXCEPTION
            'Account status has changed. Refresh and try again.'
            USING ERRCODE = '40001';

    END IF;

    -- Only permit approved state transitions.

    IF NOT (

        (
            v_previous_status = 'active'
            AND p_status = 'suspended'
        )

        OR

        (
            v_previous_status = 'suspended'
            AND p_status = 'active'
        )

    ) THEN

        RAISE EXCEPTION
            'Invalid account status transition.'
            USING ERRCODE = '22023';

    END IF;

    v_new_status := p_status::public.user_status;

    UPDATE public.users

    SET
        status = v_new_status,
        updated_at = now()

    WHERE id = p_user_id;

    -- Audit insertion is part of the same transaction.
    -- If this fails, the account update also fails.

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
        auth.uid(),
        v_action,
        'user',
        p_user_id::text,
        v_reason,
        jsonb_build_object(
            'status', v_previous_status
        ),
        jsonb_build_object(
            'status', v_new_status
        ),
        jsonb_build_object(
            'source', 'administration_portal'
        )
    )

    RETURNING id INTO v_audit_id;

    RETURN jsonb_build_object(
        'user_id', p_user_id,
        'previous_status', v_previous_status,
        'status', v_new_status,
        'audit_id', v_audit_id,
        'updated_at', now()
    );

END;

$function$;

-- =====================================================
-- USER ADMINISTRATIVE AUDIT HISTORY
-- =====================================================

CREATE FUNCTION public.admin_get_user_audit(
    p_user_id uuid,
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

    v_total bigint;
    v_events jsonb;
    v_limit integer;
    v_offset integer;

BEGIN

    PERFORM admin.require_permission('audit.read');

    v_limit := greatest(
        1,
        least(coalesce(p_limit, 50), 100)
    );

    v_offset := greatest(
        0,
        least(coalesce(p_offset, 0), 1000000)
    );

    SELECT COUNT(*)

    INTO v_total

    FROM admin.audit_logs al

    WHERE al.resource_type = 'user'
      AND al.resource_id = p_user_id::text;

    SELECT coalesce(

        jsonb_agg(
            to_jsonb(events)
            ORDER BY created_at DESC, id DESC
        ),

        '[]'::jsonb

    )

    INTO v_events

    FROM (

        SELECT

            al.id,
            al.actor_user_id,
            a.email AS actor_email,
            al.action,
            al.resource_type,
            al.resource_id,
            al.reason,
            al.previous_values,
            al.new_values,
            al.created_at

        FROM admin.audit_logs al

        LEFT JOIN public.users u
            ON u.id = al.actor_user_id

        LEFT JOIN auth.users a
            ON a.id = u.auth_subject

        WHERE al.resource_type = 'user'
          AND al.resource_id = p_user_id::text

        ORDER BY al.created_at DESC, al.id DESC

        LIMIT v_limit
        OFFSET v_offset

    ) events;

    RETURN jsonb_build_object(
        'total', v_total,
        'limit', v_limit,
        'offset', v_offset,
        'events', v_events
    );

END;

$function$;

-- =====================================================
-- RPC ACCESS CONTROL
-- =====================================================

REVOKE ALL ON FUNCTION public.admin_list_users(
    text, text, integer, integer
)
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_get_user(uuid)
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_set_user_status(
    uuid, text, text, text
)
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_get_user_audit(
    uuid, integer, integer
)
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.admin_list_users(
    text, text, integer, integer
)
TO authenticated;

GRANT EXECUTE ON FUNCTION public.admin_get_user(uuid)
TO authenticated;

GRANT EXECUTE ON FUNCTION public.admin_set_user_status(
    uuid, text, text, text
)
TO authenticated;

GRANT EXECUTE ON FUNCTION public.admin_get_user_audit(
    uuid, integer, integer
)
TO authenticated;

COMMIT;