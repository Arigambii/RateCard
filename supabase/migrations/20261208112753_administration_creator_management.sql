BEGIN;

-- =====================================================
-- CREATOR DIRECTORY
-- =====================================================

CREATE FUNCTION public.admin_list_creators(
    p_search text DEFAULT NULL,
    p_status text DEFAULT NULL,
    p_audience text DEFAULT NULL,
    p_account_status text DEFAULT NULL,
    p_category_id uuid DEFAULT NULL,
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
    v_creators jsonb;
    v_can_read_users boolean;
    v_can_read_portfolios boolean;
    v_can_read_media boolean;

BEGIN

    PERFORM admin.require_permission('profiles.read');

    v_can_read_users :=
        admin.has_permission('users.read');

    v_can_read_portfolios :=
        admin.has_permission('portfolios.read');

    v_can_read_media :=
        admin.has_permission('media.read');

    v_search := lower(btrim(coalesce(p_search, '')));

    IF char_length(v_search) > 200 THEN
        RAISE EXCEPTION 'Search query is too long.'
            USING ERRCODE = '22023';
    END IF;

    IF p_status IS NOT NULL
       AND p_status NOT IN (
           'draft',
           'published',
           'archived'
       ) THEN

        RAISE EXCEPTION 'Invalid profile status.'
            USING ERRCODE = '22023';

    END IF;

    IF p_audience IS NOT NULL
       AND p_audience NOT IN (
           'public',
           'connections',
           'private'
       ) THEN

        RAISE EXCEPTION 'Invalid profile audience.'
            USING ERRCODE = '22023';

    END IF;

    IF p_account_status IS NOT NULL
       AND p_account_status NOT IN (
           'active',
           'suspended',
           'deactivated'
       ) THEN

        RAISE EXCEPTION 'Invalid account status.'
            USING ERRCODE = '22023';

    END IF;

    IF p_account_status IS NOT NULL
       AND NOT v_can_read_users THEN

        RAISE EXCEPTION 'Account filtering is not permitted.'
            USING ERRCODE = '42501';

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

            i.id AS identity_id,
            i.handle::text AS handle,
            i.display_name,
            i.status::text AS profile_status,
            i.audience::text AS audience,
            i.version,
            i.created_at,
            i.updated_at,

            p.headline,
            p.city,
            p.country_code,
            p.availability,

            CASE WHEN v_can_read_users
                THEN u.id
                ELSE NULL
            END AS user_id,

            CASE WHEN v_can_read_users
                THEN a.email
                ELSE NULL
            END AS email,

            CASE WHEN v_can_read_users
                THEN u.status::text
                ELSE NULL
            END AS account_status

        FROM public.identities i

        JOIN public.individual_profiles p
            ON p.identity_id = i.id

        JOIN public.users u
            ON u.id = p.user_id

        LEFT JOIN auth.users a
            ON a.id = u.auth_subject

        WHERE i.kind = 'individual'

        AND (
            p_status IS NULL
            OR i.status::text = p_status
        )

        AND (
            p_audience IS NULL
            OR i.audience::text = p_audience
        )

        AND (
            p_account_status IS NULL
            OR u.status::text = p_account_status
        )

        AND (
            p_category_id IS NULL
            OR EXISTS (

                SELECT 1

                FROM public.identity_categories ic

                WHERE ic.identity_id = i.id
                  AND ic.category_id = p_category_id

            )
        )

        AND (

            v_search = ''

            OR strpos(
                lower(coalesce(i.display_name, '')),
                v_search
            ) > 0

            OR strpos(
                lower(i.handle::text),
                v_search
            ) > 0

            OR strpos(
                lower(coalesce(p.headline, '')),
                v_search
            ) > 0

            OR strpos(
                lower(coalesce(p.city, '')),
                v_search
            ) > 0

            OR (
                v_can_read_users
                AND strpos(
                    lower(coalesce(a.email, '')),
                    v_search
                ) > 0
            )

            OR i.id::text = v_search

            OR (
                v_can_read_users
                AND u.id::text = v_search
            )

        )

    ),

    paginated AS (

        SELECT *

        FROM filtered

        ORDER BY created_at DESC, identity_id DESC

        LIMIT v_limit
        OFFSET v_offset

    ),

    enriched AS (

        SELECT

            paginated.*,

            (
                SELECT COUNT(*)

                FROM public.identity_categories ic

                WHERE ic.identity_id =
                    paginated.identity_id

            ) AS category_count,

            CASE WHEN v_can_read_portfolios THEN (

                SELECT COUNT(*)

                FROM public.portfolio_projects pp

                WHERE pp.identity_id =
                    paginated.identity_id

            ) ELSE NULL END AS portfolio_count,

            CASE WHEN v_can_read_media THEN (

                SELECT COUNT(*)

                FROM public.identity_media im

                WHERE im.identity_id =
                    paginated.identity_id

            ) ELSE NULL END AS profile_media_count

        FROM paginated

    )

    SELECT

        (SELECT COUNT(*) FROM filtered),

        (
            SELECT coalesce(
                jsonb_agg(
                    to_jsonb(enriched)
                    ORDER BY created_at DESC,
                             identity_id DESC
                ),
                '[]'::jsonb
            )

            FROM enriched
        )

    INTO v_total, v_creators;

    RETURN jsonb_build_object(
        'generated_at', now(),
        'total', v_total,
        'limit', v_limit,
        'offset', v_offset,
        'creators', v_creators
    );

END;

$function$;

-- =====================================================
-- CREATOR PROFILE INSPECTION
-- =====================================================

CREATE FUNCTION public.admin_get_creator(
    p_identity_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE

    v_result jsonb;

    v_can_read_users boolean;
    v_can_read_portfolios boolean;
    v_can_read_media boolean;

BEGIN

    PERFORM admin.require_permission('profiles.read');

    v_can_read_users :=
        admin.has_permission('users.read');

    v_can_read_portfolios :=
        admin.has_permission('portfolios.read');

    v_can_read_media :=
        admin.has_permission('media.read');

    SELECT jsonb_build_object(

        'identity', jsonb_build_object(

            'id', i.id,
            'handle', i.handle,
            'display_name', i.display_name,
            'bio', i.bio,
            'kind', i.kind,
            'status', i.status,
            'audience', i.audience,
            'version', i.version,
            'created_at', i.created_at,
            'updated_at', i.updated_at

        ),

        'profile', jsonb_build_object(

            'headline', p.headline,
            'city', p.city,
            'country_code', p.country_code,
            'availability', p.availability,
            'created_at', p.created_at,
            'updated_at', p.updated_at

        ),

        'owner',

        CASE WHEN v_can_read_users THEN

            jsonb_build_object(
                'user_id', u.id,
                'auth_subject', u.auth_subject,
                'email', a.email,
                'status', u.status,
                'created_at', u.created_at,
                'last_sign_in_at', a.last_sign_in_at
            )

        ELSE NULL END,

        'categories', (

            SELECT coalesce(

                jsonb_agg(
                    jsonb_build_object(
                        'id', c.id,
                        'name', c.name,
                        'kind', c.kind,
                        'active', c.active
                    )
                    ORDER BY c.kind, c.name
                ),

                '[]'::jsonb
            )

            FROM public.identity_categories ic

            JOIN public.categories c
                ON c.id = ic.category_id

            WHERE ic.identity_id = i.id

        ),

        'portfolio',

        CASE WHEN v_can_read_portfolios THEN

            jsonb_build_object(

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
                ),

                'projects', (

                    SELECT coalesce(

                        jsonb_agg(
                            to_jsonb(projects)
                            ORDER BY sort_order, id
                        ),

                        '[]'::jsonb
                    )

                    FROM (

                        SELECT

                            pp.id,
                            pp.title,
                            pp.status,
                            pp.featured,
                            pp.sort_order,
                            pp.version,
                            pp.created_at,
                            pp.updated_at,
                            pp.published_at,

                            CASE WHEN v_can_read_media THEN (

                                SELECT COUNT(*)

                                FROM public.portfolio_media pm

                                WHERE pm.project_id = pp.id

                            ) ELSE NULL END AS media_count

                        FROM public.portfolio_projects pp

                        WHERE pp.identity_id = i.id

                        ORDER BY pp.sort_order, pp.id

                        LIMIT 50

                    ) projects

                )

            )

        ELSE NULL END,

        'media',

        CASE WHEN v_can_read_media THEN

            jsonb_build_object(

                'profile_media_count', (

                    SELECT COUNT(*)

                    FROM public.identity_media im

                    WHERE im.identity_id = i.id

                ),

                'portfolio_media_count', (

                    SELECT COUNT(*)

                    FROM public.portfolio_media pm

                    WHERE pm.identity_id = i.id

                ),

                'profile_media', (

                    SELECT coalesce(

                        jsonb_agg(
                            jsonb_build_object(

                                'id', im.id,
                                'media_type', im.media_type,
                                'storage_path', im.storage_path,
                                'alt_text', im.alt_text,
                                'created_at', im.created_at,
                                'updated_at', im.updated_at,

                                'storage_record_exists', EXISTS (

                                    SELECT 1

                                    FROM storage.objects s

                                    WHERE s.bucket_id =
                                        'identity-media'

                                    AND s.name =
                                        im.storage_path

                                )

                            )
                            ORDER BY im.media_type
                        ),

                        '[]'::jsonb
                    )

                    FROM public.identity_media im

                    WHERE im.identity_id = i.id

                )

            )

        ELSE NULL END

    )

    INTO v_result

    FROM public.identities i

    JOIN public.individual_profiles p
        ON p.identity_id = i.id

    JOIN public.users u
        ON u.id = p.user_id

    LEFT JOIN auth.users a
        ON a.id = u.auth_subject

    WHERE i.id = p_identity_id
      AND i.kind = 'individual';

    IF v_result IS NULL THEN

        RAISE EXCEPTION 'Creator identity not found.'
            USING ERRCODE = 'P0002';

    END IF;

    RETURN v_result;

END;

$function$;

-- =====================================================
-- CREATOR STATISTICS AND FILTER OPTIONS
-- =====================================================

CREATE FUNCTION public.admin_get_creator_filters()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

BEGIN

    PERFORM admin.require_permission('profiles.read');

    RETURN jsonb_build_object(

        'generated_at', now(),

        'statistics', (

            SELECT jsonb_build_object(

                'total', COUNT(*),

                'published', COUNT(*) FILTER (
                    WHERE i.status = 'published'
                ),

                'draft', COUNT(*) FILTER (
                    WHERE i.status = 'draft'
                ),

                'archived', COUNT(*) FILTER (
                    WHERE i.status = 'archived'
                ),

                'public', COUNT(*) FILTER (
                    WHERE i.audience = 'public'
                ),

                'connections', COUNT(*) FILTER (
                    WHERE i.audience = 'connections'
                ),

                'private', COUNT(*) FILTER (
                    WHERE i.audience = 'private'
                )

            )

            FROM public.identities i

            JOIN public.individual_profiles p
                ON p.identity_id = i.id

            WHERE i.kind = 'individual'

        ),

        'categories', (

            SELECT coalesce(

                jsonb_agg(
                    jsonb_build_object(
                        'id', c.id,
                        'kind', c.kind,
                        'name', c.name,
                        'active', c.active
                    )
                    ORDER BY c.kind, c.name
                ),

                '[]'::jsonb
            )

            FROM public.categories c

        )

    );

END;

$function$;

-- =====================================================
-- RPC EXECUTION PERMISSIONS
-- =====================================================

REVOKE ALL ON FUNCTION public.admin_list_creators(
    text, text, text, text, uuid, integer, integer
)
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_get_creator(uuid)
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_get_creator_filters()
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.admin_list_creators(
    text, text, text, text, uuid, integer, integer
)
TO authenticated;

GRANT EXECUTE ON FUNCTION public.admin_get_creator(uuid)
TO authenticated;

GRANT EXECUTE ON FUNCTION public.admin_get_creator_filters()
TO authenticated;

COMMIT;