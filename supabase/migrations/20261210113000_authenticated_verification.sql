BEGIN;

CREATE FUNCTION public.get_my_identity_verification(
    p_identity_id uuid
)
RETURNS public.verification_tier
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE
    v_tier public.verification_tier;

BEGIN

    IF public.current_application_user_id() IS NULL THEN

        RAISE EXCEPTION
            'Active authentication required.'
            USING ERRCODE = '42501';

    END IF;

    IF NOT public.owns_individual_identity(
        p_identity_id
    ) THEN

        RAISE EXCEPTION
            'Identity access denied.'
            USING ERRCODE = '42501';

    END IF;

    SELECT coalesce(
        v.tier,
        'none'::public.verification_tier
    )
    INTO v_tier

    FROM public.identities i

    LEFT JOIN admin.identity_verifications v
        ON v.identity_id = i.id

    WHERE i.id = p_identity_id
      AND i.kind = 'individual'
      AND i.status <> 'archived'
      AND NOT admin.is_content_restricted(
          'identity',
          i.id
      );

    RETURN coalesce(
        v_tier,
        'none'::public.verification_tier
    );

END;

$function$;

REVOKE ALL ON FUNCTION
    public.get_my_identity_verification(uuid)
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION
    public.get_my_identity_verification(uuid)
TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
