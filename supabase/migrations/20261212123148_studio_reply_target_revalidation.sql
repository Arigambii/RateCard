BEGIN;

CREATE FUNCTION public.revalidate_studio_reply_target(
    p_post_id uuid,
    p_comment_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
    v_actor uuid;
    v_result jsonb;
BEGIN
    IF auth.uid() IS NULL
       OR public.current_application_user_id() IS NULL THEN
        RAISE EXCEPTION 'Active account required.'
            USING ERRCODE = '42501';
    END IF;

    IF p_post_id IS NULL
       OR p_comment_id IS NULL THEN
        RAISE EXCEPTION 'Invalid reply target.'
            USING ERRCODE = '22023';
    END IF;

    v_actor := admin.get_social_actor();

    IF public.is_identity_public(v_actor) IS NOT TRUE
       OR admin.can_view_studio_post(p_post_id) IS NOT TRUE THEN
        RETURN NULL;
    END IF;

    SELECT jsonb_build_object(
        'comment_id', c.id,
        'display_name', profile.display_name
    )
    INTO v_result
    FROM public.studio_comments c
    JOIN public.identities i
        ON i.id = c.identity_id
    JOIN LATERAL public.get_public_profile(
        i.handle::text
    ) profile
        ON profile.identity_id = c.identity_id
    WHERE c.id = p_comment_id
      AND c.post_id = p_post_id
      AND c.parent_id IS NULL
      AND admin.can_view_studio_comment(c.id);

    RETURN v_result;
END;
$function$;

REVOKE ALL ON FUNCTION
    public.revalidate_studio_reply_target(uuid, uuid)
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION
    public.revalidate_studio_reply_target(uuid, uuid)
TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;