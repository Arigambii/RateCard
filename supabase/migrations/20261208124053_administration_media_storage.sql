BEGIN;

-- =====================================================
-- SAFE STORAGE SIZE PARSING
-- =====================================================

CREATE FUNCTION admin.storage_size_bytes(
    p_metadata jsonb
)
RETURNS bigint
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $function$

    SELECT CASE

        WHEN p_metadata ->> 'size' ~ '^[0-9]{1,18}$'

        THEN (p_metadata ->> 'size')::bigint

        ELSE NULL

    END;

$function$;

REVOKE ALL ON FUNCTION
    admin.storage_size_bytes(jsonb)
FROM PUBLIC, anon, authenticated, service_role;

-- =====================================================
-- INTERNAL UNIFIED MEDIA INVENTORY
-- =====================================================

CREATE VIEW admin.media_inventory AS

SELECT

    m.id AS media_id,
    'identity_media'::text AS resource_type,
    'identity-media'::text AS bucket,
    m.identity_id,
    NULL::uuid AS project_id,
    m.media_type::text AS media_type,
    m.storage_path,
    m.alt_text,
    NULL::text AS caption,
    NULL::integer AS sort_order,
    m.created_at,
    m.updated_at

FROM public.identity_media m

UNION ALL

SELECT

    m.id AS media_id,
    'portfolio_media'::text AS resource_type,
    'portfolio-media'::text AS bucket,
    m.identity_id,
    m.project_id,
    'project_asset'::text AS media_type,
    m.storage_path,
    m.alt_text,
    m.caption,
    m.sort_order,
    m.created_at,
    m.updated_at

FROM public.portfolio_media m;

REVOKE ALL ON TABLE admin.media_inventory
FROM PUBLIC, anon, authenticated, service_role;

-- =====================================================
-- PERMISSION-AWARE MEDIA INSPECTION
-- =====================================================

CREATE FUNCTION admin.media_inspection_rows(
    p_resource_type text DEFAULT NULL,
    p_media_id uuid DEFAULT NULL
)
RETURNS TABLE (
    media_id uuid,
    resource_type text,
    bucket text,
    identity_id uuid,
    project_id uuid,
    media_type text,
    storage_path text,
    alt_text text,
    caption text,
    sort_order integer,
    created_at timestamptz,
    updated_at timestamptz,
    identity_kind text,
    identity_name text,
    identity_handle text,
    project_title text,
    storage_record_exists boolean,
    storage_object_id uuid,
    size_bytes bigint,
    mime_type text,
    storage_created_at timestamptz,
    effectively_public boolean,
    directly_restricted boolean,
    identity_restricted boolean,
    project_restricted boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE

    v_profiles boolean;
    v_organisations boolean;
    v_portfolios boolean;
    v_moderation boolean;

BEGIN

    PERFORM admin.require_permission('media.read');

    v_profiles :=
        admin.has_permission('profiles.read');

    v_organisations :=
        admin.has_permission('organisations.read');

    v_portfolios :=
        admin.has_permission('portfolios.read');

    v_moderation :=
        admin.has_permission('moderation.read');

    RETURN QUERY

    SELECT

        m.media_id,
        m.resource_type,
        m.bucket,
        m.identity_id,
        m.project_id,
        m.media_type,
        m.storage_path,
        m.alt_text,
        m.caption,
        m.sort_order,
        m.created_at,
        m.updated_at,

        i.kind::text,

        CASE WHEN
            (i.kind = 'individual' AND v_profiles)
            OR
            (i.kind = 'organisation' AND v_organisations)

        THEN i.display_name
        ELSE NULL
        END,

        CASE WHEN
            (i.kind = 'individual' AND v_profiles)
            OR
            (i.kind = 'organisation' AND v_organisations)

        THEN i.handle::text
        ELSE NULL
        END,

        CASE WHEN v_portfolios
            THEN p.title
            ELSE NULL
        END,

        s.id IS NOT NULL,

        s.id,

        admin.storage_size_bytes(s.metadata),

        s.metadata ->> 'mimetype',

        s.created_at,

        CASE m.resource_type

            WHEN 'identity_media' THEN
                public.is_identity_media_public(
                    m.storage_path
                )

            WHEN 'portfolio_media' THEN
                public.is_portfolio_media_public(
                    m.storage_path
                )

            ELSE false

        END,

        CASE WHEN v_moderation THEN

            admin.is_content_restricted(
                m.resource_type,
                m.media_id
            )

        ELSE NULL END,

        CASE WHEN v_moderation THEN

            admin.is_content_restricted(
                'identity',
                m.identity_id
            )

        ELSE NULL END,

        CASE WHEN v_moderation
                   AND m.project_id IS NOT NULL THEN

            admin.is_content_restricted(
                'portfolio_project',
                m.project_id
            )

        ELSE NULL END

    FROM admin.media_inventory m

    JOIN public.identities i
        ON i.id = m.identity_id

    LEFT JOIN public.portfolio_projects p
        ON p.id = m.project_id

    LEFT JOIN storage.objects s
        ON s.bucket_id = m.bucket
       AND s.name = m.storage_path

    WHERE (
        p_resource_type IS NULL
        OR m.resource_type = p_resource_type
    )

    AND (
        p_media_id IS NULL
        OR m.media_id = p_media_id
    );

END;

$function$;

REVOKE ALL ON FUNCTION
    admin.media_inspection_rows(text,uuid)
FROM PUBLIC, anon, authenticated, service_role;

-- =====================================================
-- GLOBAL MEDIA DIRECTORY
-- =====================================================

CREATE FUNCTION public.admin_list_media(
    p_search text DEFAULT NULL,
    p_resource_type text DEFAULT NULL,
    p_integrity text DEFAULT NULL,
    p_visibility text DEFAULT NULL,
    p_identity_id uuid DEFAULT NULL,
    p_project_id uuid DEFAULT NULL,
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
    v_media jsonb;

BEGIN

    PERFORM admin.require_permission('media.read');

    v_search :=
        lower(btrim(coalesce(p_search, '')));

    IF char_length(v_search) > 200 THEN
        RAISE EXCEPTION 'Search query is too long.'
            USING ERRCODE = '22023';
    END IF;

    IF p_resource_type IS NOT NULL

       AND p_resource_type NOT IN (
           'identity_media',
           'portfolio_media'
       )

    THEN

        RAISE EXCEPTION 'Invalid media resource type.'
            USING ERRCODE = '22023';

    END IF;

    IF p_integrity IS NOT NULL

       AND p_integrity NOT IN (
           'referenced',
           'missing'
       )

    THEN

        RAISE EXCEPTION 'Invalid integrity filter.'
            USING ERRCODE = '22023';

    END IF;

    IF p_visibility IS NOT NULL

       AND p_visibility NOT IN (
           'public',
           'hidden'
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

    WITH filtered AS (

        SELECT *

        FROM admin.media_inspection_rows(
            p_resource_type,
            NULL
        ) m

        WHERE (

            p_identity_id IS NULL

            OR m.identity_id = p_identity_id

        )

        AND (

            p_project_id IS NULL

            OR m.project_id = p_project_id

        )

        AND (

            p_integrity IS NULL

            OR (
                p_integrity = 'referenced'
                AND m.storage_record_exists
            )

            OR (
                p_integrity = 'missing'
                AND NOT m.storage_record_exists
            )

        )

        AND (

            p_visibility IS NULL

            OR (
                p_visibility = 'public'
                AND m.effectively_public
            )

            OR (
                p_visibility = 'hidden'
                AND NOT m.effectively_public
            )

        )

        AND (

            v_search = ''

            OR m.media_id::text = v_search

            OR m.identity_id::text = v_search

            OR m.project_id::text = v_search

            OR strpos(
                lower(m.storage_path),
                v_search
            ) > 0

            OR strpos(
                lower(coalesce(m.identity_name, '')),
                v_search
            ) > 0

            OR strpos(
                lower(coalesce(m.identity_handle, '')),
                v_search
            ) > 0

            OR strpos(
                lower(coalesce(m.project_title, '')),
                v_search
            ) > 0

            OR strpos(
                lower(coalesce(m.caption, '')),
                v_search
            ) > 0

            OR strpos(
                lower(coalesce(m.alt_text, '')),
                v_search
            ) > 0

        )

    ),

    paginated AS (

        SELECT *

        FROM filtered

        ORDER BY
            created_at DESC,
            resource_type,
            media_id DESC

        LIMIT v_limit
        OFFSET v_offset

    )

    SELECT

        (SELECT COUNT(*) FROM filtered),

        (

            SELECT coalesce(

                jsonb_agg(
                    to_jsonb(p)
                    ORDER BY
                        p.created_at DESC,
                        p.resource_type,
                        p.media_id DESC
                ),

                '[]'::jsonb

            )

            FROM paginated p

        )

    INTO v_total, v_media;

    RETURN jsonb_build_object(
        'generated_at', now(),
        'total', v_total,
        'limit', v_limit,
        'offset', v_offset,
        'media', v_media
    );

END;

$function$;

-- =====================================================
-- INDIVIDUAL MEDIA INSPECTION
-- =====================================================

CREATE FUNCTION public.admin_get_media(
    p_resource_type text,
    p_media_id uuid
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

    PERFORM admin.require_permission('media.read');

    IF p_resource_type IS NULL

       OR p_resource_type NOT IN (
           'identity_media',
           'portfolio_media'
       )

       OR p_media_id IS NULL

    THEN

        RAISE EXCEPTION 'Invalid media resource.'
            USING ERRCODE = '22023';

    END IF;

    SELECT to_jsonb(m)

    INTO v_result

    FROM admin.media_inspection_rows(
        p_resource_type,
        p_media_id
    ) m;

    IF v_result IS NULL THEN

        RAISE EXCEPTION 'Media resource not found.'
            USING ERRCODE = 'P0002';

    END IF;

    RETURN v_result;

END;

$function$;

-- =====================================================
-- STORAGE UTILIZATION AND INTEGRITY
-- =====================================================

CREATE FUNCTION public.admin_get_storage_statistics()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE

    v_buckets jsonb;

BEGIN

    PERFORM admin.require_permission('media.read');

    WITH bucket_catalogue AS (

        SELECT bucket

        FROM (

            VALUES
                ('identity-media'::text),
                ('portfolio-media'::text)

        ) b(bucket)

    ),

    media_counts AS (

        SELECT

            m.bucket,

            COUNT(*) AS media_records,

            COUNT(*) FILTER (
                WHERE s.id IS NULL
            ) AS missing_storage_records,

            COUNT(*) FILTER (
                WHERE s.id IS NOT NULL
            ) AS matched_media_records

        FROM admin.media_inventory m

        LEFT JOIN storage.objects s
            ON s.bucket_id = m.bucket
           AND s.name = m.storage_path

        GROUP BY m.bucket

    ),

    object_inventory AS (

        SELECT

            s.bucket_id,
            s.created_at,

            admin.storage_size_bytes(
                s.metadata
            ) AS size_bytes,

            EXISTS (

                SELECT 1

                FROM admin.media_inventory m

                WHERE m.bucket = s.bucket_id
                  AND m.storage_path = s.name

            ) AS referenced

        FROM storage.objects s

        WHERE s.bucket_id IN (
            'identity-media',
            'portfolio-media'
        )

    ),

    object_counts AS (

        SELECT

            bucket_id,

            COUNT(*) AS object_count,

            coalesce(
                SUM(size_bytes),
                0
            ) AS known_size_bytes,

            COUNT(*) FILTER (
                WHERE size_bytes IS NULL
            ) AS unknown_size_objects,

            COUNT(*) FILTER (
                WHERE NOT referenced
            ) AS unreferenced_objects,

            COUNT(*) FILTER (

                WHERE NOT referenced

                AND created_at <
                    now() - interval '24 hours'

            ) AS aged_unreferenced_objects,

            coalesce(

                SUM(size_bytes) FILTER (

                    WHERE NOT referenced

                    AND created_at <
                        now() - interval '24 hours'

                ),

                0

            ) AS aged_unreferenced_known_bytes

        FROM object_inventory

        GROUP BY bucket_id

    ),

    results AS (

        SELECT

            catalogue.bucket,

            b.id IS NOT NULL AS bucket_exists,

            b.public AS is_public,

            b.file_size_limit,

            b.allowed_mime_types,

            coalesce(
                mc.media_records,
                0
            ) AS media_records,

            coalesce(
                mc.matched_media_records,
                0
            ) AS matched_media_records,

            coalesce(
                mc.missing_storage_records,
                0
            ) AS missing_storage_records,

            coalesce(
                oc.object_count,
                0
            ) AS object_count,

            coalesce(
                oc.known_size_bytes,
                0
            ) AS known_size_bytes,

            coalesce(
                oc.unknown_size_objects,
                0
            ) AS unknown_size_objects,

            coalesce(
                oc.unreferenced_objects,
                0
            ) AS unreferenced_objects,

            coalesce(
                oc.aged_unreferenced_objects,
                0
            ) AS aged_unreferenced_objects,

            coalesce(
                oc.aged_unreferenced_known_bytes,
                0
            ) AS aged_unreferenced_known_bytes

        FROM bucket_catalogue catalogue

        LEFT JOIN storage.buckets b
            ON b.id = catalogue.bucket

        LEFT JOIN media_counts mc
            ON mc.bucket = catalogue.bucket

        LEFT JOIN object_counts oc
            ON oc.bucket_id = catalogue.bucket

    )

    SELECT coalesce(

        jsonb_agg(
            to_jsonb(results)
            ORDER BY bucket
        ),

        '[]'::jsonb

    )

    INTO v_buckets

    FROM results;

    RETURN jsonb_build_object(
        'generated_at', now(),
        'unreferenced_grace_hours', 24,
        'buckets', v_buckets
    );

END;

$function$;

-- =====================================================
-- UNREFERENCED STORAGE OBJECT DIRECTORY
-- =====================================================

CREATE FUNCTION public.admin_list_unreferenced_objects(
    p_bucket text DEFAULT NULL,
    p_aged_only boolean DEFAULT true,
    p_search text DEFAULT NULL,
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
    v_objects jsonb;

BEGIN

    PERFORM admin.require_permission('media.read');

    IF p_bucket IS NOT NULL

       AND p_bucket NOT IN (
           'identity-media',
           'portfolio-media'
       )

    THEN

        RAISE EXCEPTION 'Unsupported storage bucket.'
            USING ERRCODE = '22023';

    END IF;

    v_search :=
        lower(btrim(coalesce(p_search, '')));

    IF char_length(v_search) > 200 THEN

        RAISE EXCEPTION 'Search query is too long.'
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

            s.id AS object_id,

            s.bucket_id AS bucket,

            s.name AS storage_path,

            admin.storage_size_bytes(
                s.metadata
            ) AS size_bytes,

            s.metadata ->> 'mimetype'
                AS mime_type,

            s.created_at,
            s.updated_at,

            coalesce(
                s.created_at <
                    now() - interval '24 hours',
                false
            ) AS beyond_grace_period

        FROM storage.objects s

        WHERE s.bucket_id IN (
            'identity-media',
            'portfolio-media'
        )

        AND (
            p_bucket IS NULL
            OR s.bucket_id = p_bucket
        )

        AND (

            NOT coalesce(p_aged_only, true)

            OR s.created_at <
                now() - interval '24 hours'

        )

        AND (

            v_search = ''

            OR s.id::text = v_search

            OR strpos(
                lower(s.name),
                v_search
            ) > 0

        )

        AND NOT EXISTS (

            SELECT 1

            FROM admin.media_inventory m

            WHERE m.bucket = s.bucket_id
              AND m.storage_path = s.name

        )

    ),

    paginated AS (

        SELECT *

        FROM filtered

        ORDER BY
            created_at DESC NULLS LAST,
            object_id DESC

        LIMIT v_limit
        OFFSET v_offset

    )

    SELECT

        (SELECT COUNT(*) FROM filtered),

        (

            SELECT coalesce(

                jsonb_agg(

                    to_jsonb(p)

                    ORDER BY
                        p.created_at DESC NULLS LAST,
                        p.object_id DESC

                ),

                '[]'::jsonb

            )

            FROM paginated p

        )

    INTO v_total, v_objects;

    RETURN jsonb_build_object(
        'generated_at', now(),
        'grace_hours', 24,
        'total', v_total,
        'limit', v_limit,
        'offset', v_offset,
        'objects', v_objects
    );

END;

$function$;

-- =====================================================
-- EXECUTION PRIVILEGES
-- =====================================================

REVOKE ALL ON FUNCTION public.admin_list_media(
    text,text,text,text,uuid,uuid,integer,integer
)
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION
    public.admin_get_media(text,uuid)
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION
    public.admin_get_storage_statistics()
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION
    public.admin_list_unreferenced_objects(
        text,boolean,text,integer,integer
    )
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.admin_list_media(
    text,text,text,text,uuid,uuid,integer,integer
)
TO authenticated;

GRANT EXECUTE ON FUNCTION
    public.admin_get_media(text,uuid)
TO authenticated;

GRANT EXECUTE ON FUNCTION
    public.admin_get_storage_statistics()
TO authenticated;

GRANT EXECUTE ON FUNCTION
    public.admin_list_unreferenced_objects(
        text,boolean,text,integer,integer
    )
TO authenticated;

COMMIT;