BEGIN;

CREATE FUNCTION public.revalidate_media_access(
    p_bucket text,
    p_paths text[]
)
RETURNS text[]
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $function$
BEGIN
    IF auth.uid() IS NULL
       OR public.current_application_user_id() IS NULL
    THEN
        RAISE EXCEPTION 'Account access denied.'
            USING ERRCODE = '42501';
    END IF;

    IF p_bucket IS NULL
       OR p_bucket NOT IN (
           'identity-media',
           'portfolio-media',
           'studio-media'
       )
    THEN
        RAISE EXCEPTION 'Invalid media bucket.'
            USING ERRCODE = '22023';
    END IF;

    IF p_paths IS NULL
       OR cardinality(p_paths) > 100
    THEN
        RAISE EXCEPTION 'Invalid media batch.'
            USING ERRCODE = '22023';
    END IF;

    RETURN ARRAY(
        SELECT DISTINCT o.name
        FROM storage.objects o
        WHERE o.bucket_id = p_bucket
          AND o.name = ANY(p_paths)
        ORDER BY o.name
    );
END;
$function$;

REVOKE ALL ON FUNCTION
    public.revalidate_media_access(text, text[])
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION
    public.revalidate_media_access(text, text[])
TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
