BEGIN;

-- =====================================================
-- CREATOR CAMPAIGN MEDIA STORAGE
-- =====================================================

INSERT INTO storage.buckets (
    id,
    name,
    public,
    file_size_limit,
    allowed_mime_types
)
VALUES (
    'creator-campaign-media',
    'creator-campaign-media',
    false,
    10485760,
    ARRAY[
        'image/jpeg',
        'image/png',
        'image/webp'
    ]::text[]
);

-- =====================================================
-- SHARED CREATOR CAMPAIGN MEDIA
-- =====================================================

CREATE TABLE public.creator_campaign_media (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    manual_campaign_id uuid
        REFERENCES public.creator_manual_campaigns(id)
        ON DELETE RESTRICT,

    participation_id uuid
        REFERENCES public.campaign_participations(id)
        ON DELETE RESTRICT,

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

    CONSTRAINT creator_campaign_media_single_parent
        CHECK (
            num_nonnulls(
                manual_campaign_id,
                participation_id
            ) = 1
        ),

    CONSTRAINT creator_campaign_media_five_slots
        CHECK (
            sort_order BETWEEN 0 AND 4
        ),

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

-- =====================================================
-- DATABASE-ENFORCED FIVE-IMAGE LIMIT
-- =====================================================

CREATE UNIQUE INDEX creator_campaign_media_manual_slot_idx
ON public.creator_campaign_media (
    manual_campaign_id,
    sort_order
)
WHERE manual_campaign_id IS NOT NULL
  AND status IN ('pending', 'ready');

CREATE UNIQUE INDEX creator_campaign_media_linked_slot_idx
ON public.creator_campaign_media (
    participation_id,
    sort_order
)
WHERE participation_id IS NOT NULL
  AND status IN ('pending', 'ready');

CREATE INDEX creator_campaign_media_pending_idx
ON public.creator_campaign_media (created_at)
WHERE status = 'pending';

ALTER TABLE public.creator_campaign_media
ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.creator_campaign_media
FROM PUBLIC, anon, authenticated, service_role;

-- =====================================================
-- CREATOR OWNERSHIP AND ELIGIBILITY
-- =====================================================

CREATE FUNCTION admin.owns_creator_campaign_media_parent(
    p_manual_campaign_id uuid,
    p_participation_id uuid,
    p_require_writable boolean
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

    SELECT
        p_require_writable IS NOT NULL

        AND num_nonnulls(
            p_manual_campaign_id,
            p_participation_id
        ) = 1

        AND EXISTS (
            SELECT 1

            FROM public.individual_profiles ip

            JOIN public.identities i
              ON i.id = ip.identity_id

            WHERE ip.user_id =
                  public.current_application_user_id()

              AND i.kind = 'individual'

              AND i.status IN ('draft', 'published')

              AND NOT admin.is_content_restricted(
                  'identity',
                  i.id
              )

              AND (
                  (
                      p_manual_campaign_id IS NOT NULL

                      AND EXISTS (
                          SELECT 1

                          FROM public.creator_manual_campaigns c

                          WHERE c.id = p_manual_campaign_id

                            AND c.creator_identity_id =
                                ip.identity_id

                            AND (
                                NOT p_require_writable
                                OR c.status <> 'archived'
                            )
                      )
                  )

                  OR

                  (
                      p_participation_id IS NOT NULL

                      AND EXISTS (
                          SELECT 1

                          FROM public.campaign_participations p

                          WHERE p.id = p_participation_id

                            AND p.creator_identity_id =
                                ip.identity_id

                            AND (
                                NOT p_require_writable

                                OR p.status IN (
                                    'pending',
                                    'accredited'
                                )
                            )
                      )
                  )
              )
        );

$function$;

-- =====================================================
-- RESERVED UPLOAD AUTHORISATION
-- =====================================================

CREATE FUNCTION public.can_upload_creator_campaign_media(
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

        FROM public.creator_campaign_media m

        WHERE m.storage_path = p_storage_path

          AND m.status = 'pending'

          AND m.created_by =
              public.current_application_user_id()

          AND m.created_at >
              now() - interval '1 hour'

          AND admin.owns_creator_campaign_media_parent(
              m.manual_campaign_id,
              m.participation_id,
              true
          )
    );

$function$;

-- =====================================================
-- OWNER READ AUTHORISATION
-- =====================================================

CREATE FUNCTION public.can_read_creator_campaign_media(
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

        FROM public.creator_campaign_media m

        WHERE m.storage_path = p_storage_path

          AND m.status = 'ready'

          AND admin.owns_creator_campaign_media_parent(
              m.manual_campaign_id,
              m.participation_id,
              false
          )
    );

$function$;

-- =====================================================
-- FUNCTION PRIVILEGES
-- =====================================================

REVOKE ALL ON FUNCTION
    admin.owns_creator_campaign_media_parent(
        uuid, uuid, boolean
    )
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION
    public.can_upload_creator_campaign_media(text),
    public.can_read_creator_campaign_media(text)
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION
    public.can_upload_creator_campaign_media(text),
    public.can_read_creator_campaign_media(text)
TO authenticated;

-- =====================================================
-- PRIVATE STORAGE POLICIES
-- =====================================================

CREATE POLICY creator_campaign_media_insert_reserved
ON storage.objects
FOR INSERT
TO authenticated
WITH CHECK (
    bucket_id = 'creator-campaign-media'

    AND public.can_upload_creator_campaign_media(name)
);

CREATE POLICY creator_campaign_media_select_authorised
ON storage.objects
FOR SELECT
TO authenticated
USING (
    bucket_id = 'creator-campaign-media'

    AND public.can_read_creator_campaign_media(name)
);

-- No anonymous access.
-- No client UPDATE or DELETE policies.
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
           'campaign-media',
           'creator-campaign-media'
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
