BEGIN;

CREATE TYPE public.report_resource_type AS ENUM (
    'identity',
    'studio_post',
    'studio_comment',
    'direct_message',
    'opportunity',
    'portfolio_project'
);

CREATE TYPE public.report_reason AS ENUM (
    'spam',
    'harassment',
    'impersonation',
    'copyright',
    'inappropriate',
    'misleading',
    'other'
);

CREATE TYPE public.report_status AS ENUM (
    'pending',
    'investigating',
    'resolved',
    'dismissed'
);

-- Reports are deliberately stored in the admin schema.

CREATE TABLE admin.content_reports (

    id uuid PRIMARY KEY
        DEFAULT gen_random_uuid(),

    reporter_identity_id uuid NOT NULL,

    reported_identity_id uuid NOT NULL,

    resource_type public.report_resource_type NOT NULL,

    resource_id uuid NOT NULL,

    reason public.report_reason NOT NULL,

    details text NOT NULL DEFAULT '',

    evidence jsonb NOT NULL DEFAULT '{}'::jsonb,

    status public.report_status NOT NULL DEFAULT 'pending',

    version integer NOT NULL DEFAULT 1,

    created_at timestamptz NOT NULL
        DEFAULT clock_timestamp(),

    updated_at timestamptz NOT NULL
        DEFAULT clock_timestamp(),

    reviewed_by uuid,

    resolution_note text,

    CHECK (
        reporter_identity_id <> reported_identity_id
    ),

    CHECK (
        char_length(details) <= 2000
    ),

    CHECK (version > 0),

    UNIQUE (
        reporter_identity_id,
        resource_type,
        resource_id
    )

);

CREATE INDEX content_reports_queue_idx

ON admin.content_reports (
    status,
    created_at,
    id
);

CREATE INDEX content_reports_reporter_idx

ON admin.content_reports (
    reporter_identity_id,
    created_at DESC
);

CREATE INDEX content_reports_target_idx

ON admin.content_reports (
    resource_type,
    resource_id
);

ALTER TABLE admin.content_reports
ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE admin.content_reports
FROM PUBLIC, anon, authenticated, service_role;

-- =====================================================
-- SUBMIT REPORT
-- =====================================================

CREATE FUNCTION public.submit_content_report(

    p_resource_type public.report_resource_type,

    p_resource_id uuid,

    p_reason public.report_reason,

    p_details text DEFAULT ''

)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE

    v_actor uuid;

    v_target uuid;

    v_details text;

    v_evidence jsonb := '{}'::jsonb;

    v_report_id uuid;

BEGIN

    v_actor := admin.require_studio_actor();

    v_details := btrim(coalesce(p_details, ''));

    IF p_resource_type IS NULL

       OR p_resource_id IS NULL

       OR p_reason IS NULL

       OR char_length(v_details) > 2000 THEN

        RAISE EXCEPTION 'Invalid report.'
            USING ERRCODE = '22023';

    END IF;

    IF p_reason = 'other'

       AND char_length(v_details) < 10 THEN

        RAISE EXCEPTION
            'Please provide additional information.'
            USING ERRCODE = '22023';

    END IF;

    IF (

        SELECT count(*)

        FROM admin.content_reports r

        WHERE r.reporter_identity_id = v_actor

          AND r.created_at >
              clock_timestamp() - interval '24 hours'

    ) >= 20 THEN

        RAISE EXCEPTION
            'Daily reporting limit reached.'
            USING ERRCODE = '22023';

    END IF;

    -- Validate the target using existing visibility rules.

    CASE p_resource_type

        WHEN 'identity' THEN

            SELECT

                i.id,

                jsonb_build_object(
                    'handle', i.handle::text,
                    'display_name', i.display_name,
                    'bio', i.bio
                )

            INTO v_target, v_evidence

            FROM public.identities i

            WHERE i.id = p_resource_id

              AND public.is_identity_public(i.id);

        WHEN 'studio_post' THEN

            SELECT

                p.identity_id,

                jsonb_build_object(
                    'body', p.body,
                    'published_at', p.published_at
                )

            INTO v_target, v_evidence

            FROM public.studio_posts p

            WHERE p.id = p_resource_id

              AND admin.can_view_studio_post(p.id);

        WHEN 'studio_comment' THEN

            SELECT

                c.identity_id,

                jsonb_build_object(
                    'body', c.body,
                    'post_id', c.post_id,
                    'created_at', c.created_at
                )

            INTO v_target, v_evidence

            FROM public.studio_comments c

            WHERE c.id = p_resource_id

              AND admin.can_view_studio_comment(c.id);

        WHEN 'direct_message' THEN

            -- Capture only the specific reported message.
            -- Never expose an entire conversation.

            SELECT

                m.sender_identity_id,

                jsonb_build_object(
                    'body', m.body,
                    'created_at', m.created_at
                )

            INTO v_target, v_evidence

            FROM public.direct_messages m

            JOIN public.direct_conversations c

                ON c.id = m.conversation_id

            WHERE m.id = p_resource_id

              AND v_actor IN (
                  c.identity_a_id,
                  c.identity_b_id
              )

              AND m.sender_identity_id <> v_actor

              AND m.sender_identity_id IN (
                  c.identity_a_id,
                  c.identity_b_id
              );

        WHEN 'opportunity' THEN

            SELECT

                o.identity_id,

                jsonb_build_object(
                    'title', o.title,
                    'description', o.description,
                    'profession', o.profession
                )

            INTO v_target, v_evidence

            FROM public.opportunities o

            WHERE o.id = p_resource_id

              AND admin.can_view_opportunity(o.id);

        WHEN 'portfolio_project' THEN

            SELECT

                p.identity_id,

                jsonb_build_object(
                    'title', p.title,
                    'description', p.description
                )

            INTO v_target, v_evidence

            FROM public.portfolio_projects p

            WHERE p.id = p_resource_id

              AND public.can_view_portfolio_project(p.id);

    END CASE;

    IF v_target IS NULL

       OR v_target = v_actor THEN

        RAISE EXCEPTION
            'This content cannot be reported.'
            USING ERRCODE = '42501';

    END IF;

    INSERT INTO admin.content_reports (

        reporter_identity_id,

        reported_identity_id,

        resource_type,

        resource_id,

        reason,

        details,

        evidence

    )

    VALUES (

        v_actor,

        v_target,

        p_resource_type,

        p_resource_id,

        p_reason,

        v_details,

        coalesce(v_evidence, '{}'::jsonb)

    )

    ON CONFLICT (

        reporter_identity_id,

        resource_type,

        resource_id

    )

    DO NOTHING

    RETURNING id INTO v_report_id;

    IF v_report_id IS NULL THEN

        RAISE EXCEPTION
            'You have already reported this content.'
            USING ERRCODE = '22023';

    END IF;

    RETURN jsonb_build_object(

        'report_id', v_report_id,

        'status', 'pending'

    );

END;

$function$;

-- =====================================================
-- ADMINISTRATIVE REPORT AUTHORIZATION
--
-- Reuse existing moderation privileges.
-- Require both moderation.read and profiles.moderate
-- until dedicated reporting permissions are introduced.
-- =====================================================

CREATE FUNCTION admin.require_report_moderator()
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

BEGIN

    IF coalesce(
        auth.jwt() ->> 'aal',
        ''
    ) <> 'aal2' THEN

        RAISE EXCEPTION
            'Multi-factor authentication is required.'
            USING ERRCODE = '42501';

    END IF;

    PERFORM admin.require_permission(
        'moderation.read'
    );

    PERFORM admin.require_permission(
        'profiles.moderate'
    );

END;

$function$;

-- =====================================================
-- ADMINISTRATIVE REPORT QUEUE
--
-- List metadata only. Evidence requires separate access.
-- =====================================================

CREATE FUNCTION public.admin_list_content_reports(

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

                q.item

                ORDER BY q.created_at ASC, q.id ASC

            ),

            '[]'::jsonb

        )

        FROM (

            SELECT

                r.id,

                r.created_at,

                jsonb_build_object(

                    'id', r.id,

                    'resource_type', r.resource_type,

                    'resource_id', r.resource_id,

                    'reported_identity_id',
                        r.reported_identity_id,

                    'reason', r.reason,

                    'status', r.status,

                    'version', r.version,

                    'created_at', r.created_at,

                    'updated_at', r.updated_at

                ) AS item

            FROM admin.content_reports r

            WHERE p_status IS NULL

               OR r.status = p_status

            ORDER BY r.created_at ASC, r.id ASC

            LIMIT p_limit

            OFFSET p_offset

        ) q

    );

END;

$function$;

-- =====================================================
-- INSPECT INDIVIDUAL REPORT
--
-- Record every evidence inspection in existing audit logs.
-- =====================================================

CREATE FUNCTION public.admin_get_content_report(
    p_report_id uuid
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

BEGIN

    PERFORM admin.require_report_moderator();

    v_actor := public.current_application_user_id();

    SELECT r.*

    INTO v_report

    FROM admin.content_reports r

    WHERE r.id = p_report_id;

    IF NOT FOUND THEN

        RAISE EXCEPTION 'Report unavailable.'
            USING ERRCODE = 'P0002';

    END IF;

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

        'content_report.inspect',

        'content_report',

        p_report_id::text,

        'Moderation case inspection',

        '{}'::jsonb,

        '{}'::jsonb,

        jsonb_build_object(
            'source', 'reporting_engine'
        )

    );

    RETURN to_jsonb(v_report);

END;

$function$;

-- =====================================================
-- ADMINISTRATIVE CASE MANAGEMENT
-- =====================================================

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

DECLARE

    v_report admin.content_reports%ROWTYPE;

    v_actor uuid;

    v_note text;

    v_previous_status public.report_status;

    v_previous_version integer;

BEGIN

    PERFORM admin.require_report_moderator();

    v_note := btrim(coalesce(p_note, ''));

    IF p_status IS NULL

       OR p_status = 'pending'

       OR p_expected_version IS NULL

       OR char_length(v_note)
          NOT BETWEEN 10 AND 1000 THEN

        RAISE EXCEPTION
            'Provide a valid status and moderation note.'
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

    v_actor := public.current_application_user_id();

    IF v_report.version <> p_expected_version THEN

        RAISE EXCEPTION
            'Report has changed. Refresh before continuing.'
            USING ERRCODE = '40001';

    END IF;

    IF v_report.status IN ('resolved', 'dismissed')

       OR v_report.status = p_status THEN

        RAISE EXCEPTION 'Invalid report transition.'
            USING ERRCODE = '22023';

    END IF;

    v_previous_status := v_report.status;

    v_previous_version := v_report.version;

    UPDATE admin.content_reports r

    SET

        status = p_status,

        version = r.version + 1,

        reviewed_by = v_actor,

        resolution_note = v_note,

        updated_at = clock_timestamp()

    WHERE r.id = p_report_id

    RETURNING * INTO v_report;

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

        'content_report.update',

        'content_report',

        p_report_id::text,

        v_note,

        jsonb_build_object(
            'status', v_previous_status,
            'version', v_previous_version
        ),

        jsonb_build_object(
            'status', v_report.status,
            'version', v_report.version
        ),

        jsonb_build_object(
            'source', 'reporting_engine'
        )

    );

    RETURN jsonb_build_object(

        'id', v_report.id,

        'status', v_report.status,

        'version', v_report.version

    );

END;

$function$;

-- =====================================================
-- FUNCTION PERMISSIONS
-- =====================================================

REVOKE ALL ON FUNCTION
    admin.require_report_moderator()
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION

    public.submit_content_report(
        public.report_resource_type,
        uuid,
        public.report_reason,
        text
    ),

    public.admin_list_content_reports(
        public.report_status,
        integer,
        integer
    ),

    public.admin_get_content_report(uuid),

    public.admin_manage_content_report(
        uuid,
        integer,
        public.report_status,
        text
    )

FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION

    public.submit_content_report(
        public.report_resource_type,
        uuid,
        public.report_reason,
        text
    ),

    public.admin_list_content_reports(
        public.report_status,
        integer,
        integer
    ),

    public.admin_get_content_report(uuid),

    public.admin_manage_content_report(
        uuid,
        integer,
        public.report_status,
        text
    )

TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
