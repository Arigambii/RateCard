BEGIN;

-- =====================================================
-- GLOBAL ADMINISTRATIVE AUDIT DIRECTORY
-- =====================================================

CREATE FUNCTION public.admin_list_audit_logs(
    p_search text DEFAULT NULL,
    p_action text DEFAULT NULL,
    p_resource_type text DEFAULT NULL,
    p_from timestamptz DEFAULT NULL,
    p_to timestamptz DEFAULT NULL,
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
    v_limit integer;
    v_offset integer;
    v_total bigint;
    v_events jsonb;

BEGIN

    PERFORM admin.require_permission('audit.read');

    v_search := lower(
        btrim(coalesce(p_search, ''))
    );

    IF char_length(v_search) > 200 THEN

        RAISE EXCEPTION 'Search query is too long.'
            USING ERRCODE = '22023';

    END IF;

    IF p_from IS NOT NULL
       AND p_to IS NOT NULL
       AND p_from >= p_to THEN

        RAISE EXCEPTION 'Invalid date range.'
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

    WITH filtered AS (

        SELECT

            al.id,
            al.actor_user_id,
            al.actor_auth_subject,

            a.email AS actor_email,

            al.action,
            al.resource_type,
            al.resource_id,
            al.reason,

            al.previous_values,
            al.new_values,

            al.metadata,
            al.created_at

        FROM admin.audit_logs al

        LEFT JOIN auth.users a
            ON a.id = al.actor_auth_subject

        WHERE (
            p_action IS NULL
            OR al.action = p_action
        )

        AND (
            p_resource_type IS NULL
            OR al.resource_type = p_resource_type
        )

        AND (
            p_from IS NULL
            OR al.created_at >= p_from
        )

        AND (
            p_to IS NULL
            OR al.created_at < p_to
        )

        AND (

            v_search = ''

            OR strpos(
                lower(coalesce(a.email, '')),
                v_search
            ) > 0

            OR strpos(
                lower(al.action),
                v_search
            ) > 0

            OR strpos(
                lower(al.resource_type),
                v_search
            ) > 0

            OR strpos(
                lower(coalesce(al.resource_id, '')),
                v_search
            ) > 0

            OR strpos(
                lower(coalesce(al.reason, '')),
                v_search
            ) > 0

            OR al.id::text = v_search

            OR al.actor_user_id::text = v_search

            OR al.actor_auth_subject::text = v_search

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

    INTO v_total, v_events;

    RETURN jsonb_build_object(
        'generated_at', now(),
        'total', v_total,
        'limit', v_limit,
        'offset', v_offset,
        'events', v_events
    );

END;

$function$;

-- =====================================================
-- AUDIT FILTER OPTIONS
-- =====================================================

CREATE FUNCTION public.admin_get_audit_filters()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

BEGIN

    PERFORM admin.require_permission('audit.read');

    RETURN jsonb_build_object(

        'actions', (

            SELECT coalesce(
                jsonb_agg(action ORDER BY action),
                '[]'::jsonb
            )

            FROM (
                SELECT DISTINCT action
                FROM admin.audit_logs
            ) AS actions

        ),

        'resource_types', (

            SELECT coalesce(
                jsonb_agg(
                    resource_type ORDER BY resource_type
                ),
                '[]'::jsonb
            )

            FROM (
                SELECT DISTINCT resource_type
                FROM admin.audit_logs
            ) AS resources

        ),

        'total_events', (
            SELECT COUNT(*)
            FROM admin.audit_logs
        ),

        'events_last_24_hours', (

            SELECT COUNT(*)

            FROM admin.audit_logs

            WHERE created_at >=
                now() - interval '24 hours'

        ),

        'events_last_7_days', (

            SELECT COUNT(*)

            FROM admin.audit_logs

            WHERE created_at >=
                now() - interval '7 days'

        )

    );

END;

$function$;

-- =====================================================
-- INDIVIDUAL AUDIT EVENT INSPECTION
-- =====================================================

CREATE FUNCTION public.admin_get_audit_event(
    p_event_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE

    v_event jsonb;

BEGIN

    PERFORM admin.require_permission('audit.read');

    SELECT jsonb_build_object(

        'id', al.id,
        'actor_user_id', al.actor_user_id,
        'actor_auth_subject', al.actor_auth_subject,
        'actor_email', a.email,

        'action', al.action,
        'resource_type', al.resource_type,
        'resource_id', al.resource_id,
        'reason', al.reason,

        'previous_values', al.previous_values,
        'new_values', al.new_values,

        'metadata', al.metadata,
        'created_at', al.created_at

    )

    INTO v_event

    FROM admin.audit_logs al

    LEFT JOIN auth.users a
        ON a.id = al.actor_auth_subject

    WHERE al.id = p_event_id;

    IF v_event IS NULL THEN

        RAISE EXCEPTION 'Audit event not found.'
            USING ERRCODE = 'P0002';

    END IF;

    RETURN v_event;

END;

$function$;

-- =====================================================
-- AUDIT QUERY INDEXES
-- =====================================================

CREATE INDEX admin_audit_action_created_idx

ON admin.audit_logs(
    action,
    created_at DESC,
    id DESC
);

CREATE INDEX admin_audit_resource_created_idx

ON admin.audit_logs(
    resource_type,
    created_at DESC,
    id DESC
);

-- =====================================================
-- RPC EXECUTION PERMISSIONS
-- =====================================================

REVOKE ALL ON FUNCTION public.admin_list_audit_logs(
    text,
    text,
    text,
    timestamptz,
    timestamptz,
    integer,
    integer
)
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_get_audit_filters()
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_get_audit_event(uuid)
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.admin_list_audit_logs(
    text,
    text,
    text,
    timestamptz,
    timestamptz,
    integer,
    integer
)
TO authenticated;

GRANT EXECUTE ON FUNCTION public.admin_get_audit_filters()
TO authenticated;

GRANT EXECUTE ON FUNCTION public.admin_get_audit_event(uuid)
TO authenticated;

COMMIT;