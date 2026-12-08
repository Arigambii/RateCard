BEGIN;

-- =====================================================
-- MODERATION PERMISSIONS
-- =====================================================

INSERT INTO admin.permissions (
    code,
    description
)
VALUES
(
    'moderation.read',
    'Inspect permitted content moderation records'
),
(
    'profiles.moderate',
    'Restrict and restore professional identities'
),
(
    'portfolios.moderate',
    'Restrict and restore portfolio projects'
)
ON CONFLICT (code) DO NOTHING;

INSERT INTO admin.role_permissions (
    role_id,
    permission_id
)

SELECT r.id, p.id

FROM admin.roles r
CROSS JOIN admin.permissions p

WHERE (

    r.code IN (
        'super_admin',
        'platform_admin',
        'moderator'
    )

    AND p.code IN (
        'moderation.read',
        'profiles.moderate',
        'portfolios.moderate'
    )

)

OR (

    r.code IN (
        'support_admin',
        'auditor'
    )

    AND p.code = 'moderation.read'

)

ON CONFLICT DO NOTHING;

-- =====================================================
-- CONTENT RESTRICTION HISTORY
-- =====================================================

CREATE TABLE admin.content_restrictions (

    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    resource_type text NOT NULL

        CHECK (
            resource_type IN (
                'identity',
                'portfolio_project',
                'identity_media',
                'portfolio_media'
            )
        ),

    resource_id uuid NOT NULL,

    reason text NOT NULL

        CHECK (
            char_length(btrim(reason))
                BETWEEN 10 AND 1000
        ),

    restricted_by uuid NOT NULL,

    restricted_at timestamptz NOT NULL
        DEFAULT clock_timestamp(),

    restored_by uuid,

    restored_at timestamptz,

    restoration_reason text,

    CONSTRAINT valid_restoration_state CHECK (

        (
            restored_by IS NULL
            AND restored_at IS NULL
            AND restoration_reason IS NULL
        )

        OR

        (
            restored_by IS NOT NULL
            AND restored_at IS NOT NULL
            AND restoration_reason IS NOT NULL
            AND restored_at >= restricted_at
            AND char_length(
                btrim(restoration_reason)
            ) BETWEEN 10 AND 1000
        )

    )

);

ALTER TABLE admin.content_restrictions
ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE admin.content_restrictions
FROM PUBLIC, anon, authenticated, service_role;

-- Only one active restriction per resource.

CREATE UNIQUE INDEX content_restrictions_active_unique

ON admin.content_restrictions (
    resource_type,
    resource_id
)

WHERE restored_at IS NULL;

CREATE INDEX content_restrictions_history_idx

ON admin.content_restrictions (
    resource_type,
    resource_id,
    restricted_at DESC,
    id DESC
);

-- =====================================================
-- INTERNAL MODERATION EVALUATION
-- =====================================================

CREATE FUNCTION admin.is_content_restricted(
    p_resource_type text,
    p_resource_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

    SELECT EXISTS (

        SELECT 1

        FROM admin.content_restrictions cr

        WHERE cr.resource_type = p_resource_type
          AND cr.resource_id = p_resource_id
          AND cr.restored_at IS NULL

    );

$function$;

REVOKE ALL ON FUNCTION admin.is_content_restricted(
    text,
    uuid
)
FROM PUBLIC, anon, authenticated, service_role;

-- =====================================================
-- PUBLIC IDENTITY VISIBILITY
-- =====================================================

CREATE OR REPLACE FUNCTION public.is_identity_public(
    p_identity_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

    SELECT EXISTS (

        SELECT 1

        FROM public.identities i

        JOIN public.individual_profiles ip
            ON ip.identity_id = i.id

        JOIN public.users u
            ON u.id = ip.user_id

        WHERE i.id = p_identity_id

          AND i.kind = 'individual'
          AND i.status = 'published'
          AND i.audience = 'public'
          AND u.status = 'active'

          AND NOT admin.is_content_restricted(
              'identity',
              i.id
          )

    );

$function$;

-- =====================================================
-- AUTHENTICATED IDENTITY VISIBILITY
-- =====================================================

CREATE OR REPLACE FUNCTION public.can_view_identity(
    p_identity_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

    SELECT EXISTS (

        SELECT 1

        FROM public.identities i

        JOIN public.individual_profiles p
            ON p.identity_id = i.id

        WHERE i.id = p_identity_id
          AND i.kind = 'individual'

          AND (

              public.owns_individual_identity(i.id)

              OR public.is_identity_public(i.id)

          )

    );

$function$;

-- =====================================================
-- PORTFOLIO PROJECT VISIBILITY
-- =====================================================

CREATE OR REPLACE FUNCTION public.can_view_portfolio_project(
    p_project_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

    SELECT EXISTS (

        SELECT 1

        FROM public.portfolio_projects p

        WHERE p.id = p_project_id

          AND (

              public.owns_individual_identity(
                  p.identity_id
              )

              OR (

                  p.status = 'published'

                  AND public.is_identity_public(
                      p.identity_id
                  )

                  AND NOT admin.is_content_restricted(
                      'portfolio_project',
                      p.id
                  )

              )

          )

    );

$function$;

-- =====================================================
-- PUBLIC IDENTITY MEDIA VISIBILITY
-- =====================================================

CREATE OR REPLACE FUNCTION public.is_identity_media_public(
    p_storage_path text
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

    SELECT EXISTS (

        SELECT 1

        FROM public.identity_media m

        WHERE m.storage_path = p_storage_path

          AND public.is_identity_public(
              m.identity_id
          )

          AND NOT admin.is_content_restricted(
              'identity_media',
              m.id
          )

    );

$function$;

-- =====================================================
-- PUBLIC PORTFOLIO MEDIA VISIBILITY
-- =====================================================

CREATE OR REPLACE FUNCTION public.is_portfolio_media_public(
    p_storage_path text
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

    SELECT EXISTS (

        SELECT 1

        FROM public.portfolio_media m

        JOIN public.portfolio_projects p
            ON p.id = m.project_id

        WHERE m.storage_path = p_storage_path

          AND p.status = 'published'

          AND public.is_identity_public(
              p.identity_id
          )

          AND NOT admin.is_content_restricted(
              'portfolio_project',
              p.id
          )

          AND NOT admin.is_content_restricted(
              'portfolio_media',
              m.id
          )

    );

$function$;

-- =====================================================
-- PUBLIC PROFILE RPC
-- =====================================================

CREATE OR REPLACE FUNCTION public.get_public_profile(
    p_handle text
)
RETURNS TABLE (
    identity_id uuid,
    handle text,
    display_name text,
    headline text,
    bio text,
    city text,
    country_code text,
    availability public.availability_type,
    categories jsonb
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

    SELECT

        i.id,
        i.handle::text,
        i.display_name,
        p.headline,
        i.bio,
        p.city,
        p.country_code::text,
        p.availability,

        coalesce(

            (

                SELECT jsonb_agg(

                    jsonb_build_object(
                        'id', c.id,
                        'name', c.name::text,
                        'kind', c.kind
                    )

                    ORDER BY c.name::text

                )

                FROM public.identity_categories ic

                JOIN public.categories c
                    ON c.id = ic.category_id

                WHERE ic.identity_id = i.id
                  AND c.active = true

            ),

            '[]'::jsonb

        )

    FROM public.identities i

    JOIN public.individual_profiles p
        ON p.identity_id = i.id

    WHERE i.handle::text = lower(btrim(p_handle))

      AND public.is_identity_public(i.id);

$function$;

-- =====================================================
-- PUBLIC IDENTITY MEDIA RPC
-- =====================================================

CREATE OR REPLACE FUNCTION public.get_public_identity_media(
    p_handle text
)
RETURNS TABLE (
    media_type public.identity_media_type,
    storage_path text,
    alt_text text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

    SELECT

        m.media_type,
        m.storage_path,
        m.alt_text

    FROM public.identity_media m

    JOIN public.identities i
        ON i.id = m.identity_id

    WHERE i.handle::text = lower(btrim(p_handle))

      AND public.is_identity_media_public(
          m.storage_path
      );

$function$;

-- =====================================================
-- PUBLIC PORTFOLIO RPC
-- =====================================================

CREATE OR REPLACE FUNCTION public.get_public_portfolio(
    p_handle text
)
RETURNS TABLE (
    project_id uuid,
    title text,
    description text,
    client_name text,
    project_url text,
    start_date date,
    end_date date,
    featured boolean,
    published_at timestamptz,
    media jsonb
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

    SELECT

        p.id,
        p.title,
        p.description,
        p.client_name,
        p.project_url,
        p.start_date,
        p.end_date,
        p.featured,
        p.published_at,

        coalesce(

            (

                SELECT jsonb_agg(

                    jsonb_build_object(
                        'id', m.id,
                        'storage_path', m.storage_path,
                        'alt_text', m.alt_text,
                        'caption', m.caption,
                        'sort_order', m.sort_order
                    )

                    ORDER BY m.sort_order, m.created_at

                )

                FROM public.portfolio_media m

                WHERE m.project_id = p.id

                  AND NOT admin.is_content_restricted(
                      'portfolio_media',
                      m.id
                  )

            ),

            '[]'::jsonb

        )

    FROM public.portfolio_projects p

    JOIN public.identities i
        ON i.id = p.identity_id

    WHERE i.handle::text = lower(btrim(p_handle))

      AND p.status = 'published'

      AND public.is_identity_public(i.id)

      AND NOT admin.is_content_restricted(
          'portfolio_project',
          p.id
      )

    ORDER BY

        p.featured DESC,
        p.sort_order,
        p.published_at DESC,
        p.id;

$function$;

-- =====================================================
-- UPDATE DIRECT MEDIA READ POLICIES
-- =====================================================

DROP POLICY identity_media_select
ON public.identity_media;

CREATE POLICY identity_media_select

ON public.identity_media

FOR SELECT

TO authenticated

USING (

    public.owns_individual_identity(identity_id)

    OR public.is_identity_media_public(storage_path)

);

DROP POLICY portfolio_media_select
ON public.portfolio_media;

CREATE POLICY portfolio_media_select

ON public.portfolio_media

FOR SELECT

TO authenticated

USING (

    public.owns_individual_identity(identity_id)

    OR public.is_portfolio_media_public(storage_path)

);

-- Existing storage policies already use the updated
-- public media visibility functions.
-- Owner access is deliberately preserved.

-- =====================================================
-- ADMINISTRATIVE MODERATION MUTATION
-- =====================================================

CREATE FUNCTION public.admin_set_content_restriction(
    p_resource_type text,
    p_resource_id uuid,
    p_operation text,
    p_reason text,
    p_expected_restriction_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE

    v_permission text;
    v_actor_id uuid;
    v_reason text;
    v_target_exists boolean;

    v_restriction admin.content_restrictions%ROWTYPE;

    v_action text;
    v_previous jsonb;
    v_current jsonb;
    v_audit_id uuid;

BEGIN

    PERFORM admin.require_permission('moderation.read');

    v_permission := CASE p_resource_type

        WHEN 'identity'
            THEN 'profiles.moderate'

        WHEN 'portfolio_project'
            THEN 'portfolios.moderate'

        WHEN 'identity_media'
            THEN 'media.moderate'

        WHEN 'portfolio_media'
            THEN 'media.moderate'

        ELSE NULL

    END;

    IF v_permission IS NULL THEN

        RAISE EXCEPTION 'Unsupported moderation resource.'
            USING ERRCODE = '22023';

    END IF;

    PERFORM admin.require_permission(v_permission);

    IF p_operation IS NULL
       OR p_operation NOT IN ('restrict', 'restore')
       OR p_resource_id IS NULL THEN

        RAISE EXCEPTION 'Invalid moderation request.'
            USING ERRCODE = '22023';

    END IF;

    v_reason := btrim(coalesce(p_reason, ''));

    IF char_length(v_reason) NOT BETWEEN 10 AND 1000 THEN

        RAISE EXCEPTION 'A reason of 10 to 1000 characters is required.'
            USING ERRCODE = '22023';

    END IF;

    -- Serialize changes to the same moderation resource.

    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended(
            p_resource_type || ':' || p_resource_id::text,
            0
        )
    );

    PERFORM admin.require_permission('moderation.read');
    PERFORM admin.require_permission(v_permission);

    v_actor_id := public.current_application_user_id();

    -- Validate the target and coordinate with deletion.

    CASE p_resource_type

        WHEN 'identity' THEN

            PERFORM 1

            FROM public.identities i

            JOIN public.individual_profiles ip
                ON ip.identity_id = i.id

            WHERE i.id = p_resource_id
              AND i.kind = 'individual'

            FOR KEY SHARE OF i;

        WHEN 'portfolio_project' THEN

            PERFORM 1

            FROM public.portfolio_projects p

            JOIN public.identities i
                ON i.id = p.identity_id

            WHERE p.id = p_resource_id
              AND i.kind = 'individual'

            FOR KEY SHARE OF p;

        WHEN 'identity_media' THEN

            PERFORM 1

            FROM public.identity_media m

            JOIN public.identities i
                ON i.id = m.identity_id

            WHERE m.id = p_resource_id
              AND i.kind = 'individual'

            FOR KEY SHARE OF m;

        WHEN 'portfolio_media' THEN

            PERFORM 1

            FROM public.portfolio_media m

            JOIN public.identities i
                ON i.id = m.identity_id

            WHERE m.id = p_resource_id
              AND i.kind = 'individual'

            FOR KEY SHARE OF m;

    END CASE;

    v_target_exists := FOUND;

    SELECT *

    INTO v_restriction

    FROM admin.content_restrictions

    WHERE resource_type = p_resource_type
      AND resource_id = p_resource_id
      AND restored_at IS NULL

    FOR UPDATE;

    -- Recheck privilege after waiting for locks.

    PERFORM admin.require_permission('moderation.read');
    PERFORM admin.require_permission(v_permission);

    IF p_operation = 'restrict' THEN

        IF NOT v_target_exists THEN

            RAISE EXCEPTION 'Moderation target not found.'
                USING ERRCODE = 'P0002';

        END IF;

        IF p_expected_restriction_id IS NOT NULL THEN

            RAISE EXCEPTION 'Stale moderation request.'
                USING ERRCODE = '40001';

        END IF;

        IF v_restriction.id IS NOT NULL THEN

            RAISE EXCEPTION 'Content is already restricted.'
                USING ERRCODE = '23505';

        END IF;

        INSERT INTO admin.content_restrictions (
            resource_type,
            resource_id,
            reason,
            restricted_by
        )

        VALUES (
            p_resource_type,
            p_resource_id,
            v_reason,
            v_actor_id
        )

        RETURNING * INTO v_restriction;

        v_action := 'content.restrict';

        v_previous := jsonb_build_object(
            'restricted', false
        );

        v_current := jsonb_build_object(
            'restricted', true,
            'restriction_id', v_restriction.id
        );

    ELSE

        IF v_restriction.id IS NULL

           OR p_expected_restriction_id
               IS DISTINCT FROM v_restriction.id THEN

            RAISE EXCEPTION 'Restriction has changed. Refresh and retry.'
                USING ERRCODE = '40001';

        END IF;

        v_previous := jsonb_build_object(
            'restricted', true,
            'restriction_id', v_restriction.id
        );

        UPDATE admin.content_restrictions

        SET

            restored_by = v_actor_id,

            restored_at = clock_timestamp(),

            restoration_reason = v_reason

        WHERE id = v_restriction.id

        RETURNING * INTO v_restriction;

        v_action := 'content.restore';

        v_current := jsonb_build_object(
            'restricted', false,
            'restriction_id', v_restriction.id
        );

    END IF;

    -- Audit record and moderation change are atomic.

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
        p_resource_type,
        p_resource_id::text,
        v_reason,
        v_previous,
        v_current,
        jsonb_build_object(
            'source', 'administration_portal',
            'restriction_id', v_restriction.id,
            'target_exists', v_target_exists
        )
    )

    RETURNING id INTO v_audit_id;

    RETURN jsonb_build_object(
        'resource_type', p_resource_type,
        'resource_id', p_resource_id,
        'restriction_id', v_restriction.id,
        'restricted', p_operation = 'restrict',
        'audit_id', v_audit_id
    );

END;

$function$;

-- =====================================================
-- ADMINISTRATIVE MODERATION INSPECTION
-- =====================================================

CREATE FUNCTION public.admin_get_content_moderation(
    p_resource_type text,
    p_resource_id uuid,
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

    v_permission text;
    v_history jsonb;
    v_total bigint;
    v_active_id uuid;
    v_limit integer;
    v_offset integer;

BEGIN

    PERFORM admin.require_permission('moderation.read');

    v_permission := CASE p_resource_type

        WHEN 'identity'
            THEN 'profiles.read'

        WHEN 'portfolio_project'
            THEN 'portfolios.read'

        WHEN 'identity_media'
            THEN 'media.read'

        WHEN 'portfolio_media'
            THEN 'media.read'

        ELSE NULL

    END;

    IF v_permission IS NULL
       OR p_resource_id IS NULL THEN

        RAISE EXCEPTION 'Invalid moderation resource.'
            USING ERRCODE = '22023';

    END IF;

    -- Auditors may inspect moderation metadata without
    -- automatically receiving the underlying content.

    IF NOT admin.has_permission('audit.read') THEN

        PERFORM admin.require_permission(v_permission);

    END IF;

    v_limit := greatest(
        1,
        least(coalesce(p_limit, 50), 100)
    );

    v_offset := greatest(
        0,
        least(coalesce(p_offset, 0), 1000000)
    );

    SELECT id

    INTO v_active_id

    FROM admin.content_restrictions

    WHERE resource_type = p_resource_type
      AND resource_id = p_resource_id
      AND restored_at IS NULL;

    SELECT COUNT(*)

    INTO v_total

    FROM admin.content_restrictions

    WHERE resource_type = p_resource_type
      AND resource_id = p_resource_id;

    SELECT coalesce(

        jsonb_agg(
            to_jsonb(history)
            ORDER BY restricted_at DESC, id DESC
        ),

        '[]'::jsonb

    )

    INTO v_history

    FROM (

        SELECT

            cr.id,
            cr.resource_type,
            cr.resource_id,
            cr.reason,
            cr.restricted_by,
            actor_auth.email AS restricted_by_email,
            cr.restricted_at,
            cr.restored_by,
            restorer_auth.email AS restored_by_email,
            cr.restored_at,
            cr.restoration_reason

        FROM admin.content_restrictions cr

        LEFT JOIN public.users actor
            ON actor.id = cr.restricted_by

        LEFT JOIN auth.users actor_auth
            ON actor_auth.id = actor.auth_subject

        LEFT JOIN public.users restorer
            ON restorer.id = cr.restored_by

        LEFT JOIN auth.users restorer_auth
            ON restorer_auth.id = restorer.auth_subject

        WHERE cr.resource_type = p_resource_type
          AND cr.resource_id = p_resource_id

        ORDER BY cr.restricted_at DESC, cr.id DESC

        LIMIT v_limit
        OFFSET v_offset

    ) history;

    RETURN jsonb_build_object(
        'resource_type', p_resource_type,
        'resource_id', p_resource_id,
        'restricted', v_active_id IS NOT NULL,
        'active_restriction_id', v_active_id,
        'total', v_total,
        'limit', v_limit,
        'offset', v_offset,
        'history', v_history
    );

END;

$function$;

-- =====================================================
-- ADMINISTRATIVE RPC ACCESS CONTROL
-- =====================================================

REVOKE ALL ON FUNCTION public.admin_set_content_restriction(
    text, uuid, text, text, uuid
)
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_get_content_moderation(
    text, uuid, integer, integer
)
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.admin_set_content_restriction(
    text, uuid, text, text, uuid
)
TO authenticated;

GRANT EXECUTE ON FUNCTION public.admin_get_content_moderation(
    text, uuid, integer, integer
)
TO authenticated;

COMMIT;