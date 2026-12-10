BEGIN;

-- Publish new posts atomically.
-- A failed publication must not leave an unintended draft.

CREATE FUNCTION public.publish_studio_post(

    p_body text,

    p_post_type public.studio_post_type
        DEFAULT 'general',

    p_audience public.studio_post_audience
        DEFAULT 'public'

)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE
    v_post jsonb;
BEGIN

    v_post := public.save_studio_post(

        p_body => p_body,

        p_post_type => p_post_type,

        p_audience => p_audience

    );

    RETURN public.set_studio_post_status(

        (v_post->>'id')::uuid,

        (v_post->>'version')::integer,

        'published'

    );

END;

$function$;

-- =====================================================
-- AUTHORIZED STUDIO TIMELINE
-- =====================================================

CREATE FUNCTION public.get_studio_timeline(

    p_feed text DEFAULT 'following',

    p_limit integer DEFAULT 20,

    p_before_at timestamptz DEFAULT NULL,

    p_before_id uuid DEFAULT NULL

)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE
    v_actor uuid;
BEGIN

    v_actor := admin.get_social_actor();

    IF p_feed IS NULL

       OR p_feed NOT IN ('following', 'explore') THEN

        RAISE EXCEPTION 'Invalid timeline.'
            USING ERRCODE = '22023';

    END IF;

    IF p_limit IS NULL

       OR p_limit NOT BETWEEN 1 AND 50 THEN

        RAISE EXCEPTION 'Invalid page size.'
            USING ERRCODE = '22023';

    END IF;

    IF (p_before_at IS NULL)
        <> (p_before_id IS NULL) THEN

        RAISE EXCEPTION 'Invalid timeline cursor.'
            USING ERRCODE = '22023';

    END IF;

    RETURN (

        WITH eligible_posts AS (

            SELECT p.*

            FROM public.studio_posts p

            WHERE p.status = 'published'

              AND p.restricted_at IS NULL

              -- Stable keyset pagination.
              AND (

                  p_before_at IS NULL

                  OR (

                      p.published_at,
                      p.id

                  ) < (

                      p_before_at,
                      p_before_id

                  )

              )

              AND (

                  (

                      p_feed = 'explore'

                      AND p.audience = 'public'

                  )

                  OR (

                      p_feed = 'following'

                      AND (

                          p.identity_id = v_actor

                          OR EXISTS (

                              SELECT 1

                              FROM public.identity_follows f

                              WHERE f.follower_identity_id =
                                  v_actor

                                AND f.followed_identity_id =
                                    p.identity_id

                          )

                      )

                  )

              )

              AND admin.can_view_studio_post(p.id)

            ORDER BY
                p.published_at DESC,
                p.id DESC

            LIMIT p_limit

        )

        SELECT coalesce(

            jsonb_agg(

                jsonb_build_object(

                    'post_id', p.id,

                    'identity_id', p.identity_id,

                    'body', p.body,

                    'post_type', p.post_type,

                    'audience', p.audience,

                    'published_at', p.published_at,

                    'edited_at', p.edited_at,

                    'author', jsonb_build_object(

                        'handle', profile.handle,

                        'display_name',
                            profile.display_name,

                        'verification_tier',
                            profile.verification_tier,

                        'avatar_path', (

                            SELECT m.storage_path

                            FROM public.identity_media m

                            WHERE m.identity_id =
                                p.identity_id

                              AND m.media_type = 'avatar'

                              AND public.is_identity_media_public(
                                  m.storage_path
                              )

                            LIMIT 1

                        )

                    )

                )

                ORDER BY
                    p.published_at DESC,
                    p.id DESC

            ),

            '[]'::jsonb

        )

        FROM eligible_posts p

        JOIN public.identities i
            ON i.id = p.identity_id

        JOIN LATERAL public.get_public_profile(
            i.handle::text
        ) profile

            ON profile.identity_id = p.identity_id

    );

END;

$function$;

REVOKE ALL ON FUNCTION

    public.publish_studio_post(
        text,
        public.studio_post_type,
        public.studio_post_audience
    ),

    public.get_studio_timeline(
        text,
        integer,
        timestamptz,
        uuid
    )

FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION

    public.publish_studio_post(
        text,
        public.studio_post_type,
        public.studio_post_audience
    ),

    public.get_studio_timeline(
        text,
        integer,
        timestamptz,
        uuid
    )

TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
