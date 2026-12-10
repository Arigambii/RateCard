BEGIN;

-- Preserve the existing public-profile contract.
-- Add verification to the end of the returned fields.

DROP FUNCTION public.get_public_profile(text);

CREATE FUNCTION public.get_public_profile(
    p_handle text
)
RETURNS TABLE (
    identity_id uuid,
    handle text,
    display_name text,
    headline text,
    bio text,
    city text,
    country_code text,
    availability public.availability_type,
    categories jsonb,
    verification_tier public.verification_tier
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

    SELECT
        i.id,
        i.handle::text,
        i.display_name,
        p.headline,
        i.bio,
        p.city,
        p.country_code::text,
        p.availability,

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
        ),

        coalesce(
            v.tier,
            'none'::public.verification_tier
        )

    FROM public.identities i

    JOIN public.individual_profiles p
        ON p.identity_id = i.id

    LEFT JOIN admin.identity_verifications v
        ON v.identity_id = i.id

    WHERE i.handle::text = lower(btrim(p_handle))
      AND public.is_identity_public(i.id);

$function$;

REVOKE ALL ON FUNCTION
    public.get_public_profile(text)
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION
    public.get_public_profile(text)
TO anon, authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
