BEGIN;

-- =====================================================
-- RATECARD - PROFESSIONAL PROFILE MANAGEMENT
-- Migration: 003
-- =====================================================

-- 1. Retrieve the current active application user.

CREATE OR REPLACE FUNCTION public.current_application_user_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT id
    FROM public.users
    WHERE auth_subject = (SELECT auth.uid())
      AND status = 'active';
$$;

-- =====================================================
-- 2. IDENTITY OWNERSHIP VALIDATION
-- =====================================================

CREATE OR REPLACE FUNCTION public.owns_individual_identity(
    p_identity_id UUID
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.individual_profiles
        WHERE identity_id = p_identity_id
          AND user_id = public.current_application_user_id()
    );
$$;

-- =====================================================
-- 3. PROFILE VISIBILITY VALIDATION
-- =====================================================

CREATE OR REPLACE FUNCTION public.can_view_identity(
    p_identity_id UUID
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.identities i
        JOIN public.individual_profiles p
            ON p.identity_id = i.id
        JOIN public.users u
            ON u.id = p.user_id
        WHERE i.id = p_identity_id
          AND i.kind = 'individual'
          AND (
              public.owns_individual_identity(i.id)
              OR (
                  i.status = 'published'
                  AND i.audience = 'public'
                  AND u.status = 'active'
              )
          )
    );
$$;

-- =====================================================
-- 4. RESERVED USERNAMES
-- =====================================================

CREATE TABLE public.reserved_handles (
    handle extensions.citext PRIMARY KEY
);

INSERT INTO public.reserved_handles (handle)
VALUES
    ('admin'),
    ('administrator'),
    ('ratecard'),
    ('support'),
    ('login'),
    ('register'),
    ('dashboard'),
    ('profile'),
    ('profiles'),
    ('settings'),
    ('discover'),
    ('network'),
    ('messages'),
    ('api'),
    ('help'),
    ('about'),
    ('privacy'),
    ('terms'),
    ('security'),
    ('system'),
    ('root'),
    ('www');

ALTER TABLE public.reserved_handles
ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.reserved_handles
FROM PUBLIC, anon, authenticated;

-- =====================================================
-- 5. USERNAME VALIDATION
-- =====================================================

CREATE OR REPLACE FUNCTION public.validate_handle(
    p_handle TEXT
)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_handle TEXT;
BEGIN
    v_handle := lower(trim(p_handle));

    IF v_handle IS NULL
       OR v_handle !~ '^[a-z0-9_]{3,30}$'
    THEN
        RAISE EXCEPTION
            'Username must contain 3 to 30 lowercase letters, numbers or underscores.';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.reserved_handles
        WHERE handle = v_handle::extensions.citext
    ) THEN
        RAISE EXCEPTION 'This username is reserved.';
    END IF;

    RETURN v_handle;
END;
$$;

-- =====================================================
-- 6. CHECK USERNAME AVAILABILITY
-- =====================================================

CREATE OR REPLACE FUNCTION public.is_handle_available(
    p_handle TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_handle TEXT;
BEGIN
    IF public.current_application_user_id() IS NULL THEN
        RAISE EXCEPTION 'Active authentication required.';
    END IF;

    v_handle := public.validate_handle(p_handle);

    RETURN NOT EXISTS (
        SELECT 1
        FROM public.identities
        WHERE handle = v_handle::extensions.citext
    );
END;
$$;

-- =====================================================
-- 7. TRANSACTIONAL PROFILE CREATION
-- =====================================================

CREATE OR REPLACE FUNCTION public.create_individual_profile(
    p_handle TEXT,
    p_display_name TEXT,
    p_headline TEXT DEFAULT NULL,
    p_bio TEXT DEFAULT NULL,
    p_city TEXT DEFAULT NULL,
    p_country_code TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_user_id UUID;
    v_identity_id UUID;
    v_handle TEXT;
BEGIN
    v_user_id := public.current_application_user_id();

    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Active authentication required.';
    END IF;

    -- Prevent concurrent profile creation for one account.
    PERFORM id
    FROM public.users
    WHERE id = v_user_id
      AND status = 'active'
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Account is not active.';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.individual_profiles
        WHERE user_id = v_user_id
    ) THEN
        RAISE EXCEPTION
            'This account already has a professional profile.';
    END IF;

    v_handle := public.validate_handle(p_handle);

    INSERT INTO public.identities (
        kind,
        handle,
        display_name,
        bio,
        status,
        audience
    )
    VALUES (
        'individual',
        v_handle,
        trim(p_display_name),
        NULLIF(trim(p_bio), ''),
        'draft',
        'private'
    )
    RETURNING id INTO v_identity_id;

    INSERT INTO public.individual_profiles (
        identity_id,
        user_id,
        headline,
        city,
        country_code
    )
    VALUES (
        v_identity_id,
        v_user_id,
        NULLIF(trim(p_headline), ''),
        NULLIF(trim(p_city), ''),
        NULLIF(upper(trim(p_country_code)), '')
    );

    RETURN v_identity_id;
END;
$$;

-- =====================================================
-- 8. PROFILE FIELD VALIDATION
-- =====================================================

ALTER TABLE public.individual_profiles
ADD CONSTRAINT valid_headline_length
CHECK (
    headline IS NULL
    OR char_length(headline) <= 200
);

ALTER TABLE public.individual_profiles
ADD CONSTRAINT valid_city_length
CHECK (
    city IS NULL
    OR char_length(city) <= 150
);

-- =====================================================
-- 9. PROFILE EDITING
-- =====================================================

CREATE OR REPLACE FUNCTION public.update_individual_profile(
    p_identity_id UUID,
    p_expected_version INTEGER,
    p_display_name TEXT,
    p_headline TEXT,
    p_bio TEXT,
    p_city TEXT,
    p_country_code TEXT,
    p_availability public.availability_type
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_version INTEGER;
BEGIN
    IF NOT public.owns_individual_identity(p_identity_id) THEN
        RAISE EXCEPTION 'Profile access denied.';
    END IF;

    UPDATE public.identities
    SET
        display_name = trim(p_display_name),
        bio = NULLIF(trim(p_bio), ''),
        version = version + 1
    WHERE id = p_identity_id
      AND kind = 'individual'
      AND version = p_expected_version
    RETURNING version INTO v_version;

    IF NOT FOUND THEN
        RAISE EXCEPTION
            'Profile has changed. Reload it before saving.';
    END IF;

    UPDATE public.individual_profiles
    SET
        headline = NULLIF(trim(p_headline), ''),
        city = NULLIF(trim(p_city), ''),
        country_code = NULLIF(
            upper(trim(p_country_code)), ''
        ),
        availability = p_availability
    WHERE identity_id = p_identity_id;

    RETURN v_version;
END;
$$;

-- =====================================================
-- 10. PROFILE PUBLISHING AND VISIBILITY
-- =====================================================

CREATE OR REPLACE FUNCTION public.set_profile_visibility(
    p_identity_id UUID,
    p_expected_version INTEGER,
    p_status public.identity_status,
    p_audience public.visibility_type
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_version INTEGER;
BEGIN
    IF NOT public.owns_individual_identity(p_identity_id) THEN
        RAISE EXCEPTION 'Profile access denied.';
    END IF;

    IF p_status IS NULL OR p_audience IS NULL THEN
        RAISE EXCEPTION 'Status and visibility are required.';
    END IF;

    IF p_status <> 'published'
       AND p_audience <> 'private'
    THEN
        RAISE EXCEPTION
            'Unpublished profiles must remain private.';
    END IF;

    -- Connections-only visibility will be introduced
    -- when the networking module is implemented.

    IF p_audience = 'connections' THEN
        RAISE EXCEPTION
            'Connections-only visibility is not yet available.';
    END IF;

    UPDATE public.identities
    SET
        status = p_status,
        audience = p_audience,
        version = version + 1
    WHERE id = p_identity_id
      AND kind = 'individual'
      AND version = p_expected_version
    RETURNING version INTO v_version;

    IF NOT FOUND THEN
        RAISE EXCEPTION
            'Profile has changed. Reload it before saving.';
    END IF;

    RETURN v_version;
END;
$$;

-- =====================================================
-- 11. PROFESSIONAL CATEGORY ASSIGNMENTS
-- =====================================================

CREATE OR REPLACE FUNCTION public.set_identity_categories(
    p_identity_id UUID,
    p_category_ids UUID[]
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_category_count INTEGER;
BEGIN
    IF NOT public.owns_individual_identity(p_identity_id) THEN
        RAISE EXCEPTION 'Profile access denied.';
    END IF;

    IF p_category_ids IS NULL THEN
        RAISE EXCEPTION 'Category selection is required.';
    END IF;

    IF cardinality(p_category_ids) > 30 THEN
        RAISE EXCEPTION
            'A profile may have a maximum of 30 categories.';
    END IF;

    -- Serialise category changes for the same profile.

    PERFORM id
    FROM public.identities
    WHERE id = p_identity_id
    FOR UPDATE;

    IF EXISTS (
        SELECT 1
        FROM unnest(p_category_ids) AS selected(category_id)
        WHERE selected.category_id IS NULL
           OR NOT EXISTS (
               SELECT 1
               FROM public.categories c
               WHERE c.id = selected.category_id
                 AND c.active = true
           )
    ) THEN
        RAISE EXCEPTION
            'One or more selected categories are invalid.';
    END IF;

    DELETE FROM public.identity_categories
    WHERE identity_id = p_identity_id;

    INSERT INTO public.identity_categories (
        identity_id,
        category_id
    )
    SELECT DISTINCT
        p_identity_id,
        category_id
    FROM unnest(p_category_ids) AS selected(category_id);

END;
$$;

-- =====================================================
-- 12. ROW-LEVEL SECURITY POLICIES
-- =====================================================

-- Authenticated users can retrieve visible identities.

CREATE POLICY identities_select_visible
ON public.identities
FOR SELECT
TO authenticated
USING (
    public.can_view_identity(id)
);

-- Users can retrieve their own individual profile.
-- Public profile details will be exposed separately.

CREATE POLICY individual_profiles_select_own
ON public.individual_profiles
FOR SELECT
TO authenticated
USING (
    public.owns_individual_identity(identity_id)
);

-- Active categories can be retrieved.

CREATE POLICY categories_select_active
ON public.categories
FOR SELECT
TO authenticated
USING (
    active = true
);

-- Only visible identity categories can be retrieved.

CREATE POLICY identity_categories_select_visible
ON public.identity_categories
FOR SELECT
TO authenticated
USING (
    public.can_view_identity(identity_id)
);

GRANT SELECT ON
    public.identities,
    public.individual_profiles,
    public.categories,
    public.identity_categories
TO authenticated;

-- Direct client INSERT, UPDATE and DELETE permissions
-- remain disabled. All writes use controlled functions.

-- =====================================================
-- 13. PUBLIC PROFILE RETRIEVAL
-- =====================================================

CREATE OR REPLACE FUNCTION public.get_public_profile(
    p_handle TEXT
)
RETURNS TABLE (
    identity_id UUID,
    handle TEXT,
    display_name TEXT,
    headline TEXT,
    bio TEXT,
    city TEXT,
    country_code TEXT,
    availability public.availability_type,
    categories JSONB
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT
        i.id,
        i.handle::text,
        i.display_name,
        p.headline,
        i.bio,
        p.city,
        p.country_code::text,
        p.availability,

        COALESCE(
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
        )

    FROM public.identities i
    JOIN public.individual_profiles p
        ON p.identity_id = i.id
    JOIN public.users u
        ON u.id = p.user_id

    WHERE i.handle = lower(trim(p_handle))::extensions.citext
      AND i.kind = 'individual'
      AND i.status = 'published'
      AND i.audience = 'public'
      AND u.status = 'active';
$$;

-- =====================================================
-- 14. FUNCTION EXECUTION PERMISSIONS
-- =====================================================

REVOKE ALL ON FUNCTION
    public.current_application_user_id()
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION
    public.owns_individual_identity(UUID)
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION
    public.can_view_identity(UUID)
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION
    public.validate_handle(TEXT)
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION
    public.is_handle_available(TEXT)
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION
    public.create_individual_profile(
        TEXT, TEXT, TEXT, TEXT, TEXT, TEXT
    )
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION
    public.update_individual_profile(
        UUID, INTEGER, TEXT, TEXT, TEXT,
        TEXT, TEXT, public.availability_type
    )
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION
    public.set_profile_visibility(
        UUID, INTEGER,
        public.identity_status,
        public.visibility_type
    )
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION
    public.set_identity_categories(UUID, UUID[])
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION
    public.get_public_profile(TEXT)
FROM PUBLIC, anon, authenticated;

-- Authenticated application functions.

GRANT EXECUTE ON FUNCTION
    public.current_application_user_id(),
    public.owns_individual_identity(UUID),
    public.can_view_identity(UUID),
    public.is_handle_available(TEXT),
    public.create_individual_profile(
        TEXT, TEXT, TEXT, TEXT, TEXT, TEXT
    ),
    public.update_individual_profile(
        UUID, INTEGER, TEXT, TEXT, TEXT,
        TEXT, TEXT, public.availability_type
    ),
    public.set_profile_visibility(
        UUID, INTEGER,
        public.identity_status,
        public.visibility_type
    ),
    public.set_identity_categories(UUID, UUID[])
TO authenticated;

-- Public profiles are accessible without registration.

GRANT EXECUTE ON FUNCTION
    public.get_public_profile(TEXT)
TO anon, authenticated;

COMMIT;