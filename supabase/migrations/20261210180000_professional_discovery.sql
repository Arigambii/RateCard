BEGIN;

-- =====================================================
-- SEARCH SUPPORT
-- =====================================================

CREATE INDEX IF NOT EXISTS identities_discover_name_idx
ON public.identities (
    lower(display_name),
    id
)
WHERE kind = 'individual'
  AND status = 'published'
  AND audience = 'public';

-- =====================================================
-- SEARCH PUBLIC PROFESSIONAL IDENTITIES
-- =====================================================

CREATE FUNCTION public.discover_professionals(
    p_query text DEFAULT '',
    p_category_id uuid DEFAULT NULL,
    p_limit integer DEFAULT 24,
    p_offset integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE

    v_actor uuid;

    v_query text;

BEGIN

    v_actor := public.current_application_user_id();

    IF v_actor IS NULL THEN

        RAISE EXCEPTION 'Active account required.'
            USING ERRCODE = '42501';

    END IF;

    v_query := lower(
        btrim(coalesce(p_query, ''))
    );

    IF left(v_query, 1) = '@' THEN
        v_query := substr(v_query, 2);
    END IF;

    IF char_length(v_query) > 100 THEN

        RAISE EXCEPTION 'Search query is too long.'
            USING ERRCODE = '22023';

    END IF;

    IF p_limit IS NULL

       OR p_limit NOT BETWEEN 1 AND 50

       OR p_offset IS NULL

       OR p_offset NOT BETWEEN 0 AND 10000 THEN

        RAISE EXCEPTION 'Invalid search pagination.'
            USING ERRCODE = '22023';

    END IF;

    RETURN (

        SELECT coalesce(

            jsonb_agg(

                jsonb_build_object(

                    'identity_id', q.identity_id,

                    'handle', q.handle,

                    'display_name', q.display_name,

                    'headline', q.headline,

                    'city', q.city,

                    'country_code', q.country_code,

                    'availability', q.availability,

                    'categories', q.categories,

                    'avatar_path', q.avatar_path

                )

                ORDER BY

                    q.relevance DESC,

                    lower(q.display_name),

                    q.handle

            ),

            '[]'::jsonb

        )

        FROM (

            SELECT

                i.id AS identity_id,

                i.handle::text AS handle,

                i.display_name,

                p.headline,

                p.city,

                p.country_code::text AS country_code,

                p.availability,

                CASE

                    WHEN v_query = '' THEN 0

                    WHEN lower(i.handle::text)
                        = v_query THEN 100

                    WHEN lower(i.display_name)
                        = v_query THEN 90

                    WHEN starts_with(
                        lower(i.handle::text),
                        v_query
                    ) THEN 80

                    WHEN starts_with(
                        lower(i.display_name),
                        v_query
                    ) THEN 70

                    WHEN strpos(
                        lower(i.display_name),
                        v_query
                    ) > 0 THEN 60

                    WHEN strpos(
                        lower(i.handle::text),
                        v_query
                    ) > 0 THEN 50

                    ELSE 20

                END AS relevance,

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

                ) AS categories,

                (

                    SELECT m.storage_path

                    FROM public.identity_media m

                    WHERE m.identity_id = i.id

                      AND m.media_type = 'avatar'

                      AND public.is_identity_media_public(
                          m.storage_path
                      )

                    LIMIT 1

                ) AS avatar_path

            FROM public.identities i

            JOIN public.individual_profiles p

                ON p.identity_id = i.id

            WHERE i.kind = 'individual'

              AND i.status = 'published'

              AND i.audience = 'public'

              AND p.user_id <> v_actor

              AND public.is_identity_public(i.id)

              AND (

                  p_category_id IS NULL

                  OR EXISTS (

                      SELECT 1

                      FROM public.identity_categories ic

                      JOIN public.categories c

                          ON c.id = ic.category_id

                      WHERE ic.identity_id = i.id

                        AND c.id = p_category_id

                        AND c.active = true

                  )

              )

              AND (

                  v_query = ''

                  OR strpos(
                      lower(i.display_name),
                      v_query
                  ) > 0

                  OR strpos(
                      lower(i.handle::text),
                      v_query
                  ) > 0

                  OR strpos(
                      lower(coalesce(p.headline, '')),
                      v_query
                  ) > 0

                  OR strpos(
                      lower(coalesce(p.city, '')),
                      v_query
                  ) > 0

                  OR strpos(
                      lower(coalesce(
                          p.country_code::text,
                          ''
                      )),
                      v_query
                  ) > 0

                  OR EXISTS (

                      SELECT 1

                      FROM public.identity_categories ic

                      JOIN public.categories c

                          ON c.id = ic.category_id

                      WHERE ic.identity_id = i.id

                        AND c.active = true

                        AND strpos(
                            lower(c.name::text),
                            v_query
                        ) > 0

                  )

              )

            ORDER BY

                relevance DESC,

                lower(i.display_name),

                i.handle

            LIMIT p_limit

            OFFSET p_offset

        ) q

    );

END;

$function$;

-- =====================================================
-- DISCOVERY CATEGORY FILTERS
-- =====================================================

CREATE FUNCTION public.list_discovery_categories()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

BEGIN

    IF public.current_application_user_id() IS NULL THEN

        RAISE EXCEPTION 'Active account required.'
            USING ERRCODE = '42501';

    END IF;

    RETURN (

        SELECT coalesce(

            jsonb_agg(

                jsonb_build_object(

                    'id', c.id,

                    'name', c.name::text,

                    'kind', c.kind

                )

                ORDER BY c.kind, c.name::text

            ),

            '[]'::jsonb

        )

        FROM public.categories c

        WHERE c.active = true

    );

END;

$function$;

-- =====================================================
-- RPC PERMISSIONS
-- =====================================================

REVOKE ALL ON FUNCTION

    public.discover_professionals(
        text,
        uuid,
        integer,
        integer
    ),

    public.list_discovery_categories()

FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION

    public.discover_professionals(
        text,
        uuid,
        integer,
        integer
    ),

    public.list_discovery_categories()

TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
