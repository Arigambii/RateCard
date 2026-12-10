BEGIN;

-- =====================================================
-- MEDIA CLASSIFICATIONS
-- =====================================================

CREATE TYPE public.studio_media_type AS ENUM (
    'image',
    'audio',
    'video'
);

CREATE TYPE public.studio_media_status AS ENUM (
    'pending',
    'ready',
    'removed'
);

-- =====================================================
-- STUDIO ATTACHMENTS
-- =====================================================

CREATE TABLE public.studio_post_media (

    id uuid PRIMARY KEY
        DEFAULT gen_random_uuid(),

    post_id uuid NOT NULL
        REFERENCES public.studio_posts(id)
        ON DELETE CASCADE,

    media_type public.studio_media_type NOT NULL,

    mime_type text NOT NULL,

    storage_path text NOT NULL UNIQUE,

    original_filename text NOT NULL,

    byte_size bigint NOT NULL,

    alt_text text,

    sort_order integer NOT NULL DEFAULT 0,

    status public.studio_media_status
        NOT NULL DEFAULT 'pending',

    created_at timestamptz NOT NULL
        DEFAULT clock_timestamp(),

    ready_at timestamptz,

    removed_at timestamptz,

    CHECK (
        char_length(original_filename)
        BETWEEN 1 AND 255
    ),

    CHECK (
        alt_text IS NULL
        OR char_length(alt_text) <= 1000
    ),

    CHECK (
        sort_order BETWEEN 0 AND 10000
    ),

    CHECK (
        byte_size > 0
    ),

    CHECK (

        (

            media_type = 'image'

            AND mime_type IN (
                'image/jpeg',
                'image/png',
                'image/webp'
            )

            AND byte_size <= 10485760

        )

        OR (

            media_type = 'audio'

            AND mime_type IN (
                'audio/mpeg',
                'audio/mp4',
                'audio/x-m4a',
                'audio/wav',
                'audio/x-wav'
            )

            AND byte_size <= 26214400

        )

        OR (

            media_type = 'video'

            AND mime_type = 'video/mp4'

            AND byte_size <= 52428800

        )

    ),

    CHECK (

        status <> 'ready'

        OR ready_at IS NOT NULL

    ),

    CHECK (

        (status = 'removed')
        = (removed_at IS NOT NULL)

    )

);

CREATE INDEX studio_post_media_post_idx

ON public.studio_post_media (
    post_id,
    status,
    sort_order,
    id
);

ALTER TABLE public.studio_post_media
ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.studio_post_media

FROM PUBLIC, anon, authenticated, service_role;

-- =====================================================
-- PRIVATE STORAGE BUCKET
-- =====================================================

INSERT INTO storage.buckets (

    id,
    name,
    public,
    file_size_limit,
    allowed_mime_types

)

VALUES (

    'studio-media',

    'studio-media',

    false,

    52428800,

    ARRAY[
        'image/jpeg',
        'image/png',
        'image/webp',
        'audio/mpeg',
        'audio/mp4',
        'audio/x-m4a',
        'audio/wav',
        'audio/x-wav',
        'video/mp4'
    ]

);

-- =====================================================
-- INTERNAL POST OWNERSHIP
-- =====================================================

CREATE FUNCTION admin.lock_owned_studio_post(

    p_post_id uuid,

    p_expected_version integer

)
RETURNS public.studio_posts
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE

    v_actor uuid;

    v_post public.studio_posts%ROWTYPE;

BEGIN

    v_actor := admin.require_studio_actor();

    SELECT p.*

    INTO v_post

    FROM public.studio_posts p

    WHERE p.id = p_post_id

      AND p.identity_id = v_actor

    FOR UPDATE;

    IF NOT FOUND THEN

        RAISE EXCEPTION 'Post access denied.'
            USING ERRCODE = '42501';

    END IF;

    IF p_expected_version IS NULL

       OR v_post.version <> p_expected_version THEN

        RAISE EXCEPTION
            'Post has changed. Refresh and try again.'
            USING ERRCODE = '40001';

    END IF;

    IF v_post.status <> 'draft'

       OR v_post.restricted_at IS NOT NULL THEN

        RAISE EXCEPTION
            'Attachments can only be changed on unrestricted drafts.'
            USING ERRCODE = '22023';

    END IF;

    RETURN v_post;

END;

$function$;

-- =====================================================
-- STORAGE UPLOAD AUTHORIZATION
-- =====================================================

CREATE FUNCTION public.can_upload_studio_media(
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

        FROM public.studio_post_media m

        JOIN public.studio_posts p
            ON p.id = m.post_id

        WHERE m.storage_path = p_storage_path

          AND m.status = 'pending'

          AND p.status = 'draft'

          AND p.restricted_at IS NULL

          AND public.owns_individual_identity(
              p.identity_id
          )

          AND public.current_application_user_id()
              IS NOT NULL

          AND NOT admin.is_content_restricted(
              'identity',
              p.identity_id
          )

          AND m.created_at >
              statement_timestamp() - interval '1 hour'

    );

$function$;

-- =====================================================
-- STORAGE RETRIEVAL AUTHORIZATION
-- =====================================================

CREATE FUNCTION public.can_read_studio_media(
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

        FROM public.studio_post_media m

        JOIN public.studio_posts p
            ON p.id = m.post_id

        WHERE m.storage_path = p_storage_path

          AND m.status = 'ready'

          AND (

              (

                  public.current_application_user_id()
                      IS NOT NULL

                  AND public.owns_individual_identity(
                      p.identity_id
                  )

              )

              OR admin.can_view_studio_post(p.id)

          )

    );

$function$;

CREATE POLICY studio_media_insert_reserved

ON storage.objects

FOR INSERT

TO authenticated

WITH CHECK (

    bucket_id = 'studio-media'

    AND public.can_upload_studio_media(name)

);

CREATE POLICY studio_media_select_authorized

ON storage.objects

FOR SELECT

TO anon, authenticated

USING (

    bucket_id = 'studio-media'

    AND public.can_read_studio_media(name)

);

-- No client UPDATE policy.
-- Uploads must use upsert:false.
--
-- No client DELETE policy.
-- Physical object cleanup will be performed
-- by a controlled storage cleanup worker.

-- =====================================================
-- RESERVE AN ATTACHMENT
-- =====================================================

CREATE FUNCTION public.reserve_studio_media(

    p_post_id uuid,

    p_expected_version integer,

    p_filename text,

    p_mime_type text,

    p_byte_size bigint,

    p_alt_text text DEFAULT NULL,

    p_sort_order integer DEFAULT 0

)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE

    v_post public.studio_posts%ROWTYPE;

    v_media public.studio_post_media%ROWTYPE;

    v_id uuid;

    v_type public.studio_media_type;

    v_extension text;

    v_mime text;

    v_filename text;

    v_existing_bytes bigint;

BEGIN

    v_post := admin.lock_owned_studio_post(

        p_post_id,

        p_expected_version

    );

    IF admin.is_content_restricted(
        'identity',
        v_post.identity_id
    ) THEN

        RAISE EXCEPTION 'Identity is restricted.'
            USING ERRCODE = '42501';

    END IF;

    v_filename := btrim(coalesce(p_filename, ''));

    v_mime := lower(
        btrim(coalesce(p_mime_type, ''))
    );

    IF char_length(v_filename)
        NOT BETWEEN 1 AND 255 THEN

        RAISE EXCEPTION 'Invalid filename.'
            USING ERRCODE = '22023';

    END IF;

    IF p_byte_size IS NULL
       OR p_byte_size <= 0 THEN

        RAISE EXCEPTION 'Invalid file size.'
            USING ERRCODE = '22023';

    END IF;

    IF p_sort_order IS NULL

       OR p_sort_order NOT BETWEEN 0 AND 10000 THEN

        RAISE EXCEPTION 'Invalid attachment order.'
            USING ERRCODE = '22023';

    END IF;

    IF p_alt_text IS NOT NULL

       AND char_length(p_alt_text) > 1000 THEN

        RAISE EXCEPTION 'Alternative text is too long.'
            USING ERRCODE = '22023';

    END IF;

    CASE v_mime

        WHEN 'image/jpeg' THEN
            v_type := 'image';
            v_extension := 'jpg';

        WHEN 'image/png' THEN
            v_type := 'image';
            v_extension := 'png';

        WHEN 'image/webp' THEN
            v_type := 'image';
            v_extension := 'webp';

        WHEN 'audio/mpeg' THEN
            v_type := 'audio';
            v_extension := 'mp3';

        WHEN 'audio/mp4' THEN
            v_type := 'audio';
            v_extension := 'm4a';

        WHEN 'audio/x-m4a' THEN
            v_type := 'audio';
            v_extension := 'm4a';

        WHEN 'audio/wav' THEN
            v_type := 'audio';
            v_extension := 'wav';

        WHEN 'audio/x-wav' THEN
            v_type := 'audio';
            v_extension := 'wav';

        WHEN 'video/mp4' THEN
            v_type := 'video';
            v_extension := 'mp4';

        ELSE

            RAISE EXCEPTION 'Unsupported media format.'
                USING ERRCODE = '22023';

    END CASE;

    IF (

        v_type = 'image'
        AND p_byte_size > 10485760

    )

    OR (

        v_type = 'audio'
        AND p_byte_size > 26214400

    )

    OR (

        v_type = 'video'
        AND p_byte_size > 52428800

    ) THEN

        RAISE EXCEPTION 'Media file exceeds its size limit.'
            USING ERRCODE = '22023';

    END IF;

    IF (

        SELECT count(*)

        FROM public.studio_post_media m

        WHERE m.post_id = p_post_id

          AND m.status IN ('pending', 'ready')

    ) >= 10 THEN

        RAISE EXCEPTION
            'A post may contain up to 10 attachments.'
            USING ERRCODE = '22023';

    END IF;

    -- Limit reservation churn while cleanup is pending.

    IF (

        SELECT count(*)

        FROM public.studio_post_media m

        WHERE m.post_id = p_post_id

    ) >= 50 THEN

        RAISE EXCEPTION
            'Attachment reservation limit reached.'
            USING ERRCODE = '22023';

    END IF;

    -- Development quota: 100 MiB reserved per post.
    -- Removed files count until physical cleanup.

    SELECT coalesce(sum(m.byte_size), 0)

    INTO v_existing_bytes

    FROM public.studio_post_media m

    WHERE m.post_id = p_post_id;

    IF v_existing_bytes + p_byte_size > 104857600 THEN

        RAISE EXCEPTION 'Post storage quota exceeded.'
            USING ERRCODE = '22023';

    END IF;

    -- Bound daily reservations per identity.

    IF (

        SELECT coalesce(sum(m.byte_size), 0)

        FROM public.studio_post_media m

        JOIN public.studio_posts p
            ON p.id = m.post_id

        WHERE p.identity_id = v_post.identity_id

          AND m.created_at >
              clock_timestamp() - interval '24 hours'

    ) + p_byte_size > 262144000 THEN

        RAISE EXCEPTION 'Daily media quota exceeded.'
            USING ERRCODE = '22023';

    END IF;

    v_id := gen_random_uuid();

    INSERT INTO public.studio_post_media (

        id,
        post_id,
        media_type,
        mime_type,
        storage_path,
        original_filename,
        byte_size,
        alt_text,
        sort_order

    )

    VALUES (

        v_id,

        p_post_id,

        v_type,

        v_mime,

        v_post.identity_id::text || '/' ||
        p_post_id::text || '/' ||
        v_id::text || '.' || v_extension,

        v_filename,

        p_byte_size,

        nullif(btrim(p_alt_text), ''),

        p_sort_order

    )

    RETURNING * INTO v_media;

    UPDATE public.studio_posts

    SET

        version = version + 1,

        updated_at = clock_timestamp()

    WHERE id = p_post_id

    RETURNING * INTO v_post;

    RETURN jsonb_build_object(

        'media', to_jsonb(v_media),

        'post_version', v_post.version

    );

END;

$function$;

-- =====================================================
-- FINALIZE AN UPLOADED ATTACHMENT
-- =====================================================

CREATE FUNCTION public.finalize_studio_media(

    p_post_id uuid,

    p_expected_version integer,

    p_media_id uuid

)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE

    v_post public.studio_posts%ROWTYPE;

    v_media public.studio_post_media%ROWTYPE;

    v_metadata jsonb;

    v_size bigint;

    v_mime text;

BEGIN

    v_post := admin.lock_owned_studio_post(

        p_post_id,

        p_expected_version

    );

    SELECT m.*

    INTO v_media

    FROM public.studio_post_media m

    WHERE m.id = p_media_id

      AND m.post_id = p_post_id

      AND m.status = 'pending'

    FOR UPDATE;

    IF NOT FOUND THEN

        RAISE EXCEPTION 'Attachment unavailable.'
            USING ERRCODE = '42501';

    END IF;

    IF v_media.created_at <=
        clock_timestamp() - interval '1 hour' THEN

        RAISE EXCEPTION 'Upload reservation expired.'
            USING ERRCODE = '22023';

    END IF;

    SELECT o.metadata

    INTO v_metadata

    FROM storage.objects o

    WHERE o.bucket_id = 'studio-media'

      AND o.name = v_media.storage_path;

    IF NOT FOUND THEN

        RAISE EXCEPTION 'Upload not found.'
            USING ERRCODE = 'P0002';

    END IF;

    IF coalesce(v_metadata->>'size', '')
        !~ '^[0-9]+$' THEN

        RAISE EXCEPTION
            'Unable to validate uploaded file size.'
            USING ERRCODE = '22023';

    END IF;

    v_size := (v_metadata->>'size')::bigint;

    v_mime := lower(
        coalesce(v_metadata->>'mimetype', '')
    );

    IF v_size <> v_media.byte_size

       OR v_mime <> v_media.mime_type THEN

        RAISE EXCEPTION
            'Uploaded file metadata does not match its reservation.'
            USING ERRCODE = '22023';

    END IF;

    UPDATE public.studio_post_media

    SET

        status = 'ready',

        ready_at = clock_timestamp()

    WHERE id = p_media_id

    RETURNING * INTO v_media;

    UPDATE public.studio_posts

    SET

        version = version + 1,

        updated_at = clock_timestamp()

    WHERE id = p_post_id

    RETURNING * INTO v_post;

    RETURN jsonb_build_object(

        'media', to_jsonb(v_media),

        'post_version', v_post.version

    );

END;

$function$;

-- =====================================================
-- REMOVE AN ATTACHMENT LOGICALLY
-- =====================================================

CREATE FUNCTION public.remove_studio_media(

    p_post_id uuid,

    p_expected_version integer,

    p_media_id uuid

)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE

    v_post public.studio_posts%ROWTYPE;

    v_media public.studio_post_media%ROWTYPE;

BEGIN

    v_post := admin.lock_owned_studio_post(

        p_post_id,

        p_expected_version

    );

    UPDATE public.studio_post_media

    SET

        status = 'removed',

        removed_at = clock_timestamp()

    WHERE id = p_media_id

      AND post_id = p_post_id

      AND status IN ('pending', 'ready')

    RETURNING * INTO v_media;

    IF NOT FOUND THEN

        RAISE EXCEPTION 'Attachment unavailable.'
            USING ERRCODE = '42501';

    END IF;

    UPDATE public.studio_posts

    SET

        version = version + 1,

        updated_at = clock_timestamp()

    WHERE id = p_post_id

    RETURNING * INTO v_post;

    RETURN jsonb_build_object(

        'media_id', v_media.id,

        'status', 'removed',

        'post_version', v_post.version

    );

END;

$function$;

-- =====================================================
-- OWNER ATTACHMENT RETRIEVAL
-- =====================================================

CREATE FUNCTION public.get_my_studio_media(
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

BEGIN

    v_actor := admin.get_social_actor();

    IF NOT EXISTS (

        SELECT 1

        FROM public.studio_posts p

        WHERE p.id = p_post_id

          AND p.identity_id = v_actor

    ) THEN

        RAISE EXCEPTION 'Post access denied.'
            USING ERRCODE = '42501';

    END IF;

    RETURN (

        SELECT coalesce(

            jsonb_agg(

                to_jsonb(m)

                ORDER BY m.sort_order, m.id

            ),

            '[]'::jsonb

        )

        FROM public.studio_post_media m

        WHERE m.post_id = p_post_id

          AND m.status <> 'removed'

    );

END;

$function$;

-- =====================================================
-- VIEWER-AUTHORIZED ATTACHMENT RETRIEVAL
-- =====================================================

CREATE FUNCTION public.get_studio_media(
    p_post_id uuid
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

    SELECT coalesce(

        jsonb_agg(

            jsonb_build_object(

                'media_id', m.id,

                'media_type', m.media_type,

                'mime_type', m.mime_type,

                'storage_path', m.storage_path,

                'byte_size', m.byte_size,

                'alt_text', m.alt_text,

                'sort_order', m.sort_order

            )

            ORDER BY m.sort_order, m.id

        ),

        '[]'::jsonb

    )

    FROM public.studio_post_media m

    WHERE m.post_id = p_post_id

      AND m.status = 'ready'

      AND admin.can_view_studio_post(m.post_id);

$function$;

-- =====================================================
-- PUBLICATION INTEGRITY
-- =====================================================

CREATE FUNCTION admin.validate_studio_publication()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$

BEGIN

    IF NEW.status = 'published' THEN

        IF EXISTS (

            SELECT 1

            FROM public.studio_post_media m

            WHERE m.post_id = NEW.id

              AND m.status = 'pending'

        ) THEN

            RAISE EXCEPTION
                'Complete or remove pending attachments before publishing.'
                USING ERRCODE = '22023';

        END IF;

    END IF;

    RETURN NEW;

END;

$function$;

CREATE TRIGGER validate_studio_publication

BEFORE INSERT OR UPDATE

ON public.studio_posts

FOR EACH ROW

EXECUTE FUNCTION admin.validate_studio_publication();

-- =====================================================
-- INTERNAL FUNCTION SECURITY
-- =====================================================

REVOKE ALL ON FUNCTION

    admin.lock_owned_studio_post(uuid, integer),

    admin.validate_studio_publication()

FROM PUBLIC, anon, authenticated, service_role;

-- =====================================================
-- PUBLIC FUNCTION SECURITY
-- =====================================================

REVOKE ALL ON FUNCTION

    public.can_upload_studio_media(text),

    public.can_read_studio_media(text),

    public.reserve_studio_media(
        uuid, integer, text, text,
        bigint, text, integer
    ),

    public.finalize_studio_media(
        uuid, integer, uuid
    ),

    public.remove_studio_media(
        uuid, integer, uuid
    ),

    public.get_my_studio_media(uuid),

    public.get_studio_media(uuid)

FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION

    public.can_upload_studio_media(text),

    public.reserve_studio_media(
        uuid, integer, text, text,
        bigint, text, integer
    ),

    public.finalize_studio_media(
        uuid, integer, uuid
    ),

    public.remove_studio_media(
        uuid, integer, uuid
    ),

    public.get_my_studio_media(uuid)

TO authenticated;

GRANT EXECUTE ON FUNCTION

    public.can_read_studio_media(text),

    public.get_studio_media(uuid)

TO anon, authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
