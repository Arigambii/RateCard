BEGIN;

CREATE FUNCTION public.revalidate_studio_posts(
    p_post_ids uuid[]
)
RETURNS uuid[]
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
    IF auth.uid() IS NULL
       OR public.current_application_user_id() IS NULL
    THEN
        RAISE EXCEPTION 'Account access denied.'
            USING ERRCODE = '42501';
    END IF;

    IF p_post_ids IS NULL
       OR cardinality(p_post_ids) > 100
    THEN
        RAISE EXCEPTION 'Invalid revalidation batch.'
            USING ERRCODE = '22023';
    END IF;

    RETURN ARRAY(
        SELECT DISTINCT p.id
        FROM public.studio_posts p
        WHERE p.id = ANY(p_post_ids)
          AND admin.can_view_studio_post(p.id)
        ORDER BY p.id
    );
END;
$function$;

REVOKE ALL ON FUNCTION
    public.revalidate_studio_posts(uuid[])
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION
    public.revalidate_studio_posts(uuid[])
TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;