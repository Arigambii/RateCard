BEGIN;

-- =====================================================
-- LOCK AND VALIDATE CAMPAIGN OWNERSHIP
-- =====================================================

CREATE FUNCTION admin.lock_creator_campaign_media_parent(
    p_manual_campaign_id uuid,
    p_participation_id uuid,
    p_require_writable boolean
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
    v_actor uuid;
BEGIN
    v_actor := public.current_application_user_id();

    IF v_actor IS NULL
       OR NOT admin.owns_creator_campaign_media_parent(
           p_manual_campaign_id,
           p_participation_id,
           p_require_writable
       )
    THEN
        RAISE EXCEPTION 'Campaign access denied.'
            USING ERRCODE = '42501';
    END IF;

    PERFORM 1
    FROM public.users
    WHERE id = v_actor
    FOR UPDATE;

    IF p_manual_campaign_id IS NOT NULL THEN
        PERFORM 1
        FROM public.creator_manual_campaigns
        WHERE id = p_manual_campaign_id
        FOR UPDATE;
    ELSE
        PERFORM 1
        FROM public.campaign_participations
        WHERE id = p_participation_id
        FOR UPDATE;
    END IF;

    IF public.current_application_user_id()
           IS DISTINCT FROM v_actor
       OR NOT admin.owns_creator_campaign_media_parent(
           p_manual_campaign_id,
           p_participation_id,
           p_require_writable
       )
    THEN
        RAISE EXCEPTION 'Campaign access denied.'
            USING ERRCODE = '42501';
    END IF;

    RETURN v_actor;
END;
$function$;

-- =====================================================
-- EXPLICIT MEDIA RESPONSE
-- =====================================================

CREATE FUNCTION admin.creator_campaign_media_record(
    p_media_id uuid
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
    SELECT jsonb_build_object(
        'id', m.id,
        'manual_campaign_id', m.manual_campaign_id,
        'participation_id', m.participation_id,
        'status', m.status,
        'storage_path', m.storage_path,
        'mime_type', m.mime_type,
        'byte_size', m.byte_size,
        'sort_order', m.sort_order,
        'created_at', m.created_at,
        'ready_at', m.ready_at
    )
    FROM public.creator_campaign_media m
    WHERE m.id = p_media_id;
$function$;

-- =====================================================
-- RESERVE AN IMAGE SLOT
-- =====================================================

CREATE FUNCTION public.reserve_creator_campaign_media(
    p_manual_campaign_id uuid,
    p_participation_id uuid,
    p_mime_type text,
    p_byte_size bigint
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
    v_actor uuid;
    v_media_id uuid := gen_random_uuid();
    v_slot integer;
    v_extension text;
BEGIN
    v_actor := admin.lock_creator_campaign_media_parent(
        p_manual_campaign_id,
        p_participation_id,
        true
    );

    IF p_mime_type IS NULL
       OR p_mime_type NOT IN (
           'image/jpeg',
           'image/png',
           'image/webp'
       )
       OR p_byte_size IS NULL
       OR p_byte_size NOT BETWEEN 1 AND 10485760
    THEN
        RAISE EXCEPTION 'Invalid image format or size.'
            USING ERRCODE = '22023';
    END IF;

    -- Prevent excessive reservation churn.
    IF (
        SELECT count(*)
        FROM public.creator_campaign_media
        WHERE created_by = v_actor
          AND created_at >= now() - interval '24 hours'
    ) >= 50
    THEN
        RAISE EXCEPTION 'Daily campaign upload limit reached.'
            USING ERRCODE = '54000';
    END IF;

    -- Expired reservations no longer occupy active slots.
    UPDATE public.creator_campaign_media
    SET status = 'removed',
        removed_at = now()
    WHERE manual_campaign_id
              IS NOT DISTINCT FROM p_manual_campaign_id
      AND participation_id
              IS NOT DISTINCT FROM p_participation_id
      AND status = 'pending'
      AND created_at <= now() - interval '1 hour';

    -- Find the first available slot.
    SELECT s.slot
    INTO v_slot
    FROM generate_series(0, 4) AS s(slot)
    WHERE NOT EXISTS (
        SELECT 1
        FROM public.creator_campaign_media m
        WHERE m.manual_campaign_id
                  IS NOT DISTINCT FROM p_manual_campaign_id
          AND m.participation_id
                  IS NOT DISTINCT FROM p_participation_id
          AND m.sort_order = s.slot
          AND m.status IN ('pending', 'ready')
    )
    ORDER BY s.slot
    LIMIT 1;

    IF v_slot IS NULL THEN
        RAISE EXCEPTION 'Maximum five images per campaign.'
            USING ERRCODE = '22023';
    END IF;

    v_extension := CASE p_mime_type
        WHEN 'image/jpeg' THEN '.jpg'
        WHEN 'image/png' THEN '.png'
        WHEN 'image/webp' THEN '.webp'
    END;

    INSERT INTO public.creator_campaign_media (
        id,
        manual_campaign_id,
        participation_id,
        status,
        storage_path,
        mime_type,
        byte_size,
        sort_order,
        created_by
    )
    VALUES (
        v_media_id,
        p_manual_campaign_id,
        p_participation_id,
        'pending',
        v_media_id::text || v_extension,
        p_mime_type,
        p_byte_size,
        v_slot,
        v_actor
    );

    RETURN admin.creator_campaign_media_record(v_media_id);
END;
$function$;

-- =====================================================
-- FINALISE A COMPLETED STORAGE UPLOAD
-- =====================================================

CREATE FUNCTION public.finalize_creator_campaign_media(
    p_manual_campaign_id uuid,
    p_participation_id uuid,
    p_media_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
    v_actor uuid;
    v_media public.creator_campaign_media%ROWTYPE;
    v_metadata jsonb;
BEGIN
    v_actor := admin.lock_creator_campaign_media_parent(
        p_manual_campaign_id,
        p_participation_id,
        true
    );

    SELECT *
    INTO v_media
    FROM public.creator_campaign_media
    WHERE id = p_media_id
      AND manual_campaign_id
              IS NOT DISTINCT FROM p_manual_campaign_id
      AND participation_id
              IS NOT DISTINCT FROM p_participation_id
    FOR UPDATE;

    IF NOT FOUND
       OR v_media.created_by IS DISTINCT FROM v_actor
    THEN
        RAISE EXCEPTION 'Media access denied.'
            USING ERRCODE = '42501';
    END IF;

    -- Safe retry after an already successful finalisation.
    IF v_media.status = 'ready' THEN
        RETURN admin.creator_campaign_media_record(
            p_media_id
        );
    END IF;

    IF v_media.status <> 'pending'
       OR v_media.created_at <= now() - interval '1 hour'
    THEN
        RAISE EXCEPTION 'Upload reservation expired or invalid.'
            USING ERRCODE = '22023';
    END IF;

    SELECT metadata
    INTO v_metadata
    FROM storage.objects
    WHERE bucket_id = 'creator-campaign-media'
      AND name = v_media.storage_path;

    IF NOT FOUND
       OR v_metadata IS NULL
    THEN
        RAISE EXCEPTION 'Uploaded image not found.'
            USING ERRCODE = '22023';
    END IF;

    IF (v_metadata->>'size') IS NULL
       OR (v_metadata->>'size') !~ '^[0-9]+$'
    THEN
        RAISE EXCEPTION 'Invalid uploaded image metadata.'
            USING ERRCODE = '22023';
    END IF;

    IF (v_metadata->>'size')::numeric
           IS DISTINCT FROM v_media.byte_size::numeric
       OR (v_metadata->>'mimetype')
           IS DISTINCT FROM v_media.mime_type
    THEN
        RAISE EXCEPTION 'Uploaded image does not match reservation.'
            USING ERRCODE = '22023';
    END IF;

    UPDATE public.creator_campaign_media
    SET status = 'ready',
        ready_at = now()
    WHERE id = p_media_id;

    RETURN admin.creator_campaign_media_record(p_media_id);
END;
$function$;

-- =====================================================
-- RETRIEVE CREATOR CAMPAIGN IMAGES
-- =====================================================

CREATE FUNCTION public.get_creator_campaign_media(
    p_manual_campaign_id uuid,
    p_participation_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
    IF NOT admin.owns_creator_campaign_media_parent(
        p_manual_campaign_id,
        p_participation_id,
        false
    )
    THEN
        RAISE EXCEPTION 'Campaign access denied.'
            USING ERRCODE = '42501';
    END IF;

    RETURN COALESCE(
        (
            SELECT jsonb_agg(
                admin.creator_campaign_media_record(m.id)
                ORDER BY m.sort_order
            )
            FROM public.creator_campaign_media m
            WHERE m.manual_campaign_id
                      IS NOT DISTINCT FROM p_manual_campaign_id
              AND m.participation_id
                      IS NOT DISTINCT FROM p_participation_id
              AND (
                  m.status = 'ready'
                  OR (
                      m.status = 'pending'
                      AND m.created_at >
                          now() - interval '1 hour'
                  )
              )
        ),
        '[]'::jsonb
    );
END;
$function$;

-- =====================================================
-- REMOVE AN IMAGE OR CANCEL A RESERVATION
-- =====================================================

CREATE FUNCTION public.remove_creator_campaign_media(
    p_manual_campaign_id uuid,
    p_participation_id uuid,
    p_media_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
    v_media public.creator_campaign_media%ROWTYPE;
BEGIN
    -- Owners may remove their evidence even after
    -- archiving or losing campaign accreditation.
    PERFORM admin.lock_creator_campaign_media_parent(
        p_manual_campaign_id,
        p_participation_id,
        false
    );

    SELECT *
    INTO v_media
    FROM public.creator_campaign_media
    WHERE id = p_media_id
      AND manual_campaign_id
              IS NOT DISTINCT FROM p_manual_campaign_id
      AND participation_id
              IS NOT DISTINCT FROM p_participation_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Media access denied.'
            USING ERRCODE = '42501';
    END IF;

    IF v_media.status <> 'removed' THEN
        UPDATE public.creator_campaign_media
        SET status = 'removed',
            removed_at = now()
        WHERE id = p_media_id;
    END IF;

    RETURN admin.creator_campaign_media_record(p_media_id);
END;
$function$;

-- =====================================================
-- REORDER ALL READY IMAGES ATOMICALLY
-- =====================================================

CREATE FUNCTION public.reorder_creator_campaign_media(
    p_manual_campaign_id uuid,
    p_participation_id uuid,
    p_expected_order uuid[],
    p_new_order uuid[]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
    v_current_order uuid[];
BEGIN
    PERFORM admin.lock_creator_campaign_media_parent(
        p_manual_campaign_id,
        p_participation_id,
        true
    );

    IF p_expected_order IS NULL
       OR p_new_order IS NULL
       OR cardinality(p_new_order) NOT BETWEEN 1 AND 5
       OR cardinality(p_expected_order) <>
          cardinality(p_new_order)
       OR array_ndims(p_new_order) IS DISTINCT FROM 1
       OR array_ndims(p_expected_order) IS DISTINCT FROM 1
       OR array_position(p_new_order, NULL) IS NOT NULL
       OR array_position(p_expected_order, NULL) IS NOT NULL
    THEN
        RAISE EXCEPTION 'Invalid image order.'
            USING ERRCODE = '22023';
    END IF;

    UPDATE public.creator_campaign_media
    SET status = 'removed',
        removed_at = now()
    WHERE manual_campaign_id
              IS NOT DISTINCT FROM p_manual_campaign_id
      AND participation_id
              IS NOT DISTINCT FROM p_participation_id
      AND status = 'pending'
      AND created_at <= now() - interval '1 hour';

    IF EXISTS (
        SELECT 1
        FROM public.creator_campaign_media
        WHERE manual_campaign_id
                  IS NOT DISTINCT FROM p_manual_campaign_id
          AND participation_id
                  IS NOT DISTINCT FROM p_participation_id
          AND status = 'pending'
    ) THEN
        RAISE EXCEPTION 'Finish pending uploads before reordering.'
            USING ERRCODE = '22023';
    END IF;

    SELECT COALESCE(
        array_agg(id ORDER BY sort_order),
        ARRAY[]::uuid[]
    )
    INTO v_current_order
    FROM public.creator_campaign_media
    WHERE manual_campaign_id
              IS NOT DISTINCT FROM p_manual_campaign_id
      AND participation_id
              IS NOT DISTINCT FROM p_participation_id
      AND status = 'ready';

    IF v_current_order IS DISTINCT FROM p_expected_order THEN
        RAISE EXCEPTION 'Campaign images changed. Refresh and retry.'
            USING ERRCODE = '40001';
    END IF;

    IF cardinality(v_current_order) <>
           cardinality(p_new_order)
       OR NOT v_current_order @> p_new_order
       OR NOT p_new_order @> v_current_order
    THEN
        RAISE EXCEPTION 'Invalid image selection.'
            USING ERRCODE = '22023';
    END IF;

    -- Temporarily release unique slots inside this
    -- transaction. No intermediate state is committed.
    UPDATE public.creator_campaign_media
    SET status = 'removed',
        removed_at = now()
    WHERE id = ANY(v_current_order);

    UPDATE public.creator_campaign_media m
    SET status = 'ready',
        removed_at = NULL,
        sort_order = (ordered.position - 1)::integer
    FROM unnest(p_new_order)
        WITH ORDINALITY AS ordered(media_id, position)
    WHERE m.id = ordered.media_id;

    RETURN public.get_creator_campaign_media(
        p_manual_campaign_id,
        p_participation_id
    );
END;
$function$;

-- =====================================================
-- FUNCTION PERMISSIONS
-- =====================================================

REVOKE ALL ON FUNCTION
    admin.lock_creator_campaign_media_parent(
        uuid, uuid, boolean
    ),
    admin.creator_campaign_media_record(uuid)
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION
    public.reserve_creator_campaign_media(
        uuid, uuid, text, bigint
    ),
    public.finalize_creator_campaign_media(
        uuid, uuid, uuid
    ),
    public.get_creator_campaign_media(
        uuid, uuid
    ),
    public.remove_creator_campaign_media(
        uuid, uuid, uuid
    ),
    public.reorder_creator_campaign_media(
        uuid, uuid, uuid[], uuid[]
    )
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION
    public.reserve_creator_campaign_media(
        uuid, uuid, text, bigint
    ),
    public.finalize_creator_campaign_media(
        uuid, uuid, uuid
    ),
    public.get_creator_campaign_media(
        uuid, uuid
    ),
    public.remove_creator_campaign_media(
        uuid, uuid, uuid
    ),
    public.reorder_creator_campaign_media(
        uuid, uuid, uuid[], uuid[]
    )
TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
