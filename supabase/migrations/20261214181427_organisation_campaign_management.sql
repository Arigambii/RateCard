BEGIN;

-- =====================================================
-- CAMPAIGN PLATFORM VALIDATION
-- =====================================================

CREATE FUNCTION admin.validate_campaign_platforms(
    p_platforms text[]
)
RETURNS text[]
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
    v_platforms text[];
BEGIN
    IF p_platforms IS NULL
       OR cardinality(p_platforms) > 30
       OR coalesce(array_ndims(p_platforms), 1) <> 1
    THEN
        RAISE EXCEPTION 'Invalid campaign platforms.'
            USING ERRCODE = '22023';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM unnest(p_platforms) AS x(code)
        WHERE x.code IS NULL
           OR NOT EXISTS (
               SELECT 1
               FROM public.external_platforms p
               WHERE p.code = lower(btrim(x.code))
                 AND p.active = true
           )
    ) THEN
        RAISE EXCEPTION 'Unsupported campaign platform.'
            USING ERRCODE = '22023';
    END IF;

    SELECT coalesce(
        array_agg(DISTINCT lower(btrim(x.code))
                  ORDER BY lower(btrim(x.code))),
        ARRAY[]::text[]
    )
    INTO v_platforms
    FROM unnest(p_platforms) AS x(code);

    RETURN v_platforms;
END;
$function$;

-- =====================================================
-- PRIVATE MANAGEMENT PROJECTION
-- =====================================================

CREATE FUNCTION admin.campaign_management_record(
    p_campaign_id uuid
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

    SELECT to_jsonb(c) || jsonb_build_object(
        'platforms',
        coalesce(
            (
                SELECT jsonb_agg(
                    cp.platform_code
                    ORDER BY cp.platform_code
                )
                FROM public.campaign_platforms cp
                WHERE cp.campaign_id = c.id
            ),
            '[]'::jsonb
        )
    )
    FROM public.campaigns c
    WHERE c.id = p_campaign_id;

$function$;

-- =====================================================
-- CREATE CAMPAIGN
-- =====================================================

CREATE FUNCTION public.create_organisation_campaign(
    p_organisation_id uuid,
    p_name text,
    p_description text DEFAULT NULL,
    p_hashtag text DEFAULT NULL,
    p_brand_name text DEFAULT NULL,
    p_start_date date DEFAULT NULL,
    p_end_date date DEFAULT NULL,
    p_internal_notes text DEFAULT NULL,
    p_platforms text[] DEFAULT ARRAY[]::text[],
    p_conceal_provider boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
    v_actor uuid;
    v_campaign_id uuid;
    v_platforms text[];
BEGIN
    v_actor := admin.require_campaign_manager(
        p_organisation_id
    );

    IF p_name IS NULL
       OR char_length(btrim(p_name)) NOT BETWEEN 1 AND 150
       OR p_conceal_provider IS NULL
    THEN
        RAISE EXCEPTION 'Invalid campaign details.'
            USING ERRCODE = '22023';
    END IF;

    v_platforms := admin.validate_campaign_platforms(
        p_platforms
    );

    INSERT INTO public.campaigns (
        organisation_id,
        name,
        description,
        hashtag,
        brand_name,
        start_date,
        end_date,
        internal_notes,
        conceal_provider,
        visibility,
        status,
        accepting_claims,
        created_by
    )
    VALUES (
        p_organisation_id,
        btrim(p_name),
        nullif(btrim(p_description), ''),
        nullif(btrim(p_hashtag), ''),
        nullif(btrim(p_brand_name), ''),
        p_start_date,
        p_end_date,
        nullif(btrim(p_internal_notes), ''),
        p_conceal_provider,
        'private',
        'draft',
        false,
        v_actor
    )
    RETURNING id INTO v_campaign_id;

    INSERT INTO public.campaign_platforms (
        campaign_id,
        platform_code
    )
    SELECT v_campaign_id, x.code
    FROM unnest(v_platforms) AS x(code);

    RETURN admin.campaign_management_record(
        v_campaign_id
    );
END;
$function$;

-- =====================================================
-- EDIT CAMPAIGN
-- =====================================================

CREATE FUNCTION public.update_organisation_campaign(
    p_organisation_id uuid,
    p_campaign_id uuid,
    p_expected_version integer,
    p_name text,
    p_description text,
    p_hashtag text,
    p_brand_name text,
    p_start_date date,
    p_end_date date,
    p_internal_notes text,
    p_platforms text[],
    p_conceal_provider boolean,
    p_show_dates boolean,
    p_show_brand boolean,
    p_visibility text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
    v_current public.campaigns%ROWTYPE;
    v_platforms text[];
BEGIN
    PERFORM admin.require_campaign_manager(
        p_organisation_id
    );

    SELECT *
    INTO v_current
    FROM public.campaigns
    WHERE id = p_campaign_id
      AND organisation_id = p_organisation_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Campaign access denied.'
            USING ERRCODE = '42501';
    END IF;

    IF v_current.version IS DISTINCT FROM p_expected_version
    THEN
        RAISE EXCEPTION 'Campaign changed. Refresh before retrying.'
            USING ERRCODE = '40001';
    END IF;

    IF v_current.status = 'archived' THEN
        RAISE EXCEPTION 'Archived campaigns cannot be edited.'
            USING ERRCODE = '22023';
    END IF;

    IF p_name IS NULL
       OR char_length(btrim(p_name)) NOT BETWEEN 1 AND 150
       OR p_visibility IS NULL
       OR p_visibility NOT IN ('public', 'private')
       OR p_conceal_provider IS NULL
       OR p_show_dates IS NULL
       OR p_show_brand IS NULL
    THEN
        RAISE EXCEPTION 'Invalid campaign details.'
            USING ERRCODE = '22023';
    END IF;

    IF v_current.status = 'draft'
       AND p_visibility <> 'private'
    THEN
        RAISE EXCEPTION 'Draft campaigns must remain private.'
            USING ERRCODE = '22023';
    END IF;

    v_platforms := admin.validate_campaign_platforms(
        p_platforms
    );

    -- Prevent material changes to campaign experience
    -- after a creator has submitted a participation claim.

    IF EXISTS (
        SELECT 1
        FROM public.campaign_participations cp
        WHERE cp.campaign_id = p_campaign_id
    ) AND (
        v_current.name IS DISTINCT FROM btrim(p_name)
        OR v_current.description IS DISTINCT FROM
            nullif(btrim(p_description), '')
        OR v_current.hashtag IS DISTINCT FROM
            nullif(btrim(p_hashtag), '')
        OR v_current.brand_name IS DISTINCT FROM
            nullif(btrim(p_brand_name), '')
        OR v_current.start_date IS DISTINCT FROM p_start_date
        OR v_current.end_date IS DISTINCT FROM p_end_date
        OR v_platforms IS DISTINCT FROM (
            SELECT coalesce(
                array_agg(
                    cp.platform_code ORDER BY cp.platform_code
                ),
                ARRAY[]::text[]
            )
            FROM public.campaign_platforms cp
            WHERE cp.campaign_id = p_campaign_id
        )
    ) THEN
        RAISE EXCEPTION
            'Campaign experience details are locked after participation claims.'
            USING ERRCODE = '22023';
    END IF;

    UPDATE public.campaigns
    SET
        name = btrim(p_name),
        description = nullif(btrim(p_description), ''),
        hashtag = nullif(btrim(p_hashtag), ''),
        brand_name = nullif(btrim(p_brand_name), ''),
        start_date = p_start_date,
        end_date = p_end_date,
        internal_notes = nullif(btrim(p_internal_notes), ''),
        conceal_provider = p_conceal_provider,
        show_dates = p_show_dates,
        show_brand = p_show_brand,
        visibility = p_visibility,
        version = version + 1
    WHERE id = p_campaign_id
      AND organisation_id = p_organisation_id;

    DELETE FROM public.campaign_platforms
    WHERE campaign_id = p_campaign_id;

    INSERT INTO public.campaign_platforms (
        campaign_id,
        platform_code
    )
    SELECT p_campaign_id, x.code
    FROM unnest(v_platforms) AS x(code);

    RETURN admin.campaign_management_record(
        p_campaign_id
    );
END;
$function$;

-- =====================================================
-- CAMPAIGN LIFECYCLE
-- =====================================================

CREATE FUNCTION public.set_organisation_campaign_status(
    p_organisation_id uuid,
    p_campaign_id uuid,
    p_expected_version integer,
    p_status public.campaign_status,
    p_visibility text,
    p_accepting_claims boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
    v_current public.campaigns%ROWTYPE;
BEGIN
    PERFORM admin.require_campaign_manager(
        p_organisation_id
    );

    SELECT *
    INTO v_current
    FROM public.campaigns
    WHERE id = p_campaign_id
      AND organisation_id = p_organisation_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Campaign access denied.'
            USING ERRCODE = '42501';
    END IF;

    IF v_current.version IS DISTINCT FROM p_expected_version
    THEN
        RAISE EXCEPTION 'Campaign changed. Refresh before retrying.'
            USING ERRCODE = '40001';
    END IF;

    IF p_status IS NULL
       OR p_visibility IS NULL
       OR p_visibility NOT IN ('public', 'private')
       OR p_accepting_claims IS NULL
    THEN
        RAISE EXCEPTION 'Invalid campaign lifecycle request.'
            USING ERRCODE = '22023';
    END IF;

    IF v_current.status = 'archived' THEN
        RAISE EXCEPTION 'Archived campaigns cannot be reopened.'
            USING ERRCODE = '22023';
    END IF;

    IF v_current.status = 'published'
       AND p_status = 'draft'
    THEN
        RAISE EXCEPTION 'Published campaigns cannot return to draft.'
            USING ERRCODE = '22023';
    END IF;

    IF p_status = 'draft'
       AND p_visibility <> 'private'
    THEN
        RAISE EXCEPTION 'Draft campaigns must remain private.'
            USING ERRCODE = '22023';
    END IF;

    IF p_accepting_claims AND p_status <> 'published'
    THEN
        RAISE EXCEPTION 'Only published campaigns can accept claims.'
            USING ERRCODE = '22023';
    END IF;

    IF p_status = 'published'
       AND NOT EXISTS (
           SELECT 1
           FROM public.campaign_platforms cp
           JOIN public.external_platforms ep
             ON ep.code = cp.platform_code
           WHERE cp.campaign_id = p_campaign_id
             AND ep.active = true
       )
    THEN
        RAISE EXCEPTION 'Select at least one active campaign platform.'
            USING ERRCODE = '22023';
    END IF;

    UPDATE public.campaigns
    SET
        status = p_status,
        visibility = p_visibility,
        accepting_claims = p_accepting_claims,
        version = version + 1
    WHERE id = p_campaign_id
      AND organisation_id = p_organisation_id;

    RETURN admin.campaign_management_record(
        p_campaign_id
    );
END;
$function$;

-- =====================================================
-- PAGINATED MANAGEMENT DIRECTORY
-- =====================================================

CREATE FUNCTION public.get_organisation_campaigns(
    p_organisation_id uuid,
    p_limit integer DEFAULT 20,
    p_offset integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
    v_items jsonb;
BEGIN
    IF NOT admin.can_manage_organisation_campaigns(
        p_organisation_id
    ) THEN
        RAISE EXCEPTION 'Campaign management denied.'
            USING ERRCODE = '42501';
    END IF;

    IF p_limit IS NULL
       OR p_limit NOT BETWEEN 1 AND 50
       OR p_offset IS NULL
       OR p_offset NOT BETWEEN 0 AND 10000
    THEN
        RAISE EXCEPTION 'Invalid pagination parameters.'
            USING ERRCODE = '22023';
    END IF;

    SELECT coalesce(
        jsonb_agg(
            to_jsonb(c)
            ORDER BY c.created_at DESC, c.id DESC
        ),
        '[]'::jsonb
    )
    INTO v_items
    FROM (
        SELECT
            id,
            organisation_id,
            name,
            hashtag,
            status,
            visibility,
            conceal_provider,
            accepting_claims,
            version,
            created_at,
            updated_at
        FROM public.campaigns
        WHERE organisation_id = p_organisation_id
        ORDER BY created_at DESC, id DESC
        LIMIT p_limit
        OFFSET p_offset
    ) c;

    RETURN jsonb_build_object(
        'items', v_items,
        'limit', p_limit,
        'offset', p_offset,
        'total', (
            SELECT count(*)
            FROM public.campaigns
            WHERE organisation_id = p_organisation_id
        )
    );
END;
$function$;

-- =====================================================
-- PRIVATE CAMPAIGN DETAILS
-- =====================================================

CREATE FUNCTION public.get_organisation_campaign(
    p_organisation_id uuid,
    p_campaign_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
    IF NOT admin.can_manage_organisation_campaigns(
        p_organisation_id
    ) THEN
        RAISE EXCEPTION 'Campaign management denied.'
            USING ERRCODE = '42501';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.campaigns
        WHERE id = p_campaign_id
          AND organisation_id = p_organisation_id
    ) THEN
        RAISE EXCEPTION 'Campaign access denied.'
            USING ERRCODE = '42501';
    END IF;

    RETURN admin.campaign_management_record(
        p_campaign_id
    );
END;
$function$;

-- =====================================================
-- FUNCTION PRIVILEGES
-- =====================================================

REVOKE ALL ON FUNCTION
    admin.validate_campaign_platforms(text[]),
    admin.campaign_management_record(uuid)
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION
    public.create_organisation_campaign(
        uuid,text,text,text,text,date,date,text,text[],boolean
    ),
    public.update_organisation_campaign(
        uuid,uuid,integer,text,text,text,text,date,date,
        text,text[],boolean,boolean,boolean,text
    ),
    public.set_organisation_campaign_status(
        uuid,uuid,integer,public.campaign_status,text,boolean
    ),
    public.get_organisation_campaigns(uuid,integer,integer),
    public.get_organisation_campaign(uuid,uuid)
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION
    public.create_organisation_campaign(
        uuid,text,text,text,text,date,date,text,text[],boolean
    ),
    public.update_organisation_campaign(
        uuid,uuid,integer,text,text,text,text,date,date,
        text,text[],boolean,boolean,boolean,text
    ),
    public.set_organisation_campaign_status(
        uuid,uuid,integer,public.campaign_status,text,boolean
    ),
    public.get_organisation_campaigns(uuid,integer,integer),
    public.get_organisation_campaign(uuid,uuid)
TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
