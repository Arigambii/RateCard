BEGIN;

-- =====================================================
-- RATECARD: CAMPAIGN MEDIA FOUNDATION
-- =====================================================

CREATE TYPE public.campaign_media_status AS ENUM (
    'pending',
    'ready',
    'removed'
);

CREATE TYPE public.campaign_media_kind AS ENUM (
    'cover',
    'gallery'
);

-- =====================================================
-- PRIVATE STORAGE
-- =====================================================

INSERT INTO storage.buckets (
    id,
    name,
    public,
    file_size_limit,
    allowed_mime_types
)
VALUES (
    'campaign-media',
    'campaign-media',
    false,
    10485760,
    ARRAY[
        'image/jpeg',
        'image/png',
        'image/webp'
    ]::text[]
);

-- =====================================================
-- MEDIA METADATA
-- =====================================================

CREATE TABLE public.campaign_media (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    campaign_id uuid NOT NULL
        REFERENCES public.campaigns(id)
        ON DELETE RESTRICT,

    kind public.campaign_media_kind NOT NULL,

    status public.campaign_media_status
        NOT NULL DEFAULT 'pending',

    storage_path text NOT NULL UNIQUE,

    mime_type text NOT NULL,

    byte_size bigint NOT NULL,

    sort_order integer NOT NULL,

    created_by uuid NOT NULL,

    created_at timestamptz NOT NULL DEFAULT now(),

    ready_at timestamptz,

    removed_at timestamptz,

    CHECK (
        mime_type IN (
            'image/jpeg',
            'image/png',
            'image/webp'
        )
    ),

    CHECK (
        byte_size BETWEEN 1 AND 10485760
    ),

    CHECK (
        storage_path =
            id::text ||
            CASE mime_type
                WHEN 'image/jpeg' THEN '.jpg'
                WHEN 'image/png' THEN '.png'
                WHEN 'image/webp' THEN '.webp'
            END
    ),

    CHECK (
        (kind = 'cover' AND sort_order = 0)
        OR
        (kind = 'gallery' AND sort_order BETWEEN 1 AND 9)
    ),

    CHECK (
        (
            status = 'pending'
            AND ready_at IS NULL
            AND removed_at IS NULL
        )
        OR
        (
            status = 'ready'
            AND ready_at IS NOT NULL
            AND removed_at IS NULL
        )
        OR
        (
            status = 'removed'
            AND removed_at IS NOT NULL
        )
    )
);

-- One cover and nine gallery slots.
-- Pending reservations also occupy their assigned slot.

CREATE UNIQUE INDEX campaign_media_active_slot_idx
ON public.campaign_media (
    campaign_id,
    sort_order
)
WHERE status IN ('pending', 'ready');

CREATE INDEX campaign_media_campaign_idx
ON public.campaign_media (
    campaign_id,
    status,
    sort_order
);

CREATE INDEX campaign_media_pending_idx
ON public.campaign_media (
    created_at
)
WHERE status = 'pending';

ALTER TABLE public.campaign_media
ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.campaign_media
FROM PUBLIC, anon, authenticated, service_role;

-- =====================================================
-- RESERVED UPLOAD AUTHORISATION
-- =====================================================

CREATE FUNCTION public.can_upload_campaign_media(
    p_storage_path text
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

    SELECT EXISTS (
        SELECT 1

        FROM public.campaign_media m

        JOIN public.campaigns c
            ON c.id = m.campaign_id

        WHERE m.storage_path = p_storage_path

          AND m.status = 'pending'

          AND m.created_by =
              public.current_application_user_id()

          AND m.created_at >
              now() - interval '1 hour'

          AND c.status <> 'archived'

          AND admin.can_manage_organisation_campaigns(
              c.organisation_id
          )
    );

$function$;

-- =====================================================
-- MANAGEMENT READ AUTHORISATION
-- =====================================================

CREATE FUNCTION public.can_read_campaign_media(
    p_storage_path text
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

    SELECT EXISTS (
        SELECT 1

        FROM public.campaign_media m

        JOIN public.campaigns c
            ON c.id = m.campaign_id

        WHERE m.storage_path = p_storage_path

          AND m.status = 'ready'

          AND admin.can_manage_organisation_campaigns(
              c.organisation_id
          )
    );

$function$;

REVOKE ALL ON FUNCTION
    public.can_upload_campaign_media(text),
    public.can_read_campaign_media(text)
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION
    public.can_upload_campaign_media(text),
    public.can_read_campaign_media(text)
TO authenticated;

-- =====================================================
-- STORAGE POLICIES
-- =====================================================

CREATE POLICY campaign_media_insert_reserved
ON storage.objects
FOR INSERT
TO authenticated
WITH CHECK (
    bucket_id = 'campaign-media'

    AND public.can_upload_campaign_media(name)
);

CREATE POLICY campaign_media_select_authorised
ON storage.objects
FOR SELECT
TO authenticated
USING (
    bucket_id = 'campaign-media'

    AND public.can_read_campaign_media(name)
);

-- No client UPDATE policy.
-- No client DELETE policy.
-- No anonymous access.
-- Uploads must use upsert:false.

-- =====================================================
-- EXTEND EXISTING MEDIA REVALIDATION
-- =====================================================

CREATE OR REPLACE FUNCTION public.revalidate_media_access(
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
           'studio-media',
           'campaign-media'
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
