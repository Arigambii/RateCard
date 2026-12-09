-- ============================================================
-- RateCard
-- Account Eligibility Enforcement
-- ============================================================

-- 1. Require active accounts for authenticated application access.
-- Restrictive policies are evaluated alongside existing
-- permissive ownership and visibility policies.

CREATE POLICY categories_require_active_account
ON public.categories
AS RESTRICTIVE
FOR ALL
TO authenticated
USING (
    (SELECT public.current_application_user_id()) IS NOT NULL
)
WITH CHECK (
    (SELECT public.current_application_user_id()) IS NOT NULL
);

CREATE POLICY identities_require_active_account
ON public.identities
AS RESTRICTIVE
FOR ALL
TO authenticated
USING (
    (SELECT public.current_application_user_id()) IS NOT NULL
)
WITH CHECK (
    (SELECT public.current_application_user_id()) IS NOT NULL
);

CREATE POLICY individual_profiles_require_active_account
ON public.individual_profiles
AS RESTRICTIVE
FOR ALL
TO authenticated
USING (
    (SELECT public.current_application_user_id()) IS NOT NULL
)
WITH CHECK (
    (SELECT public.current_application_user_id()) IS NOT NULL
);

CREATE POLICY identity_categories_require_active_account
ON public.identity_categories
AS RESTRICTIVE
FOR ALL
TO authenticated
USING (
    (SELECT public.current_application_user_id()) IS NOT NULL
)
WITH CHECK (
    (SELECT public.current_application_user_id()) IS NOT NULL
);

CREATE POLICY identity_media_require_active_account
ON public.identity_media
AS RESTRICTIVE
FOR ALL
TO authenticated
USING (
    (SELECT public.current_application_user_id()) IS NOT NULL
)
WITH CHECK (
    (SELECT public.current_application_user_id()) IS NOT NULL
);

CREATE POLICY portfolio_projects_require_active_account
ON public.portfolio_projects
AS RESTRICTIVE
FOR ALL
TO authenticated
USING (
    (SELECT public.current_application_user_id()) IS NOT NULL
)
WITH CHECK (
    (SELECT public.current_application_user_id()) IS NOT NULL
);

CREATE POLICY portfolio_media_require_active_account
ON public.portfolio_media
AS RESTRICTIVE
FOR ALL
TO authenticated
USING (
    (SELECT public.current_application_user_id()) IS NOT NULL
)
WITH CHECK (
    (SELECT public.current_application_user_id()) IS NOT NULL
);

-- 2. Protect RateCard media storage.
-- Other storage buckets are unaffected.

CREATE POLICY ratecard_storage_require_active_account
ON storage.objects
AS RESTRICTIVE
FOR ALL
TO authenticated
USING (
    bucket_id NOT IN ('identity-media', 'portfolio-media')
    OR
    (SELECT public.current_application_user_id()) IS NOT NULL
)
WITH CHECK (
    bucket_id NOT IN ('identity-media', 'portfolio-media')
    OR
    (SELECT public.current_application_user_id()) IS NOT NULL
);

-- 3. Intentional exceptions.
--
-- public.users retains its existing own-account SELECT policy.
-- Inactive users must be able to retrieve their account status.
--
-- Anonymous public profile access remains available.
-- Public-facing RPCs retain their existing visibility rules.
--
-- Account status changes remain privileged operations.
