BEGIN;

-- =====================================================
-- MODERATION DIRECTORY
-- =====================================================

CREATE FUNCTION public.admin_list_moderation_cases(
    p_search text DEFAULT NULL,
    p_resource_type text DEFAULT NULL,
    p_status text DEFAULT NULL,
    p_target_state text DEFAULT NULL,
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

    v_profiles boolean;
    v_portfolios boolean;
    v_media boolean;
    v_audit boolean;

    v_total bigint;
    v_statistics jsonb;
    v_cases jsonb;

BEGIN

    PERFORM admin.require_permission('moderation.read');

    v_profiles :=
        admin.has_permission('profiles.read');

    v_portfolios :=
        admin.has_permission('portfolios.read');

    v_media :=
        admin.has_permission('media.read');

    v_audit :=
        admin.has_permission('audit.read');

    v_search := lower(btrim(coalesce(p_search, '')));

    IF char_length(v_search) > 200 THEN
        RAISE EXCEPTION 'Search query is too long.'
            USING ERRCODE = '22023';
    END IF;

    IF p_resource_type IS NOT NULL

       AND p_resource_type NOT IN (
           'identity',
           'portfolio_project',
           'identity_media',
           'portfolio_media'
       )

    THEN

        RAISE EXCEPTION 'Invalid moderation resource.'
            USING ERRCODE = '22023';

    END IF;

    IF p_status IS NOT NULL

       AND p_status NOT IN (
           'active',
           'restored'
       )

    THEN

        RAISE EXCEPTION 'Invalid moderation status.'
            USING ERRCODE = '22023';

    END IF;

    IF p_target_state IS NOT NULL

       AND p_target_state NOT IN (
           'existing',
           'missing'
       )

    THEN

        RAISE EXCEPTION 'Invalid target state.'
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

    WITH permitted AS (

        SELECT

            cr.*,

            CASE cr.resource_type

                WHEN 'identity'
                    THEN v_profiles

                WHEN 'portfolio_project'
                    THEN v_portfolios

                WHEN 'identity_media'
                    THEN v_media

                WHEN 'portfolio_media'
                    THEN v_media

                ELSE false

            END AS can_read_resource

        FROM admin.content_restrictions cr

        WHERE v_audit

        OR (
            cr.resource_type = 'identity'
            AND v_profiles
        )

        OR (
            cr.resource_type = 'portfolio_project'
            AND v_portfolios
        )

        OR (
            cr.resource_type IN (
                'identity_media',
                'portfolio_media'
            )
            AND v_media
        )

    ),

    enriched AS (

        SELECT

            cr.id,
            cr.resource_type,
            cr.resource_id,
            cr.reason,
            cr.restricted_by,
            cr.restricted_at,
            cr.restored_by,
            cr.restored_at,
            cr.restoration_reason,
            cr.can_read_resource,

            actor_auth.email AS restricted_by_email,

            restorer_auth.email AS restored_by_email,

            CASE

                WHEN cr.restored_at IS NULL
                    THEN 'active'

                ELSE 'restored'

            END AS restriction_status,

            CASE cr.resource_type

                WHEN 'identity'
                    THEN i.id IS NOT NULL

                WHEN 'portfolio_project'
                    THEN pp.id IS NOT NULL

                WHEN 'identity_media'
                    THEN im.id IS NOT NULL

                WHEN 'portfolio_media'
                    THEN pm.id IS NOT NULL

                ELSE false

            END AS target_exists,

            CASE

                WHEN NOT cr.can_read_resource
                    THEN NULL

                WHEN cr.resource_type = 'identity'
                    THEN i.display_name

                WHEN cr.resource_type = 'portfolio_project'
                    THEN pp.title

                WHEN cr.resource_type = 'identity_media'
                    THEN im.media_type::text

                WHEN cr.resource_type = 'portfolio_media'
                    THEN 'Portfolio media'

                ELSE NULL

            END AS resource_label,

            CASE WHEN v_profiles THEN

                creator.id

            ELSE NULL END AS creator_identity_id,

            CASE WHEN v_profiles THEN

                creator.handle::text

            ELSE NULL END AS creator_handle,

            CASE WHEN v_profiles THEN

                creator.display_name

            ELSE NULL END AS creator_name

        FROM permitted cr

        LEFT JOIN public.identities i

            ON cr.resource_type = 'identity'
            AND i.id = cr.resource_id

        LEFT JOIN public.portfolio_projects pp

            ON cr.resource_type = 'portfolio_project'
            AND pp.id = cr.resource_id

        LEFT JOIN public.identity_media im

            ON cr.resource_type = 'identity_media'
            AND im.id = cr.resource_id

        LEFT JOIN public.portfolio_media pm

            ON cr.resource_type = 'portfolio_media'
            AND pm.id = cr.resource_id

        LEFT JOIN public.identities creator

            ON creator.id = coalesce(
                i.id,
                pp.identity_id,
                im.identity_id,
                pm.identity_id
            )

        LEFT JOIN public.users actor

            ON actor.id = cr.restricted_by

        LEFT JOIN auth.users actor_auth

            ON actor_auth.id = actor.auth_subject

        LEFT JOIN public.users restorer

            ON restorer.id = cr.restored_by

        LEFT JOIN auth.users restorer_auth

            ON restorer_auth.id = restorer.auth_subject

    ),

    filtered AS (

        SELECT *

        FROM enriched

        WHERE (

            p_resource_type IS NULL

            OR resource_type = p_resource_type

        )

        AND (

            p_status IS NULL

            OR restriction_status = p_status

        )

        AND (

            p_target_state IS NULL

            OR (
                p_target_state = 'existing'
                AND target_exists
            )

            OR (
                p_target_state = 'missing'
                AND NOT target_exists
            )

        )

        AND (

            v_search = ''

            OR id::text = v_search

            OR resource_id::text = v_search

            OR strpos(
                lower(coalesce(resource_label, '')),
                v_search
            ) > 0

            OR strpos(
                lower(coalesce(creator_handle, '')),
                v_search
            ) > 0

            OR strpos(
                lower(coalesce(creator_name, '')),
                v_search
            ) > 0

            OR strpos(
                lower(coalesce(restricted_by_email, '')),
                v_search
            ) > 0

            OR strpos(
                lower(coalesce(restored_by_email, '')),
                v_search
            ) > 0

            OR strpos(
                lower(reason),
                v_search
            ) > 0

            OR strpos(
                lower(coalesce(restoration_reason, '')),
                v_search
            ) > 0

        )

    ),

    paginated AS (

        SELECT *

        FROM filtered

        ORDER BY restricted_at DESC, id DESC

        LIMIT v_limit
        OFFSET v_offset

    )

    SELECT

        (SELECT COUNT(*) FROM filtered),

        (

            SELECT jsonb_build_object(

                'total', COUNT(*),

                'active', COUNT(*) FILTER (
                    WHERE restriction_status = 'active'
                ),

                'restored', COUNT(*) FILTER (
                    WHERE restriction_status = 'restored'
                ),

                'missing_targets', COUNT(*) FILTER (
                    WHERE NOT target_exists
                ),

                'active_missing_targets', COUNT(*) FILTER (
                    WHERE NOT target_exists
                      AND restriction_status = 'active'
                ),

                'restricted_last_7_days', COUNT(*) FILTER (
                    WHERE restricted_at >=
                        now() - interval '7 days'
                )

            )

            FROM enriched

        ),

        (

            SELECT coalesce(

                jsonb_agg(

                    to_jsonb(paginated)

                    ORDER BY restricted_at DESC, id DESC

                ),

                '[]'::jsonb

            )

            FROM paginated

        )

    INTO v_total, v_statistics, v_cases;

    RETURN jsonb_build_object(

        'generated_at', now(),

        'total', v_total,

        'limit', v_limit,

        'offset', v_offset,

        'statistics', v_statistics,

        'cases', v_cases

    );

END;

$function$;

-- =====================================================
-- DIRECTORY INDEXES
-- =====================================================

CREATE INDEX content_restrictions_directory_idx

ON admin.content_restrictions (
    restricted_at DESC,
    id DESC
);

CREATE INDEX content_restrictions_active_directory_idx

ON admin.content_restrictions (
    restricted_at DESC,
    id DESC
)

WHERE restored_at IS NULL;

-- =====================================================
-- RPC PERMISSIONS
-- =====================================================

REVOKE ALL ON FUNCTION public.admin_list_moderation_cases(
    text, text, text, text, integer, integer
)
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.admin_list_moderation_cases(
    text, text, text, text, integer, integer
)
TO authenticated;

COMMIT;