BEGIN;

-- =====================================================
-- CREATOR ELIGIBILITY
-- =====================================================

CREATE FUNCTION admin.manual_campaign_creator(
    p_lock boolean DEFAULT false
)
RETURNS uuid
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
    v_actor uuid;
    v_identity uuid;
BEGIN
    v_actor := public.current_application_user_id();

    IF v_actor IS NULL THEN
        RAISE EXCEPTION 'An active account is required.'
            USING ERRCODE = '42501';
    END IF;

    IF p_lock THEN
        PERFORM 1
        FROM public.users
        WHERE id = v_actor
        FOR UPDATE;

        IF public.current_application_user_id()
            IS DISTINCT FROM v_actor
        THEN
            RAISE EXCEPTION 'Account access changed.'
                USING ERRCODE = '42501';
        END IF;
    END IF;

    SELECT ip.identity_id
    INTO v_identity
    FROM public.individual_profiles ip
    JOIN public.identities i
        ON i.id = ip.identity_id
    WHERE ip.user_id = v_actor
      AND i.kind = 'individual'
      AND i.status IN ('draft', 'published')
      AND NOT admin.is_content_restricted(
          'identity',
          i.id
      );

    IF v_identity IS NULL THEN
        RAISE EXCEPTION
            'An eligible creator profile is required.'
            USING ERRCODE = '42501';
    END IF;

    RETURN v_identity;
END;
$function$;

-- =====================================================
-- EXPLICIT OWNER DATA PROJECTION
-- =====================================================

CREATE FUNCTION admin.manual_campaign_record(
    p_campaign_id uuid
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
    SELECT jsonb_build_object(
        'id', c.id,
        'creator_identity_id', c.creator_identity_id,
        'name', c.name,
        'description', c.description,
        'hashtag', c.hashtag,
        'brand_name', c.brand_name,
        'creator_role', c.creator_role,
        'start_date', c.start_date,
        'end_date', c.end_date,
        'show_dates', c.show_dates,
        'visibility', c.visibility,
        'status', c.status,
        'version', c.version,
        'created_at', c.created_at,
        'updated_at', c.updated_at,
        'source', 'manual',
        'accreditation_valid', false,
        'platforms', coalesce(
            (
                SELECT jsonb_agg(
                    cp.platform_code
                    ORDER BY cp.platform_code
                )
                FROM public.creator_manual_campaign_platforms cp
                WHERE cp.campaign_id = c.id
            ),
            '[]'::jsonb
        )
    )
    FROM public.creator_manual_campaigns c
    WHERE c.id = p_campaign_id;
$function$;

-- =====================================================
-- INPUT VALIDATION
-- =====================================================

CREATE FUNCTION admin.validate_manual_campaign(
    p_name text,
    p_description text,
    p_hashtag text,
    p_brand_name text,
    p_creator_role text,
    p_start_date date,
    p_end_date date,
    p_show_dates boolean
)
RETURNS void
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $function$
BEGIN
    IF p_name IS NULL
       OR char_length(btrim(p_name)) NOT BETWEEN 1 AND 150
       OR char_length(p_description) > 5000
       OR char_length(p_brand_name) > 150
       OR char_length(p_creator_role) > 150
       OR p_show_dates IS NULL
    THEN
        RAISE EXCEPTION 'Invalid campaign details.'
            USING ERRCODE = '22023';
    END IF;

    IF nullif(btrim(p_hashtag), '') IS NOT NULL
       AND btrim(p_hashtag) !~ '^#[[:alnum:]_]{1,100}$'
    THEN
        RAISE EXCEPTION 'Invalid campaign hashtag.'
            USING ERRCODE = '22023';
    END IF;

    IF p_end_date IS NOT NULL
       AND (
           p_start_date IS NULL
           OR p_end_date < p_start_date
       )
    THEN
        RAISE EXCEPTION 'Invalid campaign dates.'
            USING ERRCODE = '22023';
    END IF;
END;
$function$;

-- =====================================================
-- CREATE MANUAL CAMPAIGN
-- =====================================================

CREATE FUNCTION public.create_manual_campaign(
    p_name text,
    p_description text DEFAULT NULL,
    p_hashtag text DEFAULT NULL,
    p_brand_name text DEFAULT NULL,
    p_creator_role text DEFAULT NULL,
    p_start_date date DEFAULT NULL,
    p_end_date date DEFAULT NULL,
    p_show_dates boolean DEFAULT false,
    p_platforms text[] DEFAULT ARRAY[]::text[]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
    v_identity uuid;
    v_campaign uuid;
    v_platforms text[];
BEGIN
    v_identity := admin.manual_campaign_creator(true);

    PERFORM admin.validate_manual_campaign(
        p_name,
        p_description,
        p_hashtag,
        p_brand_name,
        p_creator_role,
        p_start_date,
        p_end_date,
        p_show_dates
    );

    v_platforms :=
        admin.validate_campaign_platforms(p_platforms);

    -- Provisional abuse-prevention limit.
    IF (
        SELECT count(*)
        FROM public.creator_manual_campaigns c
        WHERE c.creator_identity_id = v_identity
          AND c.created_at >= now() - interval '24 hours'
    ) >= 50
    THEN
        RAISE EXCEPTION 'Daily campaign creation limit reached.'
            USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.creator_manual_campaigns (
        creator_identity_id,
        name,
        description,
        hashtag,
        brand_name,
        creator_role,
        start_date,
        end_date,
        show_dates,
        visibility,
        status
    )
    VALUES (
        v_identity,
        btrim(p_name),
        nullif(btrim(p_description), ''),
        nullif(btrim(p_hashtag), ''),
        nullif(btrim(p_brand_name), ''),
        nullif(btrim(p_creator_role), ''),
        p_start_date,
        p_end_date,
        p_show_dates,
        'private',
        'published'
    )
    RETURNING id INTO v_campaign;

    INSERT INTO public.creator_manual_campaign_platforms (
        campaign_id,
        platform_code
    )
    SELECT v_campaign, x.code
    FROM unnest(v_platforms) AS x(code);

    RETURN admin.manual_campaign_record(v_campaign);
END;
$function$;

-- =====================================================
-- UPDATE MANUAL CAMPAIGN
-- =====================================================

CREATE FUNCTION public.update_manual_campaign(
    p_campaign_id uuid,
    p_expected_version integer,
    p_name text,
    p_description text,
    p_hashtag text,
    p_brand_name text,
    p_creator_role text,
    p_start_date date,
    p_end_date date,
    p_show_dates boolean,
    p_platforms text[]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
    v_identity uuid;
    v_campaign public.creator_manual_campaigns%ROWTYPE;
    v_platforms text[];
BEGIN
    v_identity := admin.manual_campaign_creator(true);

    SELECT c.*
    INTO v_campaign
    FROM public.creator_manual_campaigns c
    WHERE c.id = p_campaign_id
      AND c.creator_identity_id = v_identity
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Campaign unavailable.'
            USING ERRCODE = '42501';
    END IF;

    IF p_expected_version
        IS DISTINCT FROM v_campaign.version
    THEN
        RAISE EXCEPTION 'Campaign version changed.'
            USING ERRCODE = '40001';
    END IF;

    IF v_campaign.status = 'archived' THEN
        RAISE EXCEPTION 'Archived campaigns cannot be edited.'
            USING ERRCODE = '22023';
    END IF;

    PERFORM admin.validate_manual_campaign(
        p_name,
        p_description,
        p_hashtag,
        p_brand_name,
        p_creator_role,
        p_start_date,
        p_end_date,
        p_show_dates
    );

    v_platforms :=
        admin.validate_campaign_platforms(p_platforms);

    UPDATE public.creator_manual_campaigns
    SET
        name = btrim(p_name),
        description = nullif(btrim(p_description), ''),
        hashtag = nullif(btrim(p_hashtag), ''),
        brand_name = nullif(btrim(p_brand_name), ''),
        creator_role = nullif(btrim(p_creator_role), ''),
        start_date = p_start_date,
        end_date = p_end_date,
        show_dates = p_show_dates,
        version = version + 1,
        updated_at = now()
    WHERE id = v_campaign.id;

    DELETE FROM public.creator_manual_campaign_platforms
    WHERE campaign_id = v_campaign.id;

    INSERT INTO public.creator_manual_campaign_platforms (
        campaign_id,
        platform_code
    )
    SELECT v_campaign.id, x.code
    FROM unnest(v_platforms) AS x(code);

    RETURN admin.manual_campaign_record(v_campaign.id);
END;
$function$;

-- =====================================================
-- OWNER CAMPAIGN DIRECTORY
-- =====================================================

CREATE FUNCTION public.get_my_manual_campaigns(
    p_limit integer DEFAULT 20,
    p_offset integer DEFAULT 0,
    p_include_archived boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
    v_identity uuid;
    v_items jsonb;
    v_total bigint;
    v_active_total bigint;
BEGIN
    v_identity := admin.manual_campaign_creator(false);

    IF p_limit IS NULL
       OR p_limit NOT BETWEEN 1 AND 50
       OR p_offset IS NULL
       OR p_offset NOT BETWEEN 0 AND 10000
       OR p_include_archived IS NULL
    THEN
        RAISE EXCEPTION 'Invalid pagination.'
            USING ERRCODE = '22023';
    END IF;

    SELECT count(*)
    INTO v_total
    FROM public.creator_manual_campaigns c
    WHERE c.creator_identity_id = v_identity
      AND (
          p_include_archived
          OR c.status <> 'archived'
      );

    SELECT count(*)
    INTO v_active_total
    FROM public.creator_manual_campaigns c
    WHERE c.creator_identity_id = v_identity
      AND c.status = 'published';

    SELECT coalesce(
        jsonb_agg(
            admin.manual_campaign_record(x.id)
            ORDER BY x.created_at DESC, x.id DESC
        ),
        '[]'::jsonb
    )
    INTO v_items
    FROM (
        SELECT c.id, c.created_at
        FROM public.creator_manual_campaigns c
        WHERE c.creator_identity_id = v_identity
          AND (
              p_include_archived
              OR c.status <> 'archived'
          )
        ORDER BY c.created_at DESC, c.id DESC
        LIMIT p_limit
        OFFSET p_offset
    ) x;

    RETURN jsonb_build_object(
        'items', v_items,
        'total', v_total,
        'active_total', v_active_total,
        'limit', p_limit,
        'offset', p_offset
    );
END;
$function$;

-- =====================================================
-- ARCHIVE MANUAL CAMPAIGN
-- =====================================================

CREATE FUNCTION public.archive_manual_campaign(
    p_campaign_id uuid,
    p_expected_version integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
    v_identity uuid;
    v_campaign public.creator_manual_campaigns%ROWTYPE;
BEGIN
    v_identity := admin.manual_campaign_creator(true);

    SELECT c.*
    INTO v_campaign
    FROM public.creator_manual_campaigns c
    WHERE c.id = p_campaign_id
      AND c.creator_identity_id = v_identity
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Campaign unavailable.'
            USING ERRCODE = '42501';
    END IF;

    IF p_expected_version
        IS DISTINCT FROM v_campaign.version
    THEN
        RAISE EXCEPTION 'Campaign version changed.'
            USING ERRCODE = '40001';
    END IF;

    IF v_campaign.status = 'archived' THEN
        RETURN admin.manual_campaign_record(v_campaign.id);
    END IF;

    UPDATE public.creator_manual_campaigns
    SET
        status = 'archived',
        visibility = 'private',
        version = version + 1,
        updated_at = now()
    WHERE id = v_campaign.id;

    RETURN admin.manual_campaign_record(v_campaign.id);
END;
$function$;

-- =====================================================
-- ACCESS CONTROL
-- =====================================================

REVOKE ALL ON FUNCTION
    admin.manual_campaign_creator(boolean)
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION
    admin.manual_campaign_record(uuid)
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION
    admin.validate_manual_campaign(
        text, text, text, text, text,
        date, date, boolean
    )
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION
    public.create_manual_campaign(
        text, text, text, text, text,
        date, date, boolean, text[]
    )
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION
    public.create_manual_campaign(
        text, text, text, text, text,
        date, date, boolean, text[]
    )
TO authenticated;

REVOKE ALL ON FUNCTION
    public.update_manual_campaign(
        uuid, integer,
        text, text, text, text, text,
        date, date, boolean, text[]
    )
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION
    public.update_manual_campaign(
        uuid, integer,
        text, text, text, text, text,
        date, date, boolean, text[]
    )
TO authenticated;

REVOKE ALL ON FUNCTION
    public.get_my_manual_campaigns(
        integer, integer, boolean
    )
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION
    public.get_my_manual_campaigns(
        integer, integer, boolean
    )
TO authenticated;

REVOKE ALL ON FUNCTION
    public.archive_manual_campaign(uuid, integer)
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION
    public.archive_manual_campaign(uuid, integer)
TO authenticated;

COMMIT;
