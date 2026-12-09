BEGIN;

-- =====================================================
-- ORGANISATION DIRECTORY
-- =====================================================

CREATE FUNCTION public.admin_list_organisations(
    p_search text DEFAULT NULL,
    p_status text DEFAULT NULL,
    p_audience text DEFAULT NULL,
    p_ownership text DEFAULT NULL,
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
    v_results jsonb;

    v_can_read_users boolean;
    v_can_read_portfolios boolean;
    v_can_read_media boolean;

BEGIN

    PERFORM admin.require_permission(
        'organisations.read'
    );

    v_can_read_users :=
        admin.has_permission('users.read');

    v_can_read_portfolios :=
        admin.has_permission('portfolios.read');

    v_can_read_media :=
        admin.has_permission('media.read');

    v_search :=
        lower(btrim(coalesce(p_search, '')));

    IF char_length(v_search) > 200 THEN

        RAISE EXCEPTION 'Search query is too long.'
            USING ERRCODE = '22023';

    END IF;

    IF p_status IS NOT NULL

       AND p_status NOT IN (
           'draft',
           'published',
           'archived'
       )

    THEN

        RAISE EXCEPTION 'Invalid organisation status.'
            USING ERRCODE = '22023';

    END IF;

    IF p_audience IS NOT NULL

       AND p_audience NOT IN (
           'public',
           'connections',
           'private'
       )

    THEN

        RAISE EXCEPTION 'Invalid organisation audience.'
            USING ERRCODE = '22023';

    END IF;

    IF p_ownership IS NOT NULL

       AND p_ownership NOT IN (
           'healthy',
           'missing_owner'
       )

    THEN

        RAISE EXCEPTION 'Invalid ownership filter.'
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

            i.id AS identity_id,
            i.handle::text AS handle,
            i.display_name,
            i.status::text AS identity_status,
            i.audience::text AS audience,
            i.version,
            i.created_at,
            i.updated_at,

            o.legal_name,
            o.website,
            o.country_code,

            (

                SELECT COUNT(*)

                FROM public.organisation_members om

                WHERE om.organisation_id = i.id
                  AND om.status = 'active'

            ) AS active_members,

            (

                SELECT COUNT(*)

                FROM public.organisation_members om

                WHERE om.organisation_id = i.id
                  AND om.status = 'pending'

            ) AS pending_members,

            (

                SELECT COUNT(*)

                FROM public.organisation_members om

                JOIN public.users u
                    ON u.id = om.user_id

                WHERE om.organisation_id = i.id

                  AND om.role = 'owner'
                  AND om.status = 'active'
                  AND u.status = 'active'

            ) AS eligible_owners,

            CASE WHEN v_can_read_portfolios THEN (

                SELECT COUNT(*)

                FROM public.portfolio_projects p

                WHERE p.identity_id = i.id

            ) ELSE NULL END AS portfolio_count,

            CASE WHEN v_can_read_media THEN (

                SELECT COUNT(*)

                FROM public.identity_media m

                WHERE m.identity_id = i.id

            ) ELSE NULL END AS identity_media_count

        FROM public.identities i

        JOIN public.organisations o
            ON o.identity_id = i.id

        WHERE i.kind = 'organisation'

          AND (

              p_status IS NULL
              OR i.status::text = p_status

          )

          AND (

              p_audience IS NULL
              OR i.audience::text = p_audience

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
                  lower(coalesce(o.legal_name, '')),
                  v_search
              ) > 0

              OR strpos(
                  lower(coalesce(o.website, '')),
                  v_search
              ) > 0

              OR i.id::text = v_search

              OR (

                  v_can_read_users

                  AND EXISTS (

                      SELECT 1

                      FROM public.organisation_members om

                      JOIN public.users u
                          ON u.id = om.user_id

                      JOIN auth.users a
                          ON a.id = u.auth_subject

                      WHERE om.organisation_id = i.id

                        AND (

                            strpos(
                                lower(coalesce(a.email, '')),
                                v_search
                            ) > 0

                            OR u.id::text = v_search

                        )

                  )

              )

          )

    ),

    filtered AS (

        SELECT *

        FROM enriched

        WHERE p_ownership IS NULL

        OR (

            p_ownership = 'healthy'
            AND eligible_owners > 0

        )

        OR (

            p_ownership = 'missing_owner'
            AND eligible_owners = 0

        )

    ),

    paginated AS (

        SELECT *

        FROM filtered

        ORDER BY created_at DESC, identity_id DESC

        LIMIT v_limit
        OFFSET v_offset

    )

    SELECT

        (SELECT COUNT(*) FROM filtered),

        (

            SELECT coalesce(

                jsonb_agg(

                    to_jsonb(paginated)

                    ORDER BY created_at DESC,
                             identity_id DESC

                ),

                '[]'::jsonb

            )

            FROM paginated

        )

    INTO v_total, v_results;

    RETURN jsonb_build_object(

        'generated_at', now(),
        'total', v_total,
        'limit', v_limit,
        'offset', v_offset,
        'organisations', v_results

    );

END;

$function$;

-- =====================================================
-- ORGANISATION DETAILS
-- =====================================================

CREATE FUNCTION public.admin_get_organisation(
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

    PERFORM admin.require_permission(
        'organisations.read'
    );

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

        'organisation', jsonb_build_object(

            'legal_name', o.legal_name,
            'website', o.website,
            'country_code', o.country_code,
            'description', o.description,
            'created_at', o.created_at,
            'updated_at', o.updated_at

        ),

        'membership_statistics', (

            SELECT jsonb_build_object(

                'total', COUNT(*),

                'active', COUNT(*) FILTER (
                    WHERE om.status = 'active'
                ),

                'pending', COUNT(*) FILTER (
                    WHERE om.status = 'pending'
                ),

                'revoked', COUNT(*) FILTER (
                    WHERE om.status = 'revoked'
                ),

                'owners', COUNT(*) FILTER (
                    WHERE om.role = 'owner'
                      AND om.status = 'active'
                ),

                'administrators', COUNT(*) FILTER (
                    WHERE om.role = 'admin'
                      AND om.status = 'active'
                ),

                'members', COUNT(*) FILTER (
                    WHERE om.role = 'member'
                      AND om.status = 'active'
                ),

                'eligible_owners', COUNT(*) FILTER (

                    WHERE om.role = 'owner'
                      AND om.status = 'active'
                      AND u.status = 'active'

                ),

                'restricted_active_members',
                    COUNT(*) FILTER (

                        WHERE om.status = 'active'
                          AND u.status <> 'active'

                    )

            )

            FROM public.organisation_members om

            JOIN public.users u
                ON u.id = om.user_id

            WHERE om.organisation_id = i.id

        ),

        'memberships',

        CASE WHEN v_can_read_users THEN (

            SELECT coalesce(

                jsonb_agg(

                    to_jsonb(memberships)

                    ORDER BY created_at DESC, user_id

                ),

                '[]'::jsonb

            )

            FROM (

                SELECT

                    om.user_id,
                    om.role,
                    om.status AS membership_status,
                    om.created_at,
                    om.updated_at,

                    u.status AS account_status,

                    a.email,

                    a.last_sign_in_at

                FROM public.organisation_members om

                JOIN public.users u
                    ON u.id = om.user_id

                LEFT JOIN auth.users a
                    ON a.id = u.auth_subject

                WHERE om.organisation_id = i.id

                ORDER BY om.created_at DESC,
                         om.user_id

                LIMIT 100

            ) memberships

        ) ELSE NULL END,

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

                    FROM public.portfolio_projects p

                    WHERE p.identity_id = i.id

                ),

                'published', (

                    SELECT COUNT(*)

                    FROM public.portfolio_projects p

                    WHERE p.identity_id = i.id
                      AND p.status = 'published'

                ),

                'draft', (

                    SELECT COUNT(*)

                    FROM public.portfolio_projects p

                    WHERE p.identity_id = i.id
                      AND p.status = 'draft'

                ),

                'archived', (

                    SELECT COUNT(*)

                    FROM public.portfolio_projects p

                    WHERE p.identity_id = i.id
                      AND p.status = 'archived'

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

                            p.id,
                            p.title,
                            p.status,
                            p.featured,
                            p.version,
                            p.sort_order,
                            p.created_at,
                            p.updated_at,
                            p.published_at

                        FROM public.portfolio_projects p

                        WHERE p.identity_id = i.id

                        ORDER BY p.sort_order, p.id

                        LIMIT 50

                    ) projects

                )

            )

        ELSE NULL END,

        'media',

        CASE WHEN v_can_read_media THEN

            jsonb_build_object(

                'identity_media_count', (

                    SELECT COUNT(*)

                    FROM public.identity_media m

                    WHERE m.identity_id = i.id

                ),

                'portfolio_media_count', (

                    SELECT COUNT(*)

                    FROM public.portfolio_media m

                    WHERE m.identity_id = i.id

                ),

                'identity_media', (

                    SELECT coalesce(

                        jsonb_agg(

                            jsonb_build_object(

                                'id', m.id,
                                'media_type', m.media_type,
                                'storage_path', m.storage_path,
                                'alt_text', m.alt_text,
                                'created_at', m.created_at,
                                'updated_at', m.updated_at,

                                'storage_record_exists', EXISTS (

                                    SELECT 1

                                    FROM storage.objects s

                                    WHERE s.bucket_id =
                                        'identity-media'

                                    AND s.name =
                                        m.storage_path

                                )

                            )

                            ORDER BY m.media_type

                        ),

                        '[]'::jsonb

                    )

                    FROM public.identity_media m

                    WHERE m.identity_id = i.id

                )

            )

        ELSE NULL END

    )

    INTO v_result

    FROM public.identities i

    JOIN public.organisations o
        ON o.identity_id = i.id

    WHERE i.id = p_identity_id
      AND i.kind = 'organisation';

    IF v_result IS NULL THEN

        RAISE EXCEPTION 'Organisation not found.'
            USING ERRCODE = 'P0002';

    END IF;

    RETURN v_result;

END;

$function$;

-- =====================================================
-- ORGANISATION STATISTICS
-- =====================================================

CREATE FUNCTION public.admin_get_organisation_statistics()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

BEGIN

    PERFORM admin.require_permission(
        'organisations.read'
    );

    RETURN jsonb_build_object(

        'generated_at', now(),

        'total', (

            SELECT COUNT(*)

            FROM public.organisations o

            JOIN public.identities i
                ON i.id = o.identity_id

            WHERE i.kind = 'organisation'

        ),

        'published', (

            SELECT COUNT(*)

            FROM public.organisations o

            JOIN public.identities i
                ON i.id = o.identity_id

            WHERE i.kind = 'organisation'
              AND i.status = 'published'

        ),

        'draft', (

            SELECT COUNT(*)

            FROM public.organisations o

            JOIN public.identities i
                ON i.id = o.identity_id

            WHERE i.kind = 'organisation'
              AND i.status = 'draft'

        ),

        'archived', (

            SELECT COUNT(*)

            FROM public.organisations o

            JOIN public.identities i
                ON i.id = o.identity_id

            WHERE i.kind = 'organisation'
              AND i.status = 'archived'

        ),

        'without_eligible_owners', (

            SELECT COUNT(*)

            FROM public.organisations o

            JOIN public.identities i
                ON i.id = o.identity_id

            WHERE i.kind = 'organisation'

            AND NOT EXISTS (

                SELECT 1

                FROM public.organisation_members om

                JOIN public.users u
                    ON u.id = om.user_id

                WHERE om.organisation_id = o.identity_id

                  AND om.role = 'owner'
                  AND om.status = 'active'
                  AND u.status = 'active'

            )

        ),

        'active_memberships', (

            SELECT COUNT(*)

            FROM public.organisation_members om

            JOIN public.identities i
                ON i.id = om.organisation_id

            WHERE i.kind = 'organisation'
              AND om.status = 'active'

        ),

        'pending_memberships', (

            SELECT COUNT(*)

            FROM public.organisation_members om

            JOIN public.identities i
                ON i.id = om.organisation_id

            WHERE i.kind = 'organisation'
              AND om.status = 'pending'

        ),

        'revoked_memberships', (

            SELECT COUNT(*)

            FROM public.organisation_members om

            JOIN public.identities i
                ON i.id = om.organisation_id

            WHERE i.kind = 'organisation'
              AND om.status = 'revoked'

        ),

        'restricted_active_memberships', (

            SELECT COUNT(*)

            FROM public.organisation_members om

            JOIN public.users u
                ON u.id = om.user_id

            JOIN public.identities i
                ON i.id = om.organisation_id

            WHERE i.kind = 'organisation'
              AND om.status = 'active'
              AND u.status <> 'active'

        )

    );

END;

$function$;

-- =====================================================
-- MEMBERSHIP QUERY INDEXES
-- =====================================================

CREATE INDEX IF NOT EXISTS
    organisation_members_role_status_idx

ON public.organisation_members (
    organisation_id,
    role,
    status
);

CREATE INDEX IF NOT EXISTS
    organisation_members_user_idx

ON public.organisation_members (
    user_id
);

-- =====================================================
-- ADMINISTRATIVE RPC PERMISSIONS
-- =====================================================

REVOKE ALL ON FUNCTION public.admin_list_organisations(
    text, text, text, text, integer, integer
)
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_get_organisation(uuid)
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_get_organisation_statistics()
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.admin_list_organisations(
    text, text, text, text, integer, integer
)
TO authenticated;

GRANT EXECUTE ON FUNCTION public.admin_get_organisation(uuid)
TO authenticated;

GRANT EXECUTE ON FUNCTION public.admin_get_organisation_statistics()
TO authenticated;

COMMIT;