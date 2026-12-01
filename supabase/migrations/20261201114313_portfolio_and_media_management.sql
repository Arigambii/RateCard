BEGIN;

-- ============================================================
-- RATECARD
-- SPRINT 3: PROFESSIONAL PORTFOLIO AND MEDIA MANAGEMENT
-- ============================================================


-- ============================================================
-- 1. ENUMERATED TYPES
-- ============================================================

CREATE TYPE public.project_status AS ENUM (
    'draft',
    'published',
    'archived'
);

CREATE TYPE public.identity_media_type AS ENUM (
    'avatar',
    'cover'
);


-- ============================================================
-- 2. PORTFOLIO PROJECTS
-- ============================================================

CREATE TABLE public.portfolio_projects (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    identity_id UUID NOT NULL
        REFERENCES public.identities(id)
        ON DELETE CASCADE,

    title TEXT NOT NULL,

    description TEXT,

    client_name TEXT,

    project_url TEXT,

    start_date DATE,

    end_date DATE,

    status public.project_status
        NOT NULL DEFAULT 'draft',

    featured BOOLEAN NOT NULL DEFAULT FALSE,

    sort_order INTEGER NOT NULL DEFAULT 0,

    version INTEGER NOT NULL DEFAULT 1,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    published_at TIMESTAMPTZ,

    CONSTRAINT portfolio_title_length
        CHECK (
            CHAR_LENGTH(BTRIM(title))
            BETWEEN 1 AND 150
        ),

    CONSTRAINT portfolio_description_length
        CHECK (
            description IS NULL
            OR CHAR_LENGTH(description) <= 10000
        ),

    CONSTRAINT portfolio_client_name_length
        CHECK (
            client_name IS NULL
            OR CHAR_LENGTH(client_name) <= 150
        ),

    CONSTRAINT portfolio_url_validation
        CHECK (
            project_url IS NULL
            OR (
                CHAR_LENGTH(project_url) <= 2048
                AND project_url ~* '^https?://[^[:space:]]+$'
            )
        ),

    CONSTRAINT portfolio_date_validation
        CHECK (
            start_date IS NULL
            OR end_date IS NULL
            OR end_date >= start_date
        ),

    CONSTRAINT portfolio_sort_order_validation
        CHECK (sort_order >= 0),

    CONSTRAINT portfolio_version_validation
        CHECK (version >= 1),

    CONSTRAINT portfolio_publication_validation
        CHECK (
            status <> 'published'
            OR published_at IS NOT NULL
        ),

    CONSTRAINT portfolio_identity_relationship
        UNIQUE (id, identity_id)
);


-- ============================================================
-- 3. PORTFOLIO MEDIA
-- ============================================================

CREATE TABLE public.portfolio_media (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    project_id UUID NOT NULL,

    identity_id UUID NOT NULL,

    storage_path TEXT NOT NULL UNIQUE,

    alt_text TEXT,

    caption TEXT,

    sort_order INTEGER NOT NULL DEFAULT 0,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT portfolio_media_project_relationship
        FOREIGN KEY (project_id, identity_id)
        REFERENCES public.portfolio_projects(
            id,
            identity_id
        )
        ON DELETE CASCADE,

    CONSTRAINT portfolio_media_path_validation
        CHECK (
            SPLIT_PART(storage_path, '/', 1)
                = identity_id::TEXT
            AND SPLIT_PART(storage_path, '/', 2)
                = project_id::TEXT
            AND storage_path ~*
                '^[0-9a-f-]+/[0-9a-f-]+/[0-9a-f-]+\.(jpg|jpeg|png|webp)$'
        ),

    CONSTRAINT portfolio_media_alt_text_length
        CHECK (
            alt_text IS NULL
            OR CHAR_LENGTH(alt_text) <= 300
        ),

    CONSTRAINT portfolio_media_caption_length
        CHECK (
            caption IS NULL
            OR CHAR_LENGTH(caption) <= 1000
        ),

    CONSTRAINT portfolio_media_sort_order_validation
        CHECK (sort_order >= 0)
);


-- ============================================================
-- 4. IDENTITY MEDIA
-- ============================================================

CREATE TABLE public.identity_media (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    identity_id UUID NOT NULL
        REFERENCES public.identities(id)
        ON DELETE CASCADE,

    media_type public.identity_media_type NOT NULL,

    storage_path TEXT NOT NULL UNIQUE,

    alt_text TEXT,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT identity_media_unique_type
        UNIQUE (identity_id, media_type),

    CONSTRAINT identity_media_path_validation
        CHECK (
            SPLIT_PART(storage_path, '/', 1)
                = identity_id::TEXT
            AND SPLIT_PART(storage_path, '/', 2)
                = media_type::TEXT
            AND storage_path ~*
                '^[0-9a-f-]+/(avatar|cover)/[0-9a-f-]+\.(jpg|jpeg|png|webp)$'
        ),

    CONSTRAINT identity_media_alt_text_length
        CHECK (
            alt_text IS NULL
            OR CHAR_LENGTH(alt_text) <= 300
        )
);


-- ============================================================
-- 5. DATABASE INDEXES
-- ============================================================

CREATE INDEX idx_portfolio_projects_identity
    ON public.portfolio_projects(identity_id);

CREATE INDEX idx_portfolio_projects_status
    ON public.portfolio_projects(
        identity_id,
        status,
        sort_order
    );

CREATE INDEX idx_portfolio_projects_public
    ON public.portfolio_projects(
        identity_id,
        featured DESC,
        sort_order,
        published_at DESC
    )
    WHERE status = 'published';

CREATE INDEX idx_portfolio_media_project
    ON public.portfolio_media(
        project_id,
        sort_order
    );

CREATE INDEX idx_portfolio_media_identity
    ON public.portfolio_media(identity_id);


-- ============================================================
-- 6. TIMESTAMP MANAGEMENT
-- ============================================================

CREATE FUNCTION public.set_portfolio_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    NEW.updated_at := NOW();

    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_portfolio_projects_updated_at
BEFORE UPDATE ON public.portfolio_projects
FOR EACH ROW
EXECUTE FUNCTION public.set_portfolio_updated_at();

CREATE TRIGGER trg_portfolio_media_updated_at
BEFORE UPDATE ON public.portfolio_media
FOR EACH ROW
EXECUTE FUNCTION public.set_portfolio_updated_at();

CREATE TRIGGER trg_identity_media_updated_at
BEFORE UPDATE ON public.identity_media
FOR EACH ROW
EXECUTE FUNCTION public.set_portfolio_updated_at();


-- ============================================================
-- 7. PUBLIC IDENTITY VISIBILITY
-- ============================================================

CREATE FUNCTION public.is_identity_public(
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

        JOIN public.individual_profiles ip
            ON ip.identity_id = i.id

        JOIN public.users u
            ON u.id = ip.user_id

        WHERE i.id = p_identity_id
          AND i.status = 'published'
          AND i.audience = 'public'
          AND u.status = 'active'
    );
$$;


-- ============================================================
-- 8. PORTFOLIO OWNERSHIP
-- ============================================================

CREATE FUNCTION public.owns_portfolio_project(
    p_project_id UUID
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.portfolio_projects p
        WHERE p.id = p_project_id
          AND public.owns_individual_identity(
              p.identity_id
          )
    );
$$;


CREATE FUNCTION public.can_view_portfolio_project(
    p_project_id UUID
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.portfolio_projects p

        WHERE p.id = p_project_id

          AND (
              public.owns_individual_identity(
                  p.identity_id
              )
              OR (
                  p.status = 'published'
                  AND public.is_identity_public(
                      p.identity_id
                  )
              )
          )
    );
$$;


-- ============================================================
-- 9. CREATE PORTFOLIO PROJECT
-- ============================================================

CREATE FUNCTION public.create_portfolio_project(
    p_identity_id UUID,
    p_title TEXT,
    p_description TEXT DEFAULT NULL,
    p_client_name TEXT DEFAULT NULL,
    p_project_url TEXT DEFAULT NULL,
    p_start_date DATE DEFAULT NULL,
    p_end_date DATE DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_project_id UUID;
BEGIN
    IF NOT public.owns_individual_identity(
        p_identity_id
    ) THEN
        RAISE EXCEPTION 'Portfolio access denied.';
    END IF;

    -- Serialize project creation for this identity.

    PERFORM 1
    FROM public.identities
    WHERE id = p_identity_id
    FOR UPDATE;

    -- Initial account quota.

    IF (
        SELECT COUNT(*)
        FROM public.portfolio_projects
        WHERE identity_id = p_identity_id
    ) >= 100 THEN
        RAISE EXCEPTION
            'Maximum portfolio project limit reached.';
    END IF;

    INSERT INTO public.portfolio_projects (
        identity_id,
        title,
        description,
        client_name,
        project_url,
        start_date,
        end_date
    )
    VALUES (
        p_identity_id,
        BTRIM(p_title),
        NULLIF(BTRIM(p_description), ''),
        NULLIF(BTRIM(p_client_name), ''),
        NULLIF(BTRIM(p_project_url), ''),
        p_start_date,
        p_end_date
    )
    RETURNING id INTO v_project_id;

    RETURN v_project_id;
END;
$$;


-- ============================================================
-- 10. UPDATE PORTFOLIO PROJECT
-- ============================================================

CREATE FUNCTION public.update_portfolio_project(
    p_project_id UUID,
    p_expected_version INTEGER,
    p_title TEXT,
    p_description TEXT,
    p_client_name TEXT,
    p_project_url TEXT,
    p_start_date DATE,
    p_end_date DATE,
    p_featured BOOLEAN,
    p_sort_order INTEGER
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_version INTEGER;
BEGIN
    IF NOT public.owns_portfolio_project(
        p_project_id
    ) THEN
        RAISE EXCEPTION 'Portfolio access denied.';
    END IF;

    UPDATE public.portfolio_projects
    SET
        title = BTRIM(p_title),

        description =
            NULLIF(BTRIM(p_description), ''),

        client_name =
            NULLIF(BTRIM(p_client_name), ''),

        project_url =
            NULLIF(BTRIM(p_project_url), ''),

        start_date = p_start_date,

        end_date = p_end_date,

        featured = p_featured,

        sort_order = p_sort_order,

        version = version + 1

    WHERE id = p_project_id
      AND version = p_expected_version

    RETURNING version INTO v_version;

    IF NOT FOUND THEN
        RAISE EXCEPTION
            'Project has changed. Reload it before saving.';
    END IF;

    RETURN v_version;
END;
$$;


-- ============================================================
-- 11. PORTFOLIO PUBLICATION
-- ============================================================

CREATE FUNCTION public.set_portfolio_project_status(
    p_project_id UUID,
    p_expected_version INTEGER,
    p_status public.project_status
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_version INTEGER;
BEGIN
    IF NOT public.owns_portfolio_project(
        p_project_id
    ) THEN
        RAISE EXCEPTION 'Portfolio access denied.';
    END IF;

    IF p_status IS NULL THEN
        RAISE EXCEPTION 'Project status is required.';
    END IF;

    UPDATE public.portfolio_projects
    SET
        status = p_status,

        published_at = CASE
            WHEN p_status = 'published'
                THEN COALESCE(published_at, NOW())
            ELSE NULL
        END,

        version = version + 1

    WHERE id = p_project_id
      AND version = p_expected_version

    RETURNING version INTO v_version;

    IF NOT FOUND THEN
        RAISE EXCEPTION
            'Project has changed. Reload it before saving.';
    END IF;

    RETURN v_version;
END;
$$;


-- ============================================================
-- 12. DELETE PORTFOLIO PROJECT
-- ============================================================

CREATE FUNCTION public.delete_portfolio_project(
    p_project_id UUID,
    p_expected_version INTEGER
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF NOT public.owns_portfolio_project(
        p_project_id
    ) THEN
        RAISE EXCEPTION 'Portfolio access denied.';
    END IF;

    PERFORM 1
    FROM public.portfolio_projects
    WHERE id = p_project_id
      AND version = p_expected_version
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION
            'Project has changed. Reload it before deleting.';
    END IF;

    -- Media objects must be removed through Storage first.

    IF EXISTS (
        SELECT 1
        FROM public.portfolio_media
        WHERE project_id = p_project_id
    ) THEN
        RAISE EXCEPTION
            'Remove project media before deleting the project.';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM storage.objects o

        JOIN public.portfolio_projects p
            ON p.id = p_project_id

        WHERE o.bucket_id = 'portfolio-media'

          AND SPLIT_PART(o.name, '/', 1)
              = p.identity_id::TEXT

          AND SPLIT_PART(o.name, '/', 2)
              = p.id::TEXT
    ) THEN
        RAISE EXCEPTION
            'Remove remaining stored images before deleting the project.';
    END IF;

    DELETE FROM public.portfolio_projects
    WHERE id = p_project_id;
END;
$$;


-- ============================================================
-- 13. PRIVATE STORAGE BUCKETS
-- ============================================================

INSERT INTO storage.buckets (
    id,
    name,
    public,
    file_size_limit,
    allowed_mime_types
)
VALUES (
    'identity-media',
    'identity-media',
    FALSE,
    10485760,
    ARRAY[
        'image/jpeg',
        'image/png',
        'image/webp'
    ]::TEXT[]
);

INSERT INTO storage.buckets (
    id,
    name,
    public,
    file_size_limit,
    allowed_mime_types
)
VALUES (
    'portfolio-media',
    'portfolio-media',
    FALSE,
    10485760,
    ARRAY[
        'image/jpeg',
        'image/png',
        'image/webp'
    ]::TEXT[]
);


-- ============================================================
-- 14. STORAGE PATH OWNERSHIP VALIDATION
-- ============================================================

CREATE FUNCTION public.owns_media_identity(
    p_storage_path TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_identity_id UUID;
BEGIN
    v_identity_id :=
        SPLIT_PART(p_storage_path, '/', 1)::UUID;

    RETURN public.owns_individual_identity(
        v_identity_id
    );

EXCEPTION
    WHEN invalid_text_representation THEN
        RETURN FALSE;
END;
$$;


CREATE FUNCTION public.owns_portfolio_media_path(
    p_storage_path TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_identity_id UUID;
    v_project_id UUID;
BEGIN
    v_identity_id :=
        SPLIT_PART(p_storage_path, '/', 1)::UUID;

    v_project_id :=
        SPLIT_PART(p_storage_path, '/', 2)::UUID;

    RETURN EXISTS (
        SELECT 1
        FROM public.portfolio_projects p

        WHERE p.id = v_project_id

          AND p.identity_id = v_identity_id

          AND public.owns_individual_identity(
              p.identity_id
          )
    );

EXCEPTION
    WHEN invalid_text_representation THEN
        RETURN FALSE;
END;
$$;


-- ============================================================
-- 15. MEDIA REGISTRATION
-- ============================================================

CREATE FUNCTION public.register_portfolio_media(
    p_project_id UUID,
    p_storage_path TEXT,
    p_alt_text TEXT DEFAULT NULL,
    p_caption TEXT DEFAULT NULL,
    p_sort_order INTEGER DEFAULT 0
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_identity_id UUID;
    v_media_id UUID;
BEGIN
    IF NOT public.owns_portfolio_project(
        p_project_id
    ) THEN
        RAISE EXCEPTION 'Portfolio access denied.';
    END IF;

    SELECT identity_id
    INTO v_identity_id

    FROM public.portfolio_projects
    WHERE id = p_project_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Portfolio project not found.';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM storage.objects

        WHERE bucket_id = 'portfolio-media'
          AND name = p_storage_path
    ) THEN
        RAISE EXCEPTION 'Uploaded image not found.';
    END IF;

    IF (
        SELECT COUNT(*)
        FROM public.portfolio_media
        WHERE project_id = p_project_id
    ) >= 20 THEN
        RAISE EXCEPTION
            'Maximum of 20 images per project.';
    END IF;

    INSERT INTO public.portfolio_media (
        project_id,
        identity_id,
        storage_path,
        alt_text,
        caption,
        sort_order
    )
    VALUES (
        p_project_id,
        v_identity_id,
        p_storage_path,
        NULLIF(BTRIM(p_alt_text), ''),
        NULLIF(BTRIM(p_caption), ''),
        p_sort_order
    )
    RETURNING id INTO v_media_id;

    RETURN v_media_id;
END;
$$;


-- ============================================================
-- 16. REGISTER AVATAR OR COVER IMAGE
-- ============================================================

CREATE FUNCTION public.set_identity_media(
    p_identity_id UUID,
    p_media_type public.identity_media_type,
    p_storage_path TEXT,
    p_alt_text TEXT DEFAULT NULL
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_previous_path TEXT;
BEGIN
    IF NOT public.owns_individual_identity(
        p_identity_id
    ) THEN
        RAISE EXCEPTION 'Identity access denied.';
    END IF;

    PERFORM 1
    FROM public.identities
    WHERE id = p_identity_id
    FOR UPDATE;

    IF NOT EXISTS (
        SELECT 1
        FROM storage.objects

        WHERE bucket_id = 'identity-media'
          AND name = p_storage_path
    ) THEN
        RAISE EXCEPTION 'Uploaded image not found.';
    END IF;

    SELECT storage_path
    INTO v_previous_path

    FROM public.identity_media

    WHERE identity_id = p_identity_id
      AND media_type = p_media_type;

    INSERT INTO public.identity_media (
        identity_id,
        media_type,
        storage_path,
        alt_text
    )
    VALUES (
        p_identity_id,
        p_media_type,
        p_storage_path,
        NULLIF(BTRIM(p_alt_text), '')
    )

    ON CONFLICT (identity_id, media_type)

    DO UPDATE SET
        storage_path = EXCLUDED.storage_path,
        alt_text = EXCLUDED.alt_text;

    -- The application must delete the old object
    -- through the Storage API after this succeeds.

    RETURN v_previous_path;
END;
$$;


-- ============================================================
-- 17. REMOVE MEDIA REFERENCES
-- ============================================================

CREATE FUNCTION public.remove_portfolio_media(
    p_media_id UUID
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_storage_path TEXT;
BEGIN
    DELETE FROM public.portfolio_media m

    WHERE m.id = p_media_id

      AND public.owns_individual_identity(
          m.identity_id
      )

    RETURNING storage_path INTO v_storage_path;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Media access denied.';
    END IF;

    RETURN v_storage_path;
END;
$$;


CREATE FUNCTION public.remove_identity_media(
    p_identity_id UUID,
    p_media_type public.identity_media_type
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_storage_path TEXT;
BEGIN
    IF NOT public.owns_individual_identity(
        p_identity_id
    ) THEN
        RAISE EXCEPTION 'Identity access denied.';
    END IF;

    DELETE FROM public.identity_media

    WHERE identity_id = p_identity_id
      AND media_type = p_media_type

    RETURNING storage_path INTO v_storage_path;

    RETURN v_storage_path;
END;
$$;


-- ============================================================
-- 18. PUBLIC MEDIA VISIBILITY
-- ============================================================

CREATE FUNCTION public.is_portfolio_media_public(
    p_storage_path TEXT
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.portfolio_media m

        JOIN public.portfolio_projects p
            ON p.id = m.project_id

        WHERE m.storage_path = p_storage_path

          AND p.status = 'published'

          AND public.is_identity_public(
              p.identity_id
          )
    );
$$;


CREATE FUNCTION public.is_identity_media_public(
    p_storage_path TEXT
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.identity_media m

        WHERE m.storage_path = p_storage_path

          AND public.is_identity_public(
              m.identity_id
          )
    );
$$;


-- ============================================================
-- 19. ENABLE ROW LEVEL SECURITY
-- ============================================================

ALTER TABLE public.portfolio_projects
    ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.portfolio_media
    ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.identity_media
    ENABLE ROW LEVEL SECURITY;


-- ============================================================
-- 20. DATABASE TABLE ACCESS POLICIES
-- ============================================================

CREATE POLICY portfolio_projects_select
ON public.portfolio_projects
FOR SELECT
TO authenticated
USING (
    public.can_view_portfolio_project(id)
);


CREATE POLICY portfolio_media_select
ON public.portfolio_media
FOR SELECT
TO authenticated
USING (
    public.can_view_portfolio_project(project_id)
);


CREATE POLICY identity_media_select
ON public.identity_media
FOR SELECT
TO authenticated
USING (
    public.owns_individual_identity(identity_id)
    OR public.is_identity_public(identity_id)
);


-- ============================================================
-- 21. IDENTITY STORAGE POLICIES
-- ============================================================

CREATE POLICY identity_storage_owner_insert
ON storage.objects
FOR INSERT
TO authenticated
WITH CHECK (
    bucket_id = 'identity-media'

    AND public.owns_media_identity(name)

    AND name ~*
        '^[0-9a-f-]+/(avatar|cover)/[0-9a-f-]+\.(jpg|jpeg|png|webp)$'
);


CREATE POLICY identity_storage_owner_select
ON storage.objects
FOR SELECT
TO authenticated
USING (
    bucket_id = 'identity-media'

    AND public.owns_media_identity(name)
);


CREATE POLICY identity_storage_public_select
ON storage.objects
FOR SELECT
TO anon, authenticated
USING (
    bucket_id = 'identity-media'

    AND public.is_identity_media_public(name)
);


CREATE POLICY identity_storage_owner_delete
ON storage.objects
FOR DELETE
TO authenticated
USING (
    bucket_id = 'identity-media'

    AND public.owns_media_identity(name)
);


-- ============================================================
-- 22. PORTFOLIO STORAGE POLICIES
-- ============================================================

CREATE POLICY portfolio_storage_owner_insert
ON storage.objects
FOR INSERT
TO authenticated
WITH CHECK (
    bucket_id = 'portfolio-media'

    AND public.owns_portfolio_media_path(name)

    AND name ~*
        '^[0-9a-f-]+/[0-9a-f-]+/[0-9a-f-]+\.(jpg|jpeg|png|webp)$'
);


CREATE POLICY portfolio_storage_owner_select
ON storage.objects
FOR SELECT
TO authenticated
USING (
    bucket_id = 'portfolio-media'

    AND public.owns_media_identity(name)
);


CREATE POLICY portfolio_storage_public_select
ON storage.objects
FOR SELECT
TO anon, authenticated
USING (
    bucket_id = 'portfolio-media'

    AND public.is_portfolio_media_public(name)
);


CREATE POLICY portfolio_storage_owner_delete
ON storage.objects
FOR DELETE
TO authenticated
USING (
    bucket_id = 'portfolio-media'

    AND public.owns_media_identity(name)
);


-- ============================================================
-- 23. PUBLIC PORTFOLIO RETRIEVAL
-- ============================================================

CREATE FUNCTION public.get_public_portfolio(
    p_handle TEXT
)
RETURNS TABLE (
    project_id UUID,
    title TEXT,
    description TEXT,
    client_name TEXT,
    project_url TEXT,
    start_date DATE,
    end_date DATE,
    featured BOOLEAN,
    published_at TIMESTAMPTZ,
    media JSONB
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT
        p.id,

        p.title,

        p.description,

        p.client_name,

        p.project_url,

        p.start_date,

        p.end_date,

        p.featured,

        p.published_at,

        COALESCE(
            (
                SELECT JSONB_AGG(
                    JSONB_BUILD_OBJECT(
                        'id', m.id,
                        'storage_path', m.storage_path,
                        'alt_text', m.alt_text,
                        'caption', m.caption,
                        'sort_order', m.sort_order
                    )
                    ORDER BY m.sort_order, m.created_at
                )

                FROM public.portfolio_media m
                WHERE m.project_id = p.id
            ),

            '[]'::JSONB
        )

    FROM public.portfolio_projects p

    JOIN public.identities i
        ON i.id = p.identity_id

    WHERE i.handle::TEXT = LOWER(BTRIM(p_handle))

      AND p.status = 'published'

      AND public.is_identity_public(i.id)

    ORDER BY
        p.featured DESC,
        p.sort_order,
        p.published_at DESC,
        p.id;
$$;


-- ============================================================
-- 24. PUBLIC IDENTITY MEDIA RETRIEVAL
-- ============================================================

CREATE FUNCTION public.get_public_identity_media(
    p_handle TEXT
)
RETURNS TABLE (
    media_type public.identity_media_type,
    storage_path TEXT,
    alt_text TEXT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT
        m.media_type,
        m.storage_path,
        m.alt_text

    FROM public.identity_media m

    JOIN public.identities i
        ON i.id = m.identity_id

    WHERE i.handle::TEXT = LOWER(BTRIM(p_handle))

      AND public.is_identity_public(i.id);
$$;


-- ============================================================
-- 25. RESTRICT DIRECT TABLE PERMISSIONS
-- ============================================================

REVOKE ALL ON TABLE
    public.portfolio_projects,
    public.portfolio_media,
    public.identity_media
FROM PUBLIC, anon, authenticated;


GRANT SELECT ON TABLE
    public.portfolio_projects,
    public.portfolio_media,
    public.identity_media
TO authenticated;


-- ============================================================
-- 26. RESTRICT FUNCTION EXECUTION
-- ============================================================

REVOKE ALL ON FUNCTION
    public.set_portfolio_updated_at()
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION
    public.is_identity_public(UUID),
    public.owns_portfolio_project(UUID),
    public.can_view_portfolio_project(UUID),
    public.owns_media_identity(TEXT),
    public.owns_portfolio_media_path(TEXT),
    public.is_portfolio_media_public(TEXT),
    public.is_identity_media_public(TEXT)
FROM PUBLIC, anon, authenticated;


REVOKE ALL ON FUNCTION
    public.create_portfolio_project(
        UUID, TEXT, TEXT, TEXT, TEXT, DATE, DATE
    ),

    public.update_portfolio_project(
        UUID, INTEGER, TEXT, TEXT, TEXT,
        TEXT, DATE, DATE, BOOLEAN, INTEGER
    ),

    public.set_portfolio_project_status(
        UUID, INTEGER, public.project_status
    ),

    public.delete_portfolio_project(
        UUID, INTEGER
    ),

    public.register_portfolio_media(
        UUID, TEXT, TEXT, TEXT, INTEGER
    ),

    public.set_identity_media(
        UUID, public.identity_media_type,
        TEXT, TEXT
    ),

    public.remove_portfolio_media(UUID),

    public.remove_identity_media(
        UUID, public.identity_media_type
    ),

    public.get_public_portfolio(TEXT),

    public.get_public_identity_media(TEXT)

FROM PUBLIC, anon, authenticated;


-- ============================================================
-- 27. AUTHENTICATED FUNCTION PERMISSIONS
-- ============================================================

GRANT EXECUTE ON FUNCTION
    public.is_identity_public(UUID),

    public.owns_portfolio_project(UUID),

    public.can_view_portfolio_project(UUID),

    public.owns_media_identity(TEXT),

    public.owns_portfolio_media_path(TEXT),

    public.create_portfolio_project(
        UUID, TEXT, TEXT, TEXT, TEXT, DATE, DATE
    ),

    public.update_portfolio_project(
        UUID, INTEGER, TEXT, TEXT, TEXT,
        TEXT, DATE, DATE, BOOLEAN, INTEGER
    ),

    public.set_portfolio_project_status(
        UUID, INTEGER, public.project_status
    ),

    public.delete_portfolio_project(
        UUID, INTEGER
    ),

    public.register_portfolio_media(
        UUID, TEXT, TEXT, TEXT, INTEGER
    ),

    public.set_identity_media(
        UUID, public.identity_media_type,
        TEXT, TEXT
    ),

    public.remove_portfolio_media(UUID),

    public.remove_identity_media(
        UUID, public.identity_media_type
    )

TO authenticated;


-- ============================================================
-- 28. PUBLIC FUNCTION PERMISSIONS
-- ============================================================

GRANT EXECUTE ON FUNCTION
    public.is_portfolio_media_public(TEXT),

    public.is_identity_media_public(TEXT),

    public.get_public_portfolio(TEXT),

    public.get_public_identity_media(TEXT)

TO anon, authenticated;


COMMIT;