BEGIN;

CREATE FUNCTION public.get_owned_studio_post(
    p_post_id uuid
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
       OR public.current_application_user_id() IS NULL
    THEN
        RAISE EXCEPTION 'Account unavailable.'
            USING ERRCODE = '42501';
    END IF;

    IF p_post_id IS NULL THEN
        RAISE EXCEPTION 'Invalid post.'
            USING ERRCODE = '22023';
    END IF;

    v_actor := admin.get_social_actor();

    IF v_actor IS NULL THEN
        RETURN NULL;
    END IF;

    SELECT to_jsonb(p)
    INTO v_result
    FROM public.studio_posts p
    WHERE p.id = p_post_id
      AND p.identity_id = v_actor
      AND p.deleted_at IS NULL;

    RETURN v_result;
END;
$function$;

REVOKE ALL ON FUNCTION
    public.get_owned_studio_post(uuid)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
    public.get_owned_studio_post(uuid)
TO authenticated;

COMMIT;
