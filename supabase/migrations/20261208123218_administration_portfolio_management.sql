BEGIN;

-- =====================================================
-- INTERNAL PUBLIC VISIBILITY EVALUATION
-- =====================================================

CREATE FUNCTION admin.is_portfolio_effectively_public(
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
          AND p.status = 'published'

          AND public.is_identity_public(
              p.identity_id
          )

          AND NOT admin.is_content_restricted(
              'portfolio_project',
              p.id
          )
    );

$function$;

REVOKE ALL ON FUNCTION
    admin.is_portfolio_effectively_public(uuid)
FROM PUBLIC, anon, authenticated, service_role;

-- =====================================================
-- GLOBAL PORTFOLIO DIRECTORY
-- =====================================================

CREATE FUNCTION public.admin_list_portfolios(
    p_search text DEFAULT NULL,
    p_status text DEFAULT NULL,
    p_identity_kind text DEFAULT NULL,
    p_featured boolean DEFAULT NULL,
    p_visibility text DEFAULT NULL,
    p_identity_id uuid DEFAULT NULL,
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
    v_organisations boolean;
    v_media boolean;
    v_moderation boolean;

    v_total bigint;
    v_projects jsonb;

BEGIN

    PERFORM admin.require_permission(
        'portfolios.read'
    );

    v_profiles :=
        admin.has_permission('profiles.read');

    v_organisations :=
        admin.has_permission('organisations.read');

    v_media :=
        admin.has_permission('media.read');

    v_moderation :=
        admin.has_permission('moderation.read');

    v_search :=
        lower(btrim(coalesce(p_search, '')));

    IF char_length(v_search) > 200 THEN
        RAISE EXCEPTION 'Search query is too long.'
            USING ERRCODE = '22023';
    END IF;

    IF p_status IS NOT NULL
       AND p_status NOT IN (
           'draft', 'published', 'archived'
       )
    THEN
        RAISE EXCEPTION 'Invalid project status.'
            USING ERRCODE = '22023';
    END IF;

    IF p_identity_kind IS NOT NULL
       AND p_identity_kind NOT IN (
           'individual', 'organisation'
       )
    THEN
        RAISE EXCEPTION 'Invalid identity type.'
            USING ERRCODE = '22023';
    END IF;

    IF p_visibility IS NOT NULL
       AND p_visibility NOT IN (
           'public', 'hidden'
       )
    THEN
        RAISE EXCEPTION 'Invalid visibility filter.'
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

    WITH enriched AS (

        SELECT

            p.id AS project_id,
            p.identity_id,
            p.title,
            p.client_name,
            p.status::text AS project_status,
            p.featured,
            p.version,
            p.start_date,
            p.end_date,
            p.created_at,
            p.updated_at,
            p.published_at,

            i.kind::text AS identity_kind,

            CASE WHEN (
                i.kind = 'individual' AND v_profiles
            ) OR (
                i.kind = 'organisation'
                AND v_organisations
            )
            THEN i.display_name
            ELSE NULL
            END AS identity_name,

            CASE WHEN (
                i.kind = 'individual' AND v_profiles
            ) OR (
                i.kind = 'organisation'
                AND v_organisations
            )
            THEN i.handle::text
            ELSE NULL
            END AS identity_handle,

            admin.is_portfolio_effectively_public(
                p.id
            ) AS effectively_public,

            CASE WHEN v_moderation THEN

                admin.is_content_restricted(
                    'portfolio_project',
                    p.id
                )

            ELSE NULL END AS directly_restricted,

            CASE WHEN v_moderation THEN

                admin.is_content_restricted(
                    'identity',
                    p.identity_id
                )

            ELSE NULL END AS parent_restricted

        FROM public.portfolio_projects p

        JOIN public.identities i
            ON i.id = p.identity_id

        WHERE (
            p_status IS NULL
            OR p.status::text = p_status
        )

        AND (
            p_identity_kind IS NULL
            OR i.kind::text = p_identity_kind
        )

        AND (
            p_featured IS NULL
            OR p.featured = p_featured
        )

        AND (
            p_identity_id IS NULL
            OR p.identity_id = p_identity_id
        )

    ),

    filtered AS (

        SELECT *

        FROM enriched

        WHERE (

            p_visibility IS NULL

            OR (
                p_visibility = 'public'
                AND effectively_public
            )

            OR (
                p_visibility = 'hidden'
                AND NOT effectively_public
            )

        )

        AND (

            v_search = ''

            OR project_id::text = v_search

            OR identity_id::text = v_search

            OR strpos(
                lower(coalesce(title, '')),
                v_search
            ) > 0

            OR strpos(
                lower(coalesce(client_name, '')),
                v_search
            ) > 0

            OR strpos(
                lower(coalesce(identity_name, '')),
                v_search
            ) > 0

            OR strpos(
                lower(coalesce(identity_handle, '')),
                v_search
            ) > 0

        )

    ),

    paginated AS (

        SELECT *

        FROM filtered

        ORDER BY created_at DESC, project_id DESC

        LIMIT v_limit
        OFFSET v_offset

    ),

    final_rows AS (

        SELECT

            p.*,

            CASE WHEN v_media THEN (

                SELECT COUNT(*)

                FROM public.portfolio_media m

                WHERE m.project_id = p.project_id

            ) ELSE NULL END AS media_count

        FROM paginated p

    )

    SELECT

        (SELECT COUNT(*) FROM filtered),

        (

            SELECT coalesce(

                jsonb_agg(
                    to_jsonb(f)
                    ORDER BY f.created_at DESC,
                             f.project_id DESC
                ),

                '[]'::jsonb

            )

            FROM final_rows f

        )

    INTO v_total, v_projects;

    RETURN jsonb_build_object(
        'generated_at', now(),
        'total', v_total,
        'limit', v_limit,
        'offset', v_offset,
        'projects', v_projects
    );

END;

$function$;

-- =====================================================
-- INDIVIDUAL PORTFOLIO INSPECTION
-- =====================================================

CREATE FUNCTION public.admin_get_portfolio(
    p_project_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE
    v_result jsonb;

    v_profiles boolean;
    v_organisations boolean;
    v_media boolean;
    v_moderation boolean;

BEGIN

    PERFORM admin.require_permission(
        'portfolios.read'
    );

    v_profiles :=
        admin.has_permission('profiles.read');

    v_organisations :=
        admin.has_permission('organisations.read');

    v_media :=
        admin.has_permission('media.read');

    v_moderation :=
        admin.has_permission('moderation.read');

    SELECT jsonb_build_object(

        'project', jsonb_build_object(

            'id', p.id,
            'identity_id', p.identity_id,
            'title', p.title,
            'description', p.description,
            'client_name', p.client_name,
            'project_url', p.project_url,
            'start_date', p.start_date,
            'end_date', p.end_date,
            'status', p.status,
            'featured', p.featured,
            'sort_order', p.sort_order,
            'version', p.version,
            'created_at', p.created_at,
            'updated_at', p.updated_at,
            'published_at', p.published_at

        ),

        'identity_kind', i.kind,

        'identity',

        CASE WHEN (
            i.kind = 'individual' AND v_profiles
        ) OR (
            i.kind = 'organisation'
            AND v_organisations
        )

        THEN jsonb_build_object(

            'id', i.id,
            'handle', i.handle,
            'display_name', i.display_name,
            'kind', i.kind,
            'status', i.status,
            'audience', i.audience

        )

        ELSE NULL END,

        'visibility', jsonb_build_object(

            'effectively_public',

                admin.is_portfolio_effectively_public(
                    p.id
                ),

            'project_published',

                p.status = 'published',

            'identity_publicly_eligible',

                public.is_identity_public(
                    p.identity_id
                ),

            'organisation_visibility_supported',

                false,

            'directly_restricted',

                CASE WHEN v_moderation THEN

                    admin.is_content_restricted(
                        'portfolio_project',
                        p.id
                    )

                ELSE NULL END,

            'parent_restricted',

                CASE WHEN v_moderation THEN

                    admin.is_content_restricted(
                        'identity',
                        p.identity_id
                    )

                ELSE NULL END

        ),

        'media',

        CASE WHEN v_media THEN (

            SELECT jsonb_build_object(

                'total', COUNT(*),

                'missing_storage_records',

                    COUNT(*) FILTER (
                        WHERE s.id IS NULL
                    ),

                'publicly_eligible',

                    COUNT(*) FILTER (

                        WHERE public.is_portfolio_media_public(
                            m.storage_path
                        )

                    )

            )

            FROM public.portfolio_media m

            LEFT JOIN storage.objects s

                ON s.bucket_id = 'portfolio-media'
                AND s.name = m.storage_path

            WHERE m.project_id = p.id

        )

        ELSE NULL END

    )

    INTO v_result

    FROM public.portfolio_projects p

    JOIN public.identities i
        ON i.id = p.identity_id

    WHERE p.id = p_project_id;

    IF v_result IS NULL THEN

        RAISE EXCEPTION 'Portfolio project not found.'
            USING ERRCODE = 'P0002';

    END IF;

    RETURN v_result;

END;

$function$;

-- =====================================================
-- PORTFOLIO STATISTICS
-- =====================================================

CREATE FUNCTION public.admin_get_portfolio_statistics()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE
    v_result jsonb;
    v_moderation boolean;

BEGIN

    PERFORM admin.require_permission(
        'portfolios.read'
    );

    v_moderation :=
        admin.has_permission('moderation.read');

    SELECT jsonb_build_object(

        'generated_at', now(),

        'total', COUNT(*),

        'published', COUNT(*) FILTER (
            WHERE p.status = 'published'
        ),

        'draft', COUNT(*) FILTER (
            WHERE p.status = 'draft'
        ),

        'archived', COUNT(*) FILTER (
            WHERE p.status = 'archived'
        ),

        'featured', COUNT(*) FILTER (
            WHERE p.featured
        ),

        'individual_projects', COUNT(*) FILTER (
            WHERE i.kind = 'individual'
        ),

        'organisation_projects', COUNT(*) FILTER (
            WHERE i.kind = 'organisation'
        ),

        'effectively_public', COUNT(*) FILTER (

            WHERE admin.is_portfolio_effectively_public(
                p.id
            )

        ),

        'published_but_hidden', COUNT(*) FILTER (

            WHERE p.status = 'published'

            AND NOT admin.is_portfolio_effectively_public(
                p.id
            )

        ),

        'directly_restricted',

            CASE WHEN v_moderation THEN

                COUNT(*) FILTER (

                    WHERE admin.is_content_restricted(
                        'portfolio_project',
                        p.id
                    )

                )

            ELSE NULL END,

        'parent_restricted',

            CASE WHEN v_moderation THEN

                COUNT(*) FILTER (

                    WHERE admin.is_content_restricted(
                        'identity',
                        p.identity_id
                    )

                )

            ELSE NULL END

    )

    INTO v_result

    FROM public.portfolio_projects p

    JOIN public.identities i
        ON i.id = p.identity_id;

    RETURN v_result;

END;

$function$;

-- =====================================================
-- PAGINATED PROJECT MEDIA INSPECTION
-- =====================================================

CREATE FUNCTION public.admin_list_portfolio_media(
    p_project_id uuid,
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

    v_limit integer;
    v_offset integer;
    v_total bigint;
    v_media jsonb;
    v_moderation boolean;

BEGIN

    PERFORM admin.require_permission(
        'portfolios.read'
    );

    PERFORM admin.require_permission(
        'media.read'
    );

    v_moderation :=
        admin.has_permission('moderation.read');

    IF NOT EXISTS (

        SELECT 1
        FROM public.portfolio_projects
        WHERE id = p_project_id

    ) THEN

        RAISE EXCEPTION 'Portfolio project not found.'
            USING ERRCODE = 'P0002';

    END IF;

    v_limit := greatest(
        1,
        least(coalesce(p_limit, 25), 100)
    );

    v_offset := greatest(
        0,
        least(coalesce(p_offset, 0), 1000000)
    );

    SELECT COUNT(*)

    INTO v_total

    FROM public.portfolio_media

    WHERE project_id = p_project_id;

    SELECT coalesce(

        jsonb_agg(
            to_jsonb(items)
            ORDER BY sort_order, id
        ),

        '[]'::jsonb

    )

    INTO v_media

    FROM (

        SELECT

            m.id,
            m.project_id,
            m.identity_id,

            'portfolio-media'::text AS bucket,

            m.storage_path,
            m.alt_text,
            m.caption,
            m.sort_order,
            m.created_at,
            m.updated_at,

            s.id IS NOT NULL
                AS storage_record_exists,

            public.is_portfolio_media_public(
                m.storage_path
            ) AS effectively_public,

            CASE WHEN v_moderation THEN

                admin.is_content_restricted(
                    'portfolio_media',
                    m.id
                )

            ELSE NULL END AS directly_restricted

        FROM public.portfolio_media m

        LEFT JOIN storage.objects s

            ON s.bucket_id = 'portfolio-media'
            AND s.name = m.storage_path

        WHERE m.project_id = p_project_id

        ORDER BY m.sort_order, m.id

        LIMIT v_limit
        OFFSET v_offset

    ) items;

    RETURN jsonb_build_object(
        'project_id', p_project_id,
        'total', v_total,
        'limit', v_limit,
        'offset', v_offset,
        'media', v_media
    );

END;

$function$;

-- =====================================================
-- QUERY INDEXES
-- =====================================================

CREATE INDEX IF NOT EXISTS
    portfolio_admin_directory_idx

ON public.portfolio_projects (
    created_at DESC,
    id DESC
);

CREATE INDEX IF NOT EXISTS
    portfolio_admin_status_idx

ON public.portfolio_projects (
    status,
    created_at DESC,
    id DESC
);

CREATE INDEX IF NOT EXISTS
    portfolio_admin_media_order_idx

ON public.portfolio_media (
    project_id,
    sort_order,
    id
);

-- =====================================================
-- RPC PRIVILEGES
-- =====================================================

REVOKE ALL ON FUNCTION public.admin_list_portfolios(
    text, text, text, boolean,
    text, uuid, integer, integer
)
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION
    public.admin_get_portfolio(uuid)
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION
    public.admin_get_portfolio_statistics()
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION
    public.admin_list_portfolio_media(uuid,integer,integer)
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.admin_list_portfolios(
    text, text, text, boolean,
    text, uuid, integer, integer
)
TO authenticated;

GRANT EXECUTE ON FUNCTION
    public.admin_get_portfolio(uuid)
TO authenticated;

GRANT EXECUTE ON FUNCTION
    public.admin_get_portfolio_statistics()
TO authenticated;

GRANT EXECUTE ON FUNCTION
    public.admin_list_portfolio_media(uuid,integer,integer)
TO authenticated;

COMMIT;