BEGIN;

CREATE TYPE public.opportunity_kind AS ENUM (
    'paid_project',
    'collaboration',
    'brand_campaign',
    'contract',
    'partnership'
);

CREATE TYPE public.opportunity_compensation AS ENUM (
    'paid',
    'unpaid',
    'negotiable'
);

CREATE TYPE public.opportunity_interest_status AS ENUM (
    'pending',
    'shortlisted',
    'declined',
    'withdrawn'
);

CREATE TABLE public.opportunities (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    identity_id uuid NOT NULL
        REFERENCES public.identities(id)
        ON DELETE CASCADE,

    title text NOT NULL,
    description text NOT NULL,
    profession text NOT NULL,

    kind public.opportunity_kind NOT NULL,
    compensation public.opportunity_compensation NOT NULL,

    location text,
    remote boolean NOT NULL DEFAULT false,

    currency text,
    budget_min numeric(14,2),
    budget_max numeric(14,2),

    status text NOT NULL DEFAULT 'open',
    version integer NOT NULL DEFAULT 1,

    created_at timestamptz NOT NULL
        DEFAULT clock_timestamp(),

    updated_at timestamptz NOT NULL
        DEFAULT clock_timestamp(),

    closes_at timestamptz,
    restricted_at timestamptz,

    CHECK (char_length(btrim(title)) BETWEEN 3 AND 120),
    CHECK (char_length(btrim(description)) BETWEEN 10 AND 5000),
    CHECK (char_length(btrim(profession)) BETWEEN 2 AND 120),
    CHECK (location IS NULL OR char_length(location) <= 120),
    CHECK (status IN ('open', 'closed')),
    CHECK (version > 0),

    CHECK (
        currency IS NULL
        OR currency ~ '^[A-Z]{3}$'
    ),

    CHECK (
        budget_min IS NULL
        OR budget_min >= 0
    ),

    CHECK (
        budget_max IS NULL
        OR budget_max >= 0
    ),

    CHECK (
        budget_min IS NULL
        OR budget_max IS NULL
        OR budget_max >= budget_min
    ),

    CHECK (
        (
            budget_min IS NULL
            AND budget_max IS NULL
            AND currency IS NULL
        )
        OR (
            currency IS NOT NULL
            AND (
                budget_min IS NOT NULL
                OR budget_max IS NOT NULL
            )
        )
    ),

    CHECK (
        compensation <> 'unpaid'
        OR (
            budget_min IS NULL
            AND budget_max IS NULL
        )
    )
);

CREATE TABLE public.opportunity_interests (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    opportunity_id uuid NOT NULL
        REFERENCES public.opportunities(id)
        ON DELETE CASCADE,

    identity_id uuid NOT NULL
        REFERENCES public.identities(id)
        ON DELETE CASCADE,

    message text NOT NULL DEFAULT '',

    status public.opportunity_interest_status
        NOT NULL DEFAULT 'pending',

    version integer NOT NULL DEFAULT 1,

    created_at timestamptz NOT NULL
        DEFAULT clock_timestamp(),

    updated_at timestamptz NOT NULL
        DEFAULT clock_timestamp(),

    UNIQUE (opportunity_id, identity_id),

    CHECK (char_length(message) <= 2000),
    CHECK (version > 0)
);

CREATE INDEX opportunities_recent_idx
ON public.opportunities(created_at DESC, id DESC)
WHERE status = 'open'
AND restricted_at IS NULL;

CREATE INDEX opportunities_owner_idx
ON public.opportunities(identity_id, created_at DESC);

CREATE INDEX opportunity_interests_owner_idx
ON public.opportunity_interests(identity_id, created_at DESC);

CREATE INDEX opportunity_interests_review_idx
ON public.opportunity_interests(opportunity_id, status, created_at DESC);

ALTER TABLE public.opportunities
ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.opportunity_interests
ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
    public.opportunities,
    public.opportunity_interests
FROM PUBLIC, anon, authenticated, service_role;

-- =====================================================
-- OPPORTUNITY VISIBILITY
-- =====================================================

CREATE FUNCTION admin.can_view_opportunity(
    p_opportunity_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

    SELECT EXISTS (
        SELECT 1
        FROM public.opportunities o

        WHERE o.id = p_opportunity_id
          AND o.restricted_at IS NULL
          AND public.is_identity_public(o.identity_id)

          AND (
              auth.uid() IS NULL
              OR public.current_application_user_id()
                  IS NOT NULL
          )
    );

$function$;

-- =====================================================
-- PUBLISH OPPORTUNITY
-- =====================================================

CREATE FUNCTION public.publish_opportunity(
    p_title text,
    p_description text,
    p_profession text,
    p_kind public.opportunity_kind,
    p_compensation public.opportunity_compensation,
    p_location text DEFAULT NULL,
    p_remote boolean DEFAULT false,
    p_currency text DEFAULT NULL,
    p_budget_min numeric DEFAULT NULL,
    p_budget_max numeric DEFAULT NULL,
    p_closes_at timestamptz DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE
    v_actor uuid;
    v_item public.opportunities%ROWTYPE;

BEGIN

    v_actor := admin.require_studio_actor();

    IF public.is_identity_public(v_actor) IS NOT TRUE THEN
        RAISE EXCEPTION
            'Publish your professional profile first.'
            USING ERRCODE = '42501';
    END IF;

    IF p_closes_at IS NOT NULL
       AND (
           p_closes_at <= clock_timestamp()
           OR p_closes_at >
              clock_timestamp() + interval '180 days'
       ) THEN

        RAISE EXCEPTION 'Invalid closing date.'
            USING ERRCODE = '22023';

    END IF;

    IF (
        SELECT count(*)
        FROM public.opportunities o

        WHERE o.identity_id = v_actor
          AND o.created_at >
              clock_timestamp() - interval '24 hours'
    ) >= 10 THEN

        RAISE EXCEPTION
            'Daily opportunity publication limit reached.'
            USING ERRCODE = '22023';

    END IF;

    INSERT INTO public.opportunities (
        identity_id,
        title,
        description,
        profession,
        kind,
        compensation,
        location,
        remote,
        currency,
        budget_min,
        budget_max,
        closes_at
    )
    VALUES (
        v_actor,
        btrim(coalesce(p_title, '')),
        btrim(coalesce(p_description, '')),
        btrim(coalesce(p_profession, '')),
        p_kind,
        p_compensation,
        nullif(btrim(p_location), ''),
        coalesce(p_remote, false),
        nullif(upper(btrim(p_currency)), ''),
        p_budget_min,
        p_budget_max,
        p_closes_at
    )
    RETURNING * INTO v_item;

    RETURN to_jsonb(v_item);

END;

$function$;

-- =====================================================
-- BROWSE / MY OPPORTUNITIES / MY INTERESTS
-- =====================================================

CREATE FUNCTION public.get_opportunities(
    p_view text DEFAULT 'explore',
    p_query text DEFAULT '',
    p_kind public.opportunity_kind DEFAULT NULL,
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
    v_actor uuid;
    v_query text;

BEGIN

    v_actor := admin.get_social_actor();

    v_query := lower(btrim(coalesce(p_query, '')));

    IF p_view IS NULL
       OR p_view NOT IN ('explore', 'mine', 'interested')
       OR char_length(v_query) > 100
       OR p_limit IS NULL
       OR p_limit NOT BETWEEN 1 AND 50
       OR p_offset IS NULL
       OR p_offset NOT BETWEEN 0 AND 10000 THEN

        RAISE EXCEPTION 'Invalid opportunity filter.'
            USING ERRCODE = '22023';

    END IF;

    RETURN (

        SELECT coalesce(
            jsonb_agg(
                q.item
                ORDER BY q.created_at DESC, q.id DESC
            ),
            '[]'::jsonb
        )

        FROM (

            SELECT
                o.id,
                o.created_at,

                jsonb_build_object(
                    'id', o.id,
                    'identity_id', o.identity_id,
                    'title', o.title,
                    'description', o.description,
                    'profession', o.profession,
                    'kind', o.kind,
                    'compensation', o.compensation,
                    'location', o.location,
                    'remote', o.remote,
                    'currency', o.currency,
                    'budget_min', o.budget_min,
                    'budget_max', o.budget_max,
                    'status', o.status,
                    'version', o.version,
                    'created_at', o.created_at,
                    'closes_at', o.closes_at,
                    'restricted', o.restricted_at IS NOT NULL,

                    'is_owner',
                        o.identity_id = v_actor,

                    'is_open',
                        o.status = 'open'
                        AND o.restricted_at IS NULL
                        AND (
                            o.closes_at IS NULL
                            OR o.closes_at >
                                statement_timestamp()
                        ),

                    'author_handle',
                        i.handle::text,

                    'author_name',
                        i.display_name,

                    'viewer_interest_id',
                        own_interest.id,

                    'viewer_interest_status',
                        own_interest.status,

                    'viewer_interest_version',
                        own_interest.version,

                    'interest_count',

                        CASE

                            WHEN o.identity_id = v_actor

                            THEN (
                                SELECT count(*)
                                FROM public.opportunity_interests x

                                WHERE x.opportunity_id = o.id
                                  AND x.status <> 'withdrawn'
                                  AND public.is_identity_public(
                                      x.identity_id
                                  )
                                  AND NOT admin.is_social_pair_blocked(
                                      v_actor,
                                      x.identity_id
                                  )
                            )

                            ELSE NULL

                        END

                ) AS item

            FROM public.opportunities o

            JOIN public.identities i
                ON i.id = o.identity_id

            LEFT JOIN public.opportunity_interests own_interest
                ON own_interest.opportunity_id = o.id
                AND own_interest.identity_id = v_actor

            WHERE (

                (
                    p_view = 'mine'
                    AND o.identity_id = v_actor
                )

                OR (

                    p_view = 'explore'
                    AND o.identity_id <> v_actor
                    AND o.status = 'open'
                    AND (
                        o.closes_at IS NULL
                        OR o.closes_at >
                            statement_timestamp()
                    )
                    AND admin.can_view_opportunity(o.id)
                )

                OR (

                    p_view = 'interested'
                    AND own_interest.id IS NOT NULL
                    AND own_interest.status <> 'withdrawn'
                    AND admin.can_view_opportunity(o.id)
                )

            )

            AND (p_kind IS NULL OR o.kind = p_kind)

            AND (
                v_query = ''

                OR strpos(
                    lower(o.title),
                    v_query
                ) > 0

                OR strpos(
                    lower(o.profession),
                    v_query
                ) > 0

                OR strpos(
                    lower(coalesce(o.location, '')),
                    v_query
                ) > 0
            )

            ORDER BY o.created_at DESC, o.id DESC

            LIMIT p_limit
            OFFSET p_offset

        ) q

    );

END;

$function$;

-- =====================================================
-- EXPRESS INTEREST
-- =====================================================

CREATE FUNCTION public.express_opportunity_interest(
    p_opportunity_id uuid,
    p_message text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE
    v_actor uuid;
    v_opportunity public.opportunities%ROWTYPE;
    v_interest public.opportunity_interests%ROWTYPE;
    v_message text;

BEGIN

    v_actor := admin.require_studio_actor();

    v_message := btrim(coalesce(p_message, ''));

    IF char_length(v_message) > 2000 THEN
        RAISE EXCEPTION 'Introduction is too long.'
            USING ERRCODE = '22023';
    END IF;

    SELECT o.*
    INTO v_opportunity
    FROM public.opportunities o
    WHERE o.id = p_opportunity_id;

    IF NOT FOUND
       OR v_actor = v_opportunity.identity_id THEN

        RAISE EXCEPTION 'Opportunity unavailable.'
            USING ERRCODE = '42501';

    END IF;

    PERFORM admin.lock_social_pair(
        v_actor,
        v_opportunity.identity_id
    );

    SELECT o.*
    INTO v_opportunity
    FROM public.opportunities o
    WHERE o.id = p_opportunity_id
    FOR UPDATE;

    IF NOT FOUND
       OR public.is_identity_public(v_actor) IS NOT TRUE
       OR admin.can_view_opportunity(p_opportunity_id)
           IS NOT TRUE
       OR admin.is_social_pair_blocked(
           v_actor,
           v_opportunity.identity_id
       )
       OR v_opportunity.status <> 'open'
       OR (
           v_opportunity.closes_at IS NOT NULL
           AND v_opportunity.closes_at <= clock_timestamp()
       ) THEN

        RAISE EXCEPTION 'Opportunity unavailable.'
            USING ERRCODE = '42501';

    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.opportunity_interests x

        WHERE x.opportunity_id = p_opportunity_id
          AND x.identity_id = v_actor
    ) THEN

        RAISE EXCEPTION
            'You have already registered interest.'
            USING ERRCODE = '22023';

    END IF;

    IF (
        SELECT count(*)
        FROM public.opportunity_interests x

        WHERE x.identity_id = v_actor
          AND x.created_at >
              clock_timestamp() - interval '24 hours'
    ) >= 30 THEN

        RAISE EXCEPTION
            'Daily expression-of-interest limit reached.'
            USING ERRCODE = '22023';

    END IF;

    INSERT INTO public.opportunity_interests (
        opportunity_id,
        identity_id,
        message
    )
    VALUES (
        p_opportunity_id,
        v_actor,
        v_message
    )
    RETURNING * INTO v_interest;

    RETURN to_jsonb(v_interest);

END;

$function$;

-- =====================================================
-- REVIEW INTERESTED PROFESSIONALS
-- =====================================================

CREATE FUNCTION public.get_opportunity_interests(
    p_opportunity_id uuid,
    p_limit integer DEFAULT 30,
    p_offset integer DEFAULT 0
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

    IF p_limit IS NULL
       OR p_limit NOT BETWEEN 1 AND 50
       OR p_offset IS NULL
       OR p_offset NOT BETWEEN 0 AND 10000 THEN

        RAISE EXCEPTION 'Invalid pagination.'
            USING ERRCODE = '22023';

    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.opportunities o

        WHERE o.id = p_opportunity_id
          AND o.identity_id = v_actor
          AND o.restricted_at IS NULL
    ) THEN

        RAISE EXCEPTION 'Opportunity access denied.'
            USING ERRCODE = '42501';

    END IF;

    RETURN (

        SELECT coalesce(
            jsonb_agg(
                q.item
                ORDER BY q.created_at DESC, q.id DESC
            ),
            '[]'::jsonb
        )

        FROM (

            SELECT
                x.id,
                x.created_at,

                jsonb_build_object(
                    'id', x.id,
                    'identity_id', x.identity_id,
                    'handle', profile.handle,
                    'display_name', profile.display_name,
                    'headline', profile.headline,
                    'verification_tier',
                        profile.verification_tier,
                    'message', x.message,
                    'status', x.status,
                    'version', x.version,
                    'created_at', x.created_at
                ) AS item

            FROM public.opportunity_interests x

            JOIN public.identities i
                ON i.id = x.identity_id

            JOIN LATERAL public.get_public_profile(
                i.handle::text
            ) profile
                ON profile.identity_id = x.identity_id

            WHERE x.opportunity_id = p_opportunity_id
              AND x.status <> 'withdrawn'

              AND NOT admin.is_social_pair_blocked(
                  v_actor,
                  x.identity_id
              )

            ORDER BY x.created_at DESC, x.id DESC

            LIMIT p_limit
            OFFSET p_offset

        ) q

    );

END;

$function$;

-- =====================================================
-- SHORTLIST / DECLINE / WITHDRAW
-- =====================================================

CREATE FUNCTION public.manage_opportunity_interest(
    p_interest_id uuid,
    p_expected_version integer,
    p_action text
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE
    v_actor uuid;
    v_interest public.opportunity_interests%ROWTYPE;
    v_opportunity public.opportunities%ROWTYPE;
    v_status public.opportunity_interest_status;

BEGIN

    v_actor := admin.require_studio_actor();

    IF p_action IS NULL
       OR p_action NOT IN (
           'shortlist',
           'decline',
           'withdraw'
       ) THEN

        RAISE EXCEPTION 'Invalid interest action.'
            USING ERRCODE = '22023';

    END IF;

    SELECT x.*
    INTO v_interest
    FROM public.opportunity_interests x
    WHERE x.id = p_interest_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Interest unavailable.'
            USING ERRCODE = '42501';
    END IF;

    SELECT o.*
    INTO v_opportunity
    FROM public.opportunities o
    WHERE o.id = v_interest.opportunity_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Opportunity unavailable.'
            USING ERRCODE = '42501';
    END IF;

    IF p_action = 'withdraw' THEN

        IF v_interest.identity_id <> v_actor THEN
            RAISE EXCEPTION 'Interest access denied.'
                USING ERRCODE = '42501';
        END IF;

        v_status := 'withdrawn';

    ELSE

        IF v_opportunity.identity_id <> v_actor THEN
            RAISE EXCEPTION 'Interest access denied.'
                USING ERRCODE = '42501';
        END IF;

        v_status := CASE
            WHEN p_action = 'shortlist'
            THEN 'shortlisted'::public.opportunity_interest_status
            ELSE 'declined'::public.opportunity_interest_status
        END;

    END IF;

    PERFORM admin.lock_social_pair(
        v_opportunity.identity_id,
        v_interest.identity_id
    );

    SELECT o.*
    INTO v_opportunity
    FROM public.opportunities o
    WHERE o.id = v_interest.opportunity_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Opportunity unavailable.'
            USING ERRCODE = '42501';
    END IF;

    SELECT x.*
    INTO v_interest
    FROM public.opportunity_interests x
    WHERE x.id = p_interest_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Interest unavailable.'
            USING ERRCODE = '42501';
    END IF;

    IF p_expected_version IS NULL
       OR v_interest.version <> p_expected_version THEN

        RAISE EXCEPTION 'Interest has changed. Refresh first.'
            USING ERRCODE = '40001';

    END IF;

    IF v_interest.status = 'withdrawn'
       OR v_interest.status = 'declined'
       OR v_interest.status = v_status THEN

        RAISE EXCEPTION 'Interest action unavailable.'
            USING ERRCODE = '22023';

    END IF;

    IF p_action <> 'withdraw' AND (

        v_opportunity.restricted_at IS NOT NULL

        OR public.is_identity_public(
            v_interest.identity_id
        ) IS NOT TRUE

        OR admin.is_social_pair_blocked(
            v_opportunity.identity_id,
            v_interest.identity_id
        )

    ) THEN

        RAISE EXCEPTION 'Professional unavailable.'
            USING ERRCODE = '42501';

    END IF;

    UPDATE public.opportunity_interests x

    SET
        status = v_status,
        version = x.version + 1,
        updated_at = clock_timestamp()

    WHERE x.id = p_interest_id

    RETURNING * INTO v_interest;

    RETURN to_jsonb(v_interest);

END;

$function$;

-- =====================================================
-- CLOSE OPPORTUNITY
-- =====================================================

CREATE FUNCTION public.close_opportunity(
    p_opportunity_id uuid,
    p_expected_version integer
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE
    v_actor uuid;
    v_item public.opportunities%ROWTYPE;

BEGIN

    v_actor := admin.require_studio_actor();

    SELECT o.*
    INTO v_item
    FROM public.opportunities o

    WHERE o.id = p_opportunity_id
      AND o.identity_id = v_actor

    FOR UPDATE;

    IF NOT FOUND THEN

        RAISE EXCEPTION 'Opportunity access denied.'
            USING ERRCODE = '42501';

    END IF;

    IF p_expected_version IS NULL
       OR v_item.version <> p_expected_version THEN

        RAISE EXCEPTION
            'Opportunity has changed. Refresh first.'
            USING ERRCODE = '40001';

    END IF;

    IF v_item.status <> 'open' THEN

        RAISE EXCEPTION 'Opportunity is already closed.'
            USING ERRCODE = '22023';

    END IF;

    UPDATE public.opportunities o

    SET
        status = 'closed',
        version = o.version + 1,
        updated_at = clock_timestamp()

    WHERE o.id = p_opportunity_id

    RETURNING * INTO v_item;

    RETURN to_jsonb(v_item);

END;

$function$;

-- =====================================================
-- FUNCTION SECURITY
-- =====================================================

REVOKE ALL ON FUNCTION
    admin.can_view_opportunity(uuid)
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION

    public.publish_opportunity(
        text, text, text,
        public.opportunity_kind,
        public.opportunity_compensation,
        text, boolean, text,
        numeric, numeric, timestamptz
    ),

    public.get_opportunities(
        text, text,
        public.opportunity_kind,
        integer, integer
    ),

    public.express_opportunity_interest(uuid, text),

    public.get_opportunity_interests(uuid, integer, integer),

    public.manage_opportunity_interest(uuid, integer, text),

    public.close_opportunity(uuid, integer)

FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION

    public.publish_opportunity(
        text, text, text,
        public.opportunity_kind,
        public.opportunity_compensation,
        text, boolean, text,
        numeric, numeric, timestamptz
    ),

    public.get_opportunities(
        text, text,
        public.opportunity_kind,
        integer, integer
    ),

    public.express_opportunity_interest(uuid, text),

    public.get_opportunity_interests(uuid, integer, integer),

    public.manage_opportunity_interest(uuid, integer, text),

    public.close_opportunity(uuid, integer)

TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
