BEGIN;

-- =====================================================
-- LOCK AND VALIDATE CAMPAIGN
-- =====================================================

CREATE FUNCTION admin.lock_campaign_for_media(
    p_organisation_id uuid,
    p_campaign_id uuid,
    p_expected_version integer
)
RETURNS public.campaigns
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
    v_campaign public.campaigns%ROWTYPE;
BEGIN
    PERFORM admin.require_campaign_manager(
        p_organisation_id
    );

    SELECT c.*
    INTO v_campaign
    FROM public.campaigns c
    WHERE c.id = p_campaign_id
      AND c.organisation_id = p_organisation_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Campaign unavailable.'
            USING ERRCODE = '42501';
    END IF;

    IF p_expected_version IS DISTINCT FROM
        v_campaign.version
    THEN
        RAISE EXCEPTION 'Campaign has changed. Refresh and retry.'
            USING ERRCODE = '40001';
    END IF;

    IF v_campaign.status = 'archived' THEN
        RAISE EXCEPTION 'Archived campaigns cannot be modified.'
            USING ERRCODE = '22023';
    END IF;

    RETURN v_campaign;
END;
$function$;

-- =====================================================
-- RESERVE IMAGE UPLOAD
-- =====================================================

CREATE FUNCTION public.reserve_campaign_media(
    p_organisation_id uuid,
    p_campaign_id uuid,
    p_expected_version integer,
    p_kind public.campaign_media_kind,
    p_sort_order integer,
    p_mime_type text,
    p_byte_size bigint
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
    v_campaign public.campaigns%ROWTYPE;
    v_media public.campaign_media%ROWTYPE;
    v_id uuid := gen_random_uuid();
    v_extension text;
    v_actor uuid;
BEGIN
    v_campaign := admin.lock_campaign_for_media(
        p_organisation_id,
        p_campaign_id,
        p_expected_version
    );

    v_actor := public.current_application_user_id();

    IF p_kind IS NULL
       OR p_sort_order IS NULL
       OR p_byte_size IS NULL
       OR p_byte_size NOT BETWEEN 1 AND 10485760
    THEN
        RAISE EXCEPTION 'Invalid image reservation.'
            USING ERRCODE = '22023';
    END IF;

    IF NOT (
        (p_kind = 'cover' AND p_sort_order = 0)
        OR
        (p_kind = 'gallery' AND p_sort_order BETWEEN 1 AND 9)
    ) THEN
        RAISE EXCEPTION 'Invalid image slot.'
            USING ERRCODE = '22023';
    END IF;

    v_extension := CASE p_mime_type
        WHEN 'image/jpeg' THEN '.jpg'
        WHEN 'image/png' THEN '.png'
        WHEN 'image/webp' THEN '.webp'
        ELSE NULL
    END;

    IF v_extension IS NULL THEN
        RAISE EXCEPTION 'Unsupported image format.'
            USING ERRCODE = '22023';
    END IF;

    -- Release expired reservations logically.
    -- Physical storage cleanup is handled separately.

    UPDATE public.campaign_media
    SET status = 'removed',
        removed_at = clock_timestamp()
    WHERE campaign_id = p_campaign_id
      AND status = 'pending'
      AND created_at <= now() - interval '1 hour';

    -- Limit repeated uploads, including removed images.

    IF (
        SELECT count(*)
        FROM public.campaign_media m
        JOIN public.campaigns c
            ON c.id = m.campaign_id
        WHERE c.organisation_id = p_organisation_id
          AND m.created_at > now() - interval '24 hours'
    ) >= 100 THEN
        RAISE EXCEPTION 'Daily organisation upload allowance reached.'
            USING ERRCODE = '22023';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.campaign_media
        WHERE campaign_id = p_campaign_id
          AND sort_order = p_sort_order
          AND status IN ('pending', 'ready')
    ) THEN
        RAISE EXCEPTION 'Image slot already occupied.'
            USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.campaign_media (
        id,
        campaign_id,
        kind,
        status,
        storage_path,
        mime_type,
        byte_size,
        sort_order,
        created_by
    )
    VALUES (
        v_id,
        p_campaign_id,
        p_kind,
        'pending',
        v_id::text || v_extension,
        p_mime_type,
        p_byte_size,
        p_sort_order,
        v_actor
    )
    RETURNING * INTO v_media;

    UPDATE public.campaigns
    SET version = version + 1,
        updated_at = clock_timestamp()
    WHERE id = p_campaign_id
    RETURNING * INTO v_campaign;

    RETURN jsonb_build_object(
        'media', to_jsonb(v_media),
        'campaign_version', v_campaign.version
    );
END;
$function$;

-- =====================================================
-- FINALISE IMAGE UPLOAD
-- =====================================================

CREATE FUNCTION public.finalize_campaign_media(
    p_organisation_id uuid,
    p_campaign_id uuid,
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
    v_campaign public.campaigns%ROWTYPE;
    v_media public.campaign_media%ROWTYPE;
    v_metadata jsonb;
BEGIN
    v_campaign := admin.lock_campaign_for_media(
        p_organisation_id,
        p_campaign_id,
        p_expected_version
    );

    SELECT m.*
    INTO v_media
    FROM public.campaign_media m
    WHERE m.id = p_media_id
      AND m.campaign_id = p_campaign_id
      AND m.status = 'pending'
      AND m.created_by =
          public.current_application_user_id()
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Image reservation unavailable.'
            USING ERRCODE = '42501';
    END IF;

    IF v_media.created_at <=
        clock_timestamp() - interval '1 hour'
    THEN
        RAISE EXCEPTION 'Image reservation expired.'
            USING ERRCODE = '22023';
    END IF;

    SELECT o.metadata
    INTO v_metadata
    FROM storage.objects o
    WHERE o.bucket_id = 'campaign-media'
      AND o.name = v_media.storage_path;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Uploaded image not found.'
            USING ERRCODE = 'P0002';
    END IF;

    IF coalesce(v_metadata->>'size', '')
        !~ '^[0-9]{1,12}$'
    THEN
        RAISE EXCEPTION 'Invalid uploaded image size.'
            USING ERRCODE = '22023';
    END IF;

    IF (v_metadata->>'size')::bigint
            IS DISTINCT FROM v_media.byte_size
       OR lower(coalesce(v_metadata->>'mimetype', ''))
            IS DISTINCT FROM v_media.mime_type
    THEN
        RAISE EXCEPTION 'Uploaded image metadata mismatch.'
            USING ERRCODE = '22023';
    END IF;

    UPDATE public.campaign_media
    SET status = 'ready',
        ready_at = clock_timestamp()
    WHERE id = p_media_id
    RETURNING * INTO v_media;

    UPDATE public.campaigns
    SET version = version + 1,
        updated_at = clock_timestamp()
    WHERE id = p_campaign_id
    RETURNING * INTO v_campaign;

    RETURN jsonb_build_object(
        'media', to_jsonb(v_media),
        'campaign_version', v_campaign.version
    );
END;
$function$;

-- =====================================================
-- REMOVE IMAGE LOGICALLY
-- =====================================================

CREATE FUNCTION public.remove_campaign_media(
    p_organisation_id uuid,
    p_campaign_id uuid,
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
    v_campaign public.campaigns%ROWTYPE;
    v_media public.campaign_media%ROWTYPE;
BEGIN
    v_campaign := admin.lock_campaign_for_media(
        p_organisation_id,
        p_campaign_id,
        p_expected_version
    );

    UPDATE public.campaign_media
    SET status = 'removed',
        removed_at = clock_timestamp()
    WHERE id = p_media_id
      AND campaign_id = p_campaign_id
      AND status IN ('pending', 'ready')
    RETURNING * INTO v_media;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Campaign image unavailable.'
            USING ERRCODE = '42501';
    END IF;

    UPDATE public.campaigns
    SET version = version + 1,
        updated_at = clock_timestamp()
    WHERE id = p_campaign_id
    RETURNING * INTO v_campaign;

    RETURN jsonb_build_object(
        'media_id', v_media.id,
        'status', v_media.status,
        'campaign_version', v_campaign.version
    );
END;
$function$;

-- =====================================================
-- LIST CAMPAIGN IMAGES
-- =====================================================

CREATE FUNCTION public.get_campaign_media(
    p_organisation_id uuid,
    p_campaign_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
    v_version integer;
    v_items jsonb;
BEGIN
    IF NOT admin.can_manage_organisation_campaigns(
        p_organisation_id
    ) THEN
        RAISE EXCEPTION 'Campaign access denied.'
            USING ERRCODE = '42501';
    END IF;

    SELECT c.version
    INTO v_version
    FROM public.campaigns c
    WHERE c.id = p_campaign_id
      AND c.organisation_id = p_organisation_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Campaign unavailable.'
            USING ERRCODE = '42501';
    END IF;

    SELECT coalesce(
        jsonb_agg(
            jsonb_build_object(
                'id', m.id,
                'kind', m.kind,
                'status', m.status,
                'storage_path', m.storage_path,
                'mime_type', m.mime_type,
                'byte_size', m.byte_size,
                'sort_order', m.sort_order,
                'created_at', m.created_at,
                'ready_at', m.ready_at
            )
            ORDER BY m.sort_order
        ),
        '[]'::jsonb
    )
    INTO v_items
    FROM public.campaign_media m
    WHERE m.campaign_id = p_campaign_id
      AND m.status IN ('pending', 'ready');

    RETURN jsonb_build_object(
        'campaign_id', p_campaign_id,
        'campaign_version', v_version,
        'items', v_items
    );
END;
$function$;

-- =====================================================
-- EXECUTION PRIVILEGES
-- =====================================================

REVOKE ALL ON FUNCTION
    admin.lock_campaign_for_media(uuid,uuid,integer)
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION
    public.reserve_campaign_media(
        uuid,uuid,integer,
        public.campaign_media_kind,
        integer,text,bigint
    ),
    public.finalize_campaign_media(uuid,uuid,integer,uuid),
    public.remove_campaign_media(uuid,uuid,integer,uuid),
    public.get_campaign_media(uuid,uuid)
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION
    public.reserve_campaign_media(
        uuid,uuid,integer,
        public.campaign_media_kind,
        integer,text,bigint
    ),
    public.finalize_campaign_media(uuid,uuid,integer,uuid),
    public.remove_campaign_media(uuid,uuid,integer,uuid),
    public.get_campaign_media(uuid,uuid)
TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
