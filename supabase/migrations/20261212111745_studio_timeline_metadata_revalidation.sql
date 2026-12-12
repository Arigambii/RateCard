BEGIN;

CREATE FUNCTION public.revalidate_studio_timeline(
    p_feed text,
    p_post_ids uuid[]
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
    IF auth.uid() IS NULL
       OR public.current_application_user_id() IS NULL
    THEN
        RAISE EXCEPTION 'Account access denied.'
            USING ERRCODE = '42501';
    END IF;

    v_actor := admin.get_social_actor();

    IF p_feed IS NULL
       OR p_feed NOT IN ('following', 'explore')
    THEN
        RAISE EXCEPTION 'Invalid timeline.'
            USING ERRCODE = '22023';
    END IF;

    IF p_post_ids IS NULL
       OR cardinality(p_post_ids) > 100
    THEN
        RAISE EXCEPTION 'Invalid revalidation batch.'
            USING ERRCODE = '22023';
    END IF;

    RETURN (
        WITH eligible_posts AS (
            SELECT p.*
            FROM public.studio_posts p
            WHERE p.id = ANY(p_post_ids)
              AND p.status = 'published'
              AND p.restricted_at IS NULL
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
                              WHERE f.follower_identity_id = v_actor
                                AND f.followed_identity_id = p.identity_id
                          )
                      )
                  )
              )
              AND admin.can_view_studio_post(p.id)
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
                        'display_name', profile.display_name,
                        'verification_tier',
                            profile.verification_tier,
                        'avatar_path', (
                            SELECT m.storage_path
                            FROM public.identity_media m
                            WHERE m.identity_id = p.identity_id
                              AND m.media_type = 'avatar'
                              AND public.is_identity_media_public(
                                  m.storage_path
                              )
                            LIMIT 1
                        )
                    )
                )
                ORDER BY p.published_at DESC, p.id DESC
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
    public.revalidate_studio_timeline(text, uuid[])
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION
    public.revalidate_studio_timeline(text, uuid[])
TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
