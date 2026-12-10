BEGIN;

CREATE FUNCTION public.get_personalized_discovery(
    p_limit integer DEFAULT 12
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE
    v_actor uuid;
    v_people jsonb;
    v_posts jsonb;

BEGIN

    v_actor := admin.get_social_actor();

    IF p_limit IS NULL
       OR p_limit NOT BETWEEN 1 AND 30 THEN

        RAISE EXCEPTION
            'Invalid discovery limit.'
            USING ERRCODE = '22023';

    END IF;

    -- Recommend eligible professionals who are
    -- not already followed or connected.

    WITH candidates AS (

        SELECT

            i.id,

            profile.handle,

            profile.display_name,

            profile.headline,

            profile.verification_tier,

            (

                SELECT count(*)

                FROM public.identity_categories own

                JOIN public.identity_categories other

                    ON other.category_id =
                        own.category_id

                WHERE own.identity_id = v_actor

                  AND other.identity_id = i.id

            ) AS shared_categories,

            (

                SELECT max(p.published_at)

                FROM public.studio_posts p

                WHERE p.identity_id = i.id

                  AND p.audience = 'public'

                  AND admin.can_view_studio_post(p.id)

            ) AS last_activity,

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

        JOIN LATERAL public.get_public_profile(
            i.handle::text
        ) profile

            ON profile.identity_id = i.id

        WHERE i.id <> v_actor

          AND public.is_identity_public(i.id)

          AND NOT EXISTS (

              SELECT 1

              FROM public.identity_follows f

              WHERE f.follower_identity_id = v_actor

                AND f.followed_identity_id = i.id

          )

          AND NOT EXISTS (

              SELECT 1

              FROM public.identity_connections c

              WHERE c.identity_a_id =
                  least(v_actor, i.id)

                AND c.identity_b_id =
                    greatest(v_actor, i.id)

                AND c.status = 'accepted'

          )

          AND NOT admin.is_social_pair_blocked(
              v_actor,
              i.id
          )

    ),

    ranked AS (

        SELECT *

        FROM candidates

        ORDER BY

            shared_categories DESC,

            last_activity DESC NULLS LAST,

            id

        LIMIT p_limit

    )

    SELECT coalesce(

        jsonb_agg(

            jsonb_build_object(

                'identity_id', r.id,

                'handle', r.handle,

                'display_name', r.display_name,

                'headline', r.headline,

                'verification_tier',
                    r.verification_tier,

                'avatar_path',
                    r.avatar_path,

                'shared_categories',
                    r.shared_categories,

                'reason',

                    CASE

                        WHEN r.shared_categories > 0

                        THEN 'Shared creative interests'

                        WHEN r.last_activity IS NOT NULL

                        THEN 'Active in Studio'

                        ELSE 'Discover a professional'

                    END

            )

            ORDER BY

                r.shared_categories DESC,

                r.last_activity DESC NULLS LAST,

                r.id

        ),

        '[]'::jsonb

    )

    INTO v_people

    FROM ranked r;

    -- Discover recent public work.
    -- Restrict ranking to the newest 300 eligible
    -- posts within a 30-day candidate window.

    WITH recent AS MATERIALIZED (

        SELECT p.*

        FROM public.studio_posts p

        WHERE p.identity_id <> v_actor

          AND p.status = 'published'

          AND p.audience = 'public'

          AND p.published_at >=
              statement_timestamp() -
              interval '30 days'

          AND admin.can_view_studio_post(p.id)

          AND NOT EXISTS (

              SELECT 1

              FROM public.identity_follows f

              WHERE f.follower_identity_id =
                  v_actor

                AND f.followed_identity_id =
                    p.identity_id

          )

        ORDER BY

            p.published_at DESC,

            p.id DESC

        LIMIT 300

    ),

    scored AS (

        SELECT

            p.*,

            (

                SELECT count(*)

                FROM public.identity_categories own

                JOIN public.identity_categories other

                    ON other.category_id =
                        own.category_id

                WHERE own.identity_id = v_actor

                  AND other.identity_id =
                      p.identity_id

            ) AS shared_categories

        FROM recent p

    ),

    diversified AS (

        SELECT

            s.*,

            row_number() OVER (

                PARTITION BY s.identity_id

                ORDER BY

                    s.published_at DESC,

                    s.id DESC

            ) AS author_position

        FROM scored s

    ),

    ranked AS (

        SELECT *

        FROM diversified

        WHERE author_position <= 2

        ORDER BY

            shared_categories DESC,

            published_at DESC,

            id DESC

        LIMIT p_limit

    )

    SELECT coalesce(

        jsonb_agg(

            jsonb_build_object(

                'post_id', r.id,

                'identity_id', r.identity_id,

                'handle', profile.handle,

                'display_name',
                    profile.display_name,

                'body', r.body,

                'post_type', r.post_type,

                'audience', r.audience,

                'published_at', r.published_at,

                'edited_at', r.edited_at,

                'verification_tier',
                    profile.verification_tier,

                'avatar_path', (

                    SELECT m.storage_path

                    FROM public.identity_media m

                    WHERE m.identity_id =
                        r.identity_id

                      AND m.media_type = 'avatar'

                      AND public.is_identity_media_public(
                          m.storage_path
                      )

                    LIMIT 1

                ),

                'reason',

                    CASE

                        WHEN r.shared_categories > 0

                        THEN 'Related to your interests'

                        ELSE 'Recent creative work'

                    END

            )

            ORDER BY

                r.shared_categories DESC,

                r.published_at DESC,

                r.id DESC

        ),

        '[]'::jsonb

    )

    INTO v_posts

    FROM ranked r

    JOIN public.identities i
        ON i.id = r.identity_id

    JOIN LATERAL public.get_public_profile(
        i.handle::text
    ) profile

        ON profile.identity_id = i.id;

    RETURN jsonb_build_object(

        'people', v_people,

        'posts', v_posts

    );

END;

$function$;

REVOKE ALL ON FUNCTION
    public.get_personalized_discovery(integer)
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION
    public.get_personalized_discovery(integer)
TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
