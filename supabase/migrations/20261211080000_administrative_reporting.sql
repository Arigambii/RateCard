BEGIN;

INSERT INTO admin.permissions (code, description)
VALUES
    ('reports.manage', 'Inspect and manage content reports'),
    ('reports.private_messages', 'Inspect reported private messages'),
    ('reports.enforce', 'Restrict reported Studio content and opportunities')
ON CONFLICT (code) DO NOTHING;

INSERT INTO admin.role_permissions (
    role_id,
    permission_id
)
SELECT r.id, p.id
FROM admin.roles r
CROSS JOIN admin.permissions p
WHERE r.code = 'super_admin'
AND p.code IN (
    'reports.manage',
    'reports.private_messages',
    'reports.enforce'
)
ON CONFLICT DO NOTHING;

-- Replace temporary profile-moderator authorization
-- with dedicated reporting permissions.

CREATE OR REPLACE FUNCTION admin.require_report_moderator()
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN

    IF coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' THEN
        RAISE EXCEPTION 'Multi-factor authentication is required.'
            USING ERRCODE = '42501';
    END IF;

    PERFORM admin.require_permission('moderation.read');
    PERFORM admin.require_permission('reports.manage');

END;
$function$;

-- Ensure private-message reports cannot be inspected
-- by moderators who lack the dedicated permission.

CREATE FUNCTION admin.require_report_evidence_access(
    p_report_id uuid
)
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN

    PERFORM admin.require_report_moderator();

    IF EXISTS (
        SELECT 1
        FROM admin.content_reports r
        WHERE r.id = p_report_id
          AND r.resource_type = 'direct_message'
    ) THEN

        PERFORM admin.require_permission(
            'reports.private_messages'
        );

    END IF;

END;
$function$;

ALTER FUNCTION public.admin_get_content_report(uuid)
RENAME TO admin_get_content_report_core;

REVOKE ALL ON FUNCTION
    public.admin_get_content_report_core(uuid)
FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.admin_get_content_report(
    p_report_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN

    PERFORM admin.require_report_evidence_access(
        p_report_id
    );

    RETURN public.admin_get_content_report_core(
        p_report_id
    );

END;
$function$;

ALTER FUNCTION public.admin_manage_content_report(
    uuid, integer, public.report_status, text
)
RENAME TO admin_manage_content_report_core;

REVOKE ALL ON FUNCTION
    public.admin_manage_content_report_core(
        uuid, integer, public.report_status, text
    )
FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.admin_manage_content_report(
    p_report_id uuid,
    p_expected_version integer,
    p_status public.report_status,
    p_note text
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN

    PERFORM admin.require_report_evidence_access(
        p_report_id
    );

    RETURN public.admin_manage_content_report_core(
        p_report_id,
        p_expected_version,
        p_status,
        p_note
    );

END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_list_content_reports(
    p_status public.report_status DEFAULT 'pending',
    p_limit integer DEFAULT 30,
    p_offset integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN

    PERFORM admin.require_report_moderator();

    IF p_limit IS NULL
       OR p_limit NOT BETWEEN 1 AND 100
       OR p_offset IS NULL
       OR p_offset NOT BETWEEN 0 AND 10000 THEN

        RAISE EXCEPTION 'Invalid pagination.'
            USING ERRCODE = '22023';

    END IF;

    RETURN (

        SELECT coalesce(
            jsonb_agg(
                to_jsonb(q)
                ORDER BY q.created_at, q.id
            ),
            '[]'::jsonb
        )

        FROM (

            SELECT
                r.id,
                r.resource_type,
                r.resource_id,
                r.reported_identity_id,
                r.reason,
                r.status,
                r.version,
                r.created_at,
                r.updated_at

            FROM admin.content_reports r

            WHERE (
                p_status IS NULL
                OR r.status = p_status
            )

            AND (
                r.resource_type <> 'direct_message'
                OR admin.has_permission(
                    'reports.private_messages'
                )
            )

            ORDER BY r.created_at, r.id
            LIMIT p_limit
            OFFSET p_offset

        ) q

    );

END;
$function$;

-- =====================================================
-- RESTRICT REPORTED CONTENT
--
-- No automatic account suspension.
-- No deletion of original content.
-- Restriction and audit record are atomic.
-- =====================================================

CREATE FUNCTION public.admin_restrict_reported_content(
    p_report_id uuid,
    p_expected_version integer,
    p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE
    v_report admin.content_reports%ROWTYPE;
    v_actor uuid;
    v_reason text;
    v_changed integer;
    v_restricted_at timestamptz;

BEGIN

    PERFORM admin.require_report_moderator();
    PERFORM admin.require_permission('reports.enforce');

    v_reason := btrim(coalesce(p_reason, ''));

    IF char_length(v_reason) NOT BETWEEN 10 AND 1000
       OR p_expected_version IS NULL THEN

        RAISE EXCEPTION 'A moderation reason is required.'
            USING ERRCODE = '22023';

    END IF;

    SELECT r.*
    INTO v_report
    FROM admin.content_reports r
    WHERE r.id = p_report_id
    FOR UPDATE;

    IF NOT FOUND THEN

        RAISE EXCEPTION 'Report unavailable.'
            USING ERRCODE = 'P0002';

    END IF;

    PERFORM admin.require_report_moderator();
    PERFORM admin.require_permission('reports.enforce');

    IF v_report.version <> p_expected_version THEN

        RAISE EXCEPTION 'Report has changed.'
            USING ERRCODE = '40001';

    END IF;

    IF v_report.status NOT IN (
        'pending',
        'investigating'
    ) THEN

        RAISE EXCEPTION 'This case is closed.'
            USING ERRCODE = '22023';

    END IF;

    v_actor := public.current_application_user_id();
    v_restricted_at := clock_timestamp();

    CASE v_report.resource_type

        WHEN 'studio_post' THEN

            UPDATE public.studio_posts p
            SET
                restricted_at = v_restricted_at,
                restriction_reason = v_reason,
                version = p.version + 1,
                updated_at = v_restricted_at
            WHERE p.id = v_report.resource_id
              AND p.identity_id =
                  v_report.reported_identity_id
              AND p.restricted_at IS NULL;

        WHEN 'studio_comment' THEN

            UPDATE public.studio_comments c
            SET restricted_at = v_restricted_at
            WHERE c.id = v_report.resource_id
              AND c.identity_id =
                  v_report.reported_identity_id
              AND c.restricted_at IS NULL;

        WHEN 'opportunity' THEN

            UPDATE public.opportunities o
            SET
                restricted_at = v_restricted_at,
                version = o.version + 1,
                updated_at = v_restricted_at
            WHERE o.id = v_report.resource_id
              AND o.identity_id =
                  v_report.reported_identity_id
              AND o.restricted_at IS NULL;

        ELSE

            RAISE EXCEPTION
                'Use the existing moderation workflow for this resource.'
                USING ERRCODE = '22023';

    END CASE;

    GET DIAGNOSTICS v_changed = ROW_COUNT;

    IF v_changed <> 1 THEN

        RAISE EXCEPTION
            'Content unavailable or already restricted.'
            USING ERRCODE = '40001';

    END IF;

    PERFORM admin.require_report_moderator();
    PERFORM admin.require_permission('reports.enforce');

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
        v_actor,
        auth.uid(),
        'reported_content.restrict',
        v_report.resource_type::text,
        v_report.resource_id::text,
        v_reason,
        jsonb_build_object(
            'restricted', false
        ),
        jsonb_build_object(
            'restricted', true,
            'restricted_at', v_restricted_at
        ),
        jsonb_build_object(
            'source', 'reporting_engine',
            'report_id', v_report.id
        )
    );

    -- Resolve the case in the same transaction.

    RETURN public.admin_manage_content_report(
        p_report_id,
        p_expected_version,
        'resolved',
        v_reason
    );

END;
$function$;

REVOKE ALL ON FUNCTION
    admin.require_report_moderator(),
    admin.require_report_evidence_access(uuid)
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION
    public.admin_get_content_report(uuid),
    public.admin_manage_content_report(
        uuid, integer, public.report_status, text
    ),
    public.admin_list_content_reports(
        public.report_status, integer, integer
    ),
    public.admin_restrict_reported_content(
        uuid, integer, text
    )
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION
    public.admin_get_content_report(uuid),
    public.admin_manage_content_report(
        uuid, integer, public.report_status, text
    ),
    public.admin_list_content_reports(
        public.report_status, integer, integer
    ),
    public.admin_restrict_reported_content(
        uuid, integer, text
    )
TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
