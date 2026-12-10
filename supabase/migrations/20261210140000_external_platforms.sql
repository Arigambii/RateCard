BEGIN;

-- =====================================================
-- EXTERNAL PLATFORM CATALOGUE
-- =====================================================

CREATE TABLE public.external_platforms (

    code text PRIMARY KEY,

    name text NOT NULL,

    default_metric text NOT NULL,

    active boolean NOT NULL DEFAULT true,

    sort_order integer NOT NULL DEFAULT 0,

    created_at timestamptz NOT NULL DEFAULT now(),

    CHECK (code ~ '^[a-z0-9_]{1,40}$'),

    CHECK (char_length(btrim(name)) BETWEEN 1 AND 100),

    CHECK (
        default_metric IN (
            'followers',
            'subscribers',
            'monthly_listeners',
            'connections',
            'members',
            'other'
        )
    )

);

INSERT INTO public.external_platforms (
    code,
    name,
    default_metric,
    sort_order
)
VALUES

    ('instagram', 'Instagram', 'followers', 10),
    ('tiktok', 'TikTok', 'followers', 20),
    ('youtube', 'YouTube', 'subscribers', 30),
    ('facebook', 'Facebook', 'followers', 40),
    ('x', 'X', 'followers', 50),
    ('linkedin', 'LinkedIn', 'followers', 60),
    ('threads', 'Threads', 'followers', 70),
    ('twitch', 'Twitch', 'followers', 80),
    ('spotify', 'Spotify', 'monthly_listeners', 90),
    ('soundcloud', 'SoundCloud', 'followers', 100),
    ('apple_music', 'Apple Music', 'other', 110),
    ('github', 'GitHub', 'followers', 120),
    ('behance', 'Behance', 'followers', 130),
    ('dribbble', 'Dribbble', 'followers', 140),
    ('pinterest', 'Pinterest', 'followers', 150),
    ('snapchat', 'Snapchat', 'subscribers', 160),
    ('discord', 'Discord', 'members', 170),
    ('telegram', 'Telegram', 'subscribers', 180),
    ('substack', 'Substack', 'subscribers', 190),
    ('patreon', 'Patreon', 'members', 200),
    ('website', 'Personal website', 'other', 210);

-- =====================================================
-- EXTERNAL PLATFORM ACCOUNTS
-- =====================================================

CREATE TABLE public.external_platform_accounts (

    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    identity_id uuid NOT NULL
        REFERENCES public.identities(id)
        ON DELETE CASCADE,

    platform_code text
        REFERENCES public.external_platforms(code),

    custom_platform_name text,

    account_name text NOT NULL,

    handle text,

    profile_url text NOT NULL,

    description text,

    visibility text NOT NULL DEFAULT 'private',

    status text NOT NULL DEFAULT 'active',

    sort_order integer NOT NULL DEFAULT 0,

    version integer NOT NULL DEFAULT 1,

    created_at timestamptz NOT NULL DEFAULT now(),

    updated_at timestamptz NOT NULL DEFAULT now(),

    CHECK (

        (
            platform_code IS NOT NULL
            AND custom_platform_name IS NULL
        )

        OR

        (
            platform_code IS NULL
            AND custom_platform_name IS NOT NULL
            AND char_length(
                btrim(custom_platform_name)
            ) BETWEEN 2 AND 100
        )

    ),

    CHECK (
        char_length(
            btrim(account_name)
        ) BETWEEN 1 AND 120
    ),

    CHECK (
        handle IS NULL
        OR char_length(handle) <= 150
    ),

    CHECK (
        char_length(profile_url) <= 2048
        AND profile_url ~*
            '^https://[a-z0-9.-]+(:[0-9]{1,5})?([/?#][^[:space:]]*)?$'
    ),

    CHECK (
        description IS NULL
        OR char_length(description) <= 1000
    ),

    CHECK (
        visibility IN ('public', 'private')
    ),

    CHECK (
        status IN ('active', 'archived')
    ),

    CHECK (
        sort_order BETWEEN 0 AND 10000
    ),

    CHECK (version >= 1)

);

CREATE INDEX external_accounts_identity_idx

ON public.external_platform_accounts (
    identity_id,
    status,
    sort_order
);

CREATE UNIQUE INDEX external_accounts_unique_url_idx

ON public.external_platform_accounts (
    identity_id,
    profile_url
)

WHERE status = 'active';

-- =====================================================
-- HISTORICAL AUDIENCE METRICS
-- =====================================================

CREATE TABLE public.external_audience_metrics (

    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    external_account_id uuid NOT NULL

        REFERENCES public.external_platform_accounts(id)

        ON DELETE CASCADE,

    metric_type text NOT NULL,

    metric_value bigint NOT NULL,

    metric_source text NOT NULL
        DEFAULT 'self_reported',

    custom_metric_label text,

    recorded_by uuid NOT NULL,

    recorded_at timestamptz NOT NULL
        DEFAULT clock_timestamp(),

    CHECK (

        metric_type IN (

            'followers',
            'subscribers',
            'monthly_listeners',
            'connections',
            'members',
            'other'

        )

    ),

    CHECK (

        metric_value BETWEEN 0 AND 1000000000000

    ),

    CHECK (

        metric_source IN (

            'self_reported',
            'platform_synchronized',
            'independently_confirmed'

        )

    ),

    CHECK (

        (
            metric_type = 'other'

            AND custom_metric_label IS NOT NULL

            AND char_length(
                btrim(custom_metric_label)
            ) BETWEEN 1 AND 80
        )

        OR

        (
            metric_type <> 'other'

            AND custom_metric_label IS NULL
        )

    )

);

CREATE INDEX external_metrics_latest_idx

ON public.external_audience_metrics (

    external_account_id,

    recorded_at DESC,

    id DESC

);

-- =====================================================
-- SECURITY BOUNDARY
-- =====================================================

ALTER TABLE public.external_platforms
ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.external_platform_accounts
ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.external_audience_metrics
ENABLE ROW LEVEL SECURITY;

-- No direct client table access.
-- All operations must pass through controlled RPCs.

REVOKE ALL ON TABLE

    public.external_platforms,

    public.external_platform_accounts,

    public.external_audience_metrics

FROM PUBLIC, anon, authenticated, service_role;

-- =====================================================
-- PLATFORM CATALOGUE RETRIEVAL
-- =====================================================

CREATE FUNCTION public.list_external_platforms()

RETURNS jsonb

LANGUAGE sql

STABLE

SECURITY DEFINER

SET search_path = ''

AS $function$

    SELECT coalesce(

        jsonb_agg(

            jsonb_build_object(

                'code', p.code,

                'name', p.name,

                'default_metric', p.default_metric

            )

            ORDER BY p.sort_order, p.name

        ),

        '[]'::jsonb

    )

    FROM public.external_platforms p

    WHERE p.active = true;

$function$;

-- =====================================================
-- OWNER ACCOUNT CREATION AND UPDATE
-- =====================================================

CREATE FUNCTION public.save_external_platform_account(

    p_identity_id uuid,

    p_account_name text,

    p_profile_url text,

    p_platform_code text DEFAULT NULL,

    p_custom_platform_name text DEFAULT NULL,

    p_handle text DEFAULT NULL,

    p_description text DEFAULT NULL,

    p_visibility text DEFAULT 'private',

    p_sort_order integer DEFAULT 0,

    p_account_id uuid DEFAULT NULL,

    p_expected_version integer DEFAULT NULL

)

RETURNS jsonb

LANGUAGE plpgsql

VOLATILE

SECURITY DEFINER

SET search_path = ''

AS $function$

DECLARE

    v_actor uuid;

    v_account public.external_platform_accounts%ROWTYPE;

    v_platform text;

    v_custom_platform text;

    v_name text;

    v_url text;

BEGIN

    v_actor := public.current_application_user_id();

    IF v_actor IS NULL THEN

        RAISE EXCEPTION 'Active account required.'
            USING ERRCODE = '42501';

    END IF;

    -- Lock the parent identity to serialize changes.

    PERFORM i.id

    FROM public.identities i

    WHERE i.id = p_identity_id

      AND i.kind = 'individual'

      AND i.status <> 'archived'

    FOR UPDATE;

    IF NOT FOUND

       OR public.owns_individual_identity(
           p_identity_id
       ) IS NOT TRUE THEN

        RAISE EXCEPTION 'Identity access denied.'
            USING ERRCODE = '42501';

    END IF;

    v_platform := nullif(
        lower(btrim(p_platform_code)),
        ''
    );

    v_custom_platform := nullif(
        btrim(p_custom_platform_name),
        ''
    );

    v_name := btrim(p_account_name);

    v_url := btrim(p_profile_url);

    IF (

        (v_platform IS NULL)
        =
        (v_custom_platform IS NULL)

    ) THEN

        RAISE EXCEPTION
            'Select a platform or enter a custom platform.'
            USING ERRCODE = '22023';

    END IF;

    IF v_platform IS NOT NULL

       AND NOT EXISTS (

           SELECT 1

           FROM public.external_platforms p

           WHERE p.code = v_platform

             AND p.active = true

       ) THEN

        RAISE EXCEPTION 'Invalid external platform.'
            USING ERRCODE = '22023';

    END IF;

    IF v_custom_platform IS NOT NULL

       AND char_length(v_custom_platform)
           NOT BETWEEN 2 AND 100 THEN

        RAISE EXCEPTION 'Invalid custom platform name.'
            USING ERRCODE = '22023';

    END IF;

    IF v_name IS NULL

       OR char_length(v_name) NOT BETWEEN 1 AND 120 THEN

        RAISE EXCEPTION 'Invalid account name.'
            USING ERRCODE = '22023';

    END IF;

    IF v_url IS NULL

       OR char_length(v_url) > 2048

       OR v_url !~*
          '^https://[a-z0-9.-]+(:[0-9]{1,5})?([/?#][^[:space:]]*)?$'

       OR strpos(v_url, chr(92)) > 0 THEN

        RAISE EXCEPTION 'A valid HTTPS profile URL is required.'
            USING ERRCODE = '22023';

    END IF;

    IF p_visibility IS NULL

       OR p_visibility NOT IN ('public', 'private') THEN

        RAISE EXCEPTION 'Invalid visibility.'
            USING ERRCODE = '22023';

    END IF;

    IF p_sort_order IS NULL

       OR p_sort_order NOT BETWEEN 0 AND 10000 THEN

        RAISE EXCEPTION 'Invalid display order.'
            USING ERRCODE = '22023';

    END IF;

    IF char_length(coalesce(p_handle, '')) > 150

       OR char_length(coalesce(p_description, '')) > 1000 THEN

        RAISE EXCEPTION 'Account information is too long.'
            USING ERRCODE = '22023';

    END IF;

    -- Create an account.

    IF p_account_id IS NULL THEN

        IF p_expected_version IS NOT NULL THEN

            RAISE EXCEPTION 'Unexpected account version.'
                USING ERRCODE = '22023';

        END IF;

        IF (

            SELECT count(*)

            FROM public.external_platform_accounts a

            WHERE a.identity_id = p_identity_id

        ) >= 50 THEN

            RAISE EXCEPTION
                'Maximum of 50 external accounts reached.'
                USING ERRCODE = '22023';

        END IF;

        INSERT INTO public.external_platform_accounts (

            identity_id,

            platform_code,

            custom_platform_name,

            account_name,

            handle,

            profile_url,

            description,

            visibility,

            sort_order

        )

        VALUES (

            p_identity_id,

            v_platform,

            v_custom_platform,

            v_name,

            nullif(btrim(p_handle), ''),

            v_url,

            nullif(btrim(p_description), ''),

            p_visibility,

            p_sort_order

        )

        RETURNING * INTO v_account;

    ELSE

        -- Update an existing owned account.

        SELECT *

        INTO v_account

        FROM public.external_platform_accounts a

        WHERE a.id = p_account_id

          AND a.identity_id = p_identity_id

          AND a.status = 'active'

        FOR UPDATE;

        IF NOT FOUND THEN

            RAISE EXCEPTION 'External account not found.'
                USING ERRCODE = 'P0002';

        END IF;

        IF p_expected_version IS NULL

           OR v_account.version <> p_expected_version THEN

            RAISE EXCEPTION 'External account has changed.'
                USING ERRCODE = '40001';

        END IF;

        -- Prevent historical metrics from being reassigned
        -- to a different external platform or account.

        IF v_account.platform_code IS DISTINCT FROM v_platform

           OR v_account.custom_platform_name
              IS DISTINCT FROM v_custom_platform

           OR v_account.profile_url IS DISTINCT FROM v_url THEN

            RAISE EXCEPTION
                'Create a new account to change the platform or URL.'
                USING ERRCODE = '22023';

        END IF;

        UPDATE public.external_platform_accounts a

        SET

            account_name = v_name,

            handle = nullif(btrim(p_handle), ''),

            description = nullif(btrim(p_description), ''),

            visibility = p_visibility,

            sort_order = p_sort_order,

            version = a.version + 1,

            updated_at = clock_timestamp()

        WHERE a.id = p_account_id

        RETURNING * INTO v_account;

    END IF;

    RETURN jsonb_build_object(

        'account_id', v_account.id,

        'identity_id', v_account.identity_id,

        'version', v_account.version,

        'visibility', v_account.visibility,

        'status', v_account.status

    );

END;

$function$;

-- =====================================================
-- RECORD SELF-REPORTED AUDIENCE METRIC
-- =====================================================

CREATE FUNCTION public.record_external_audience_metric(

    p_account_id uuid,

    p_expected_version integer,

    p_metric_type text,

    p_metric_value bigint,

    p_custom_metric_label text DEFAULT NULL

)

RETURNS jsonb

LANGUAGE plpgsql

VOLATILE

SECURITY DEFINER

SET search_path = ''

AS $function$

DECLARE

    v_actor uuid;

    v_identity_id uuid;

    v_account public.external_platform_accounts%ROWTYPE;

    v_metric public.external_audience_metrics%ROWTYPE;

    v_label text;

BEGIN

    v_actor := public.current_application_user_id();

    IF v_actor IS NULL THEN

        RAISE EXCEPTION 'Active account required.'
            USING ERRCODE = '42501';

    END IF;

    SELECT a.identity_id

    INTO v_identity_id

    FROM public.external_platform_accounts a

    WHERE a.id = p_account_id;

    IF NOT FOUND

       OR public.owns_individual_identity(
           v_identity_id
       ) IS NOT TRUE THEN

        RAISE EXCEPTION 'External account access denied.'
            USING ERRCODE = '42501';

    END IF;

    PERFORM i.id

    FROM public.identities i

    WHERE i.id = v_identity_id

      AND i.status <> 'archived'

    FOR UPDATE;

    IF NOT FOUND THEN

        RAISE EXCEPTION 'Identity unavailable.'
            USING ERRCODE = '42501';

    END IF;

    SELECT *

    INTO v_account

    FROM public.external_platform_accounts a

    WHERE a.id = p_account_id

      AND a.identity_id = v_identity_id

      AND a.status = 'active'

    FOR UPDATE;

    IF NOT FOUND THEN

        RAISE EXCEPTION 'External account unavailable.'
            USING ERRCODE = 'P0002';

    END IF;

    IF p_expected_version IS NULL

       OR v_account.version <> p_expected_version THEN

        RAISE EXCEPTION 'External account has changed.'
            USING ERRCODE = '40001';

    END IF;

    IF p_metric_type IS NULL

       OR p_metric_type NOT IN (

           'followers',

           'subscribers',

           'monthly_listeners',

           'connections',

           'members',

           'other'

       ) THEN

        RAISE EXCEPTION 'Invalid audience metric.'
            USING ERRCODE = '22023';

    END IF;

    IF p_metric_value IS NULL

       OR p_metric_value NOT BETWEEN 0 AND 1000000000000 THEN

        RAISE EXCEPTION 'Invalid audience value.'
            USING ERRCODE = '22023';

    END IF;

    v_label := nullif(
        btrim(p_custom_metric_label),
        ''
    );

    IF p_metric_type = 'other' THEN

        IF v_label IS NULL

           OR char_length(v_label) > 80 THEN

            RAISE EXCEPTION 'A custom metric label is required.'
                USING ERRCODE = '22023';

        END IF;

    ELSIF v_label IS NOT NULL THEN

        RAISE EXCEPTION 'Unexpected custom metric label.'
            USING ERRCODE = '22023';

    END IF;

    -- Bound history growth from repeated submissions.

    IF EXISTS (

        SELECT 1

        FROM public.external_audience_metrics m

        WHERE m.external_account_id = p_account_id

          AND m.metric_type = p_metric_type

          AND m.custom_metric_label
              IS NOT DISTINCT FROM v_label

          AND m.recorded_at >
              clock_timestamp() - interval '10 seconds'

    ) THEN

        RAISE EXCEPTION 'Please wait before updating this metric again.'
            USING ERRCODE = '22023';

    END IF;

    -- Provenance is assigned by the database.
    -- Clients cannot claim independently verified metrics.

    INSERT INTO public.external_audience_metrics (

        external_account_id,

        metric_type,

        metric_value,

        metric_source,

        custom_metric_label,

        recorded_by

    )

    VALUES (

        p_account_id,

        p_metric_type,

        p_metric_value,

        'self_reported',

        v_label,

        v_actor

    )

    RETURNING * INTO v_metric;

    UPDATE public.external_platform_accounts a

    SET

        version = a.version + 1,

        updated_at = clock_timestamp()

    WHERE a.id = p_account_id

    RETURNING * INTO v_account;

    RETURN jsonb_build_object(

        'metric_id', v_metric.id,

        'account_id', p_account_id,

        'metric_type', v_metric.metric_type,

        'metric_value', v_metric.metric_value,

        'metric_source', v_metric.metric_source,

        'recorded_at', v_metric.recorded_at,

        'version', v_account.version

    );

END;

$function$;

-- =====================================================
-- ARCHIVE AN EXTERNAL ACCOUNT
-- =====================================================

CREATE FUNCTION public.archive_external_platform_account(

    p_account_id uuid,

    p_expected_version integer

)

RETURNS jsonb

LANGUAGE plpgsql

VOLATILE

SECURITY DEFINER

SET search_path = ''

AS $function$

DECLARE

    v_identity_id uuid;

    v_account public.external_platform_accounts%ROWTYPE;

BEGIN

    IF public.current_application_user_id() IS NULL THEN

        RAISE EXCEPTION 'Active account required.'
            USING ERRCODE = '42501';

    END IF;

    SELECT a.identity_id

    INTO v_identity_id

    FROM public.external_platform_accounts a

    WHERE a.id = p_account_id;

    IF NOT FOUND

       OR public.owns_individual_identity(
           v_identity_id
       ) IS NOT TRUE THEN

        RAISE EXCEPTION 'External account access denied.'
            USING ERRCODE = '42501';

    END IF;

    PERFORM i.id

    FROM public.identities i

    WHERE i.id = v_identity_id

    FOR UPDATE;

    SELECT *

    INTO v_account

    FROM public.external_platform_accounts a

    WHERE a.id = p_account_id

      AND a.identity_id = v_identity_id

      AND a.status = 'active'

    FOR UPDATE;

    IF NOT FOUND THEN

        RAISE EXCEPTION 'External account unavailable.'
            USING ERRCODE = 'P0002';

    END IF;

    IF p_expected_version IS NULL

       OR v_account.version <> p_expected_version THEN

        RAISE EXCEPTION 'External account has changed.'
            USING ERRCODE = '40001';

    END IF;

    UPDATE public.external_platform_accounts a

    SET

        status = 'archived',

        visibility = 'private',

        version = a.version + 1,

        updated_at = clock_timestamp()

    WHERE a.id = p_account_id

    RETURNING * INTO v_account;

    RETURN jsonb_build_object(

        'account_id', v_account.id,

        'status', v_account.status,

        'version', v_account.version

    );

END;

$function$;

-- =====================================================
-- PRIVATE INTERNAL ACCOUNT SERIALIZATION
-- =====================================================

CREATE FUNCTION admin.serialize_external_platform_account(

    p_account_id uuid,

    p_owner_view boolean

)

RETURNS jsonb

LANGUAGE sql

STABLE

SECURITY DEFINER

SET search_path = ''

AS $function$

    SELECT

        jsonb_build_object(

            'account_id', a.id,

            'platform_code', a.platform_code,

            'platform_name', coalesce(

                p.name,

                a.custom_platform_name

            ),

            'account_name', a.account_name,

            'handle', a.handle,

            'profile_url', a.profile_url,

            'description', a.description,

            'sort_order', a.sort_order,

            'metrics', coalesce(

                (

                    SELECT jsonb_agg(

                        jsonb_build_object(

                            'metric_type', m.metric_type,

                            'metric_value', m.metric_value,

                            'metric_source', m.metric_source,

                            'custom_metric_label',
                                m.custom_metric_label,

                            'recorded_at', m.recorded_at

                        )

                        ORDER BY

                            m.metric_type,

                            m.custom_metric_label

                    )

                    FROM (

                        SELECT DISTINCT ON (

                            h.metric_type,

                            h.custom_metric_label

                        )

                            h.*

                        FROM public.external_audience_metrics h

                        WHERE h.external_account_id = a.id

                        ORDER BY

                            h.metric_type,

                            h.custom_metric_label,

                            h.recorded_at DESC,

                            h.id DESC

                    ) m

                ),

                '[]'::jsonb

            )

        )

        ||

        CASE

            WHEN p_owner_view THEN

                jsonb_build_object(

                    'identity_id', a.identity_id,

                    'visibility', a.visibility,

                    'status', a.status,

                    'version', a.version,

                    'created_at', a.created_at,

                    'updated_at', a.updated_at

                )

            ELSE '{}'::jsonb

        END

    FROM public.external_platform_accounts a

    LEFT JOIN public.external_platforms p

        ON p.code = a.platform_code

    WHERE a.id = p_account_id;

$function$;

REVOKE ALL ON FUNCTION

    admin.serialize_external_platform_account(uuid, boolean)

FROM PUBLIC, anon, authenticated, service_role;

-- =====================================================
-- AUTHENTICATED OWNER RETRIEVAL
-- =====================================================

CREATE FUNCTION public.get_my_external_platforms(

    p_identity_id uuid

)

RETURNS jsonb

LANGUAGE plpgsql

STABLE

SECURITY DEFINER

SET search_path = ''

AS $function$

BEGIN

    IF public.current_application_user_id() IS NULL

       OR public.owns_individual_identity(
           p_identity_id
       ) IS NOT TRUE THEN

        RAISE EXCEPTION 'Identity access denied.'
            USING ERRCODE = '42501';

    END IF;

    RETURN (

        SELECT coalesce(

            jsonb_agg(

                admin.serialize_external_platform_account(

                    a.id,

                    true

                )

                ORDER BY

                    a.sort_order,

                    a.created_at,

                    a.id

            ),

            '[]'::jsonb

        )

        FROM public.external_platform_accounts a

        WHERE a.identity_id = p_identity_id

    );

END;

$function$;

-- =====================================================
-- PUBLIC PROFILE PLATFORM RETRIEVAL
-- =====================================================

CREATE FUNCTION public.get_public_external_platforms(

    p_handle text

)

RETURNS jsonb

LANGUAGE sql

STABLE

SECURITY DEFINER

SET search_path = ''

AS $function$

    SELECT coalesce(

        jsonb_agg(

            admin.serialize_external_platform_account(

                a.id,

                false

            )

            ORDER BY

                a.sort_order,

                a.created_at,

                a.id

        ),

        '[]'::jsonb

    )

    FROM public.external_platform_accounts a

    JOIN public.identities i

        ON i.id = a.identity_id

    WHERE i.handle::text = lower(btrim(p_handle))

      AND public.is_identity_public(i.id)

      AND a.status = 'active'

      AND a.visibility = 'public';

$function$;

-- =====================================================
-- RPC EXECUTION PERMISSIONS
-- =====================================================

REVOKE ALL ON FUNCTION

    public.list_external_platforms(),

    public.get_my_external_platforms(uuid),

    public.get_public_external_platforms(text),

    public.save_external_platform_account(

        uuid, text, text, text, text, text,

        text, text, integer, uuid, integer

    ),

    public.record_external_audience_metric(

        uuid, integer, text, bigint, text

    ),

    public.archive_external_platform_account(

        uuid, integer

    )

FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION

    public.list_external_platforms(),

    public.get_public_external_platforms(text)

TO anon, authenticated;

GRANT EXECUTE ON FUNCTION

    public.get_my_external_platforms(uuid),

    public.save_external_platform_account(

        uuid, text, text, text, text, text,

        text, text, integer, uuid, integer

    ),

    public.record_external_audience_metric(

        uuid, integer, text, bigint, text

    ),

    public.archive_external_platform_account(

        uuid, integer

    )

TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
