BEGIN;

-- =====================================================
-- COMMERCIAL CURRENCY CATALOGUE
-- =====================================================

CREATE TABLE public.rate_card_currencies (
    code text PRIMARY KEY,
    name text NOT NULL,
    minor_units integer NOT NULL,
    active boolean NOT NULL DEFAULT true,

    CHECK (code ~ '^[A-Z]{3}$'),
    CHECK (minor_units BETWEEN 0 AND 3)
);

INSERT INTO public.rate_card_currencies (
    code, name, minor_units
)
VALUES
    ('ZAR', 'South African Rand', 2),
    ('USD', 'US Dollar', 2),
    ('GBP', 'British Pound', 2),
    ('EUR', 'Euro', 2),
    ('AUD', 'Australian Dollar', 2),
    ('CAD', 'Canadian Dollar', 2),
    ('NZD', 'New Zealand Dollar', 2),
    ('CHF', 'Swiss Franc', 2),
    ('JPY', 'Japanese Yen', 0),
    ('CNY', 'Chinese Yuan', 2),
    ('INR', 'Indian Rupee', 2),
    ('NGN', 'Nigerian Naira', 2),
    ('KES', 'Kenyan Shilling', 2),
    ('GHS', 'Ghanaian Cedi', 2),
    ('AED', 'UAE Dirham', 2),
    ('SAR', 'Saudi Riyal', 2),
    ('SGD', 'Singapore Dollar', 2),
    ('BRL', 'Brazilian Real', 2),
    ('MXN', 'Mexican Peso', 2),
    ('BWP', 'Botswana Pula', 2),
    ('NAD', 'Namibian Dollar', 2),
    ('ZMW', 'Zambian Kwacha', 2);

-- =====================================================
-- RATE CARD DOMAIN TYPES
-- =====================================================

CREATE TYPE public.rate_card_visibility AS ENUM (
    'public',
    'on_request',
    'private'
);

CREATE TYPE public.rate_card_status AS ENUM (
    'draft',
    'published',
    'archived'
);

CREATE TYPE public.rate_card_pricing_model AS ENUM (
    'fixed',
    'starting_from',
    'quotation'
);

CREATE TYPE public.rate_card_item_status AS ENUM (
    'active',
    'archived'
);

-- =====================================================
-- PRIMARY RATE CARD
-- =====================================================

CREATE TABLE public.rate_cards (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    identity_id uuid NOT NULL UNIQUE
        REFERENCES public.identities(id)
        ON DELETE CASCADE,

    title text NOT NULL DEFAULT 'My rate card',

    introduction text,

    currency_code text NOT NULL DEFAULT 'ZAR'
        REFERENCES public.rate_card_currencies(code),

    commercial_terms text,

    visibility public.rate_card_visibility
        NOT NULL DEFAULT 'private',

    status public.rate_card_status
        NOT NULL DEFAULT 'draft',

    version integer NOT NULL DEFAULT 1,

    created_at timestamptz NOT NULL DEFAULT now(),

    updated_at timestamptz NOT NULL DEFAULT now(),

    published_at timestamptz,

    UNIQUE (id, identity_id),

    CHECK (
        char_length(btrim(title))
        BETWEEN 1 AND 120
    ),

    CHECK (
        introduction IS NULL
        OR char_length(introduction) <= 2000
    ),

    CHECK (
        commercial_terms IS NULL
        OR char_length(commercial_terms) <= 5000
    ),

    CHECK (version >= 1),

    CHECK (
        status <> 'published'
        OR published_at IS NOT NULL
    )
);

-- =====================================================
-- INDIVIDUAL PROFESSIONAL SERVICES
-- =====================================================

CREATE TABLE public.rate_card_services (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    rate_card_id uuid NOT NULL
        REFERENCES public.rate_cards(id)
        ON DELETE CASCADE,

    external_account_id uuid
        REFERENCES public.external_platform_accounts(id)
        ON DELETE RESTRICT,

    name text NOT NULL,

    description text,

    pricing_model public.rate_card_pricing_model
        NOT NULL,

    amount numeric,

    billing_unit text NOT NULL,

    estimated_delivery_days integer,

    commercial_terms text,

    status public.rate_card_item_status
        NOT NULL DEFAULT 'active',

    sort_order integer NOT NULL DEFAULT 0,

    version integer NOT NULL DEFAULT 1,

    created_at timestamptz NOT NULL DEFAULT now(),

    updated_at timestamptz NOT NULL DEFAULT now(),

    UNIQUE (id, rate_card_id),

    CHECK (
        char_length(btrim(name))
        BETWEEN 1 AND 150
    ),

    CHECK (
        description IS NULL
        OR char_length(description) <= 3000
    ),

    CHECK (
        char_length(btrim(billing_unit))
        BETWEEN 1 AND 80
    ),

    CHECK (
        commercial_terms IS NULL
        OR char_length(commercial_terms) <= 3000
    ),

    CHECK (
        estimated_delivery_days IS NULL
        OR estimated_delivery_days BETWEEN 1 AND 3650
    ),

    CHECK (
        (
            pricing_model = 'quotation'
            AND amount IS NULL
        )
        OR
        (
            pricing_model IN ('fixed', 'starting_from')
            AND amount IS NOT NULL
            AND amount >= 0
            AND amount <= 1000000000
            AND amount = round(amount, 3)
        )
    ),

    CHECK (sort_order BETWEEN 0 AND 10000),

    CHECK (version >= 1)
);

CREATE INDEX rate_card_services_card_idx
ON public.rate_card_services (
    rate_card_id,
    status,
    sort_order
);

CREATE INDEX rate_card_services_platform_idx
ON public.rate_card_services (
    external_account_id
);

-- =====================================================
-- COMMERCIAL PACKAGES
-- =====================================================

CREATE TABLE public.rate_card_packages (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    rate_card_id uuid NOT NULL
        REFERENCES public.rate_cards(id)
        ON DELETE CASCADE,

    name text NOT NULL,

    description text,

    pricing_model public.rate_card_pricing_model
        NOT NULL,

    amount numeric,

    commercial_terms text,

    status public.rate_card_item_status
        NOT NULL DEFAULT 'active',

    sort_order integer NOT NULL DEFAULT 0,

    version integer NOT NULL DEFAULT 1,

    created_at timestamptz NOT NULL DEFAULT now(),

    updated_at timestamptz NOT NULL DEFAULT now(),

    UNIQUE (id, rate_card_id),

    CHECK (
        char_length(btrim(name))
        BETWEEN 1 AND 150
    ),

    CHECK (
        description IS NULL
        OR char_length(description) <= 3000
    ),

    CHECK (
        commercial_terms IS NULL
        OR char_length(commercial_terms) <= 3000
    ),

    CHECK (
        (
            pricing_model = 'quotation'
            AND amount IS NULL
        )
        OR
        (
            pricing_model IN ('fixed', 'starting_from')
            AND amount IS NOT NULL
            AND amount >= 0
            AND amount <= 1000000000
            AND amount = round(amount, 3)
        )
    ),

    CHECK (sort_order BETWEEN 0 AND 10000),

    CHECK (version >= 1)
);

CREATE INDEX rate_card_packages_card_idx
ON public.rate_card_packages (
    rate_card_id,
    status,
    sort_order
);

-- =====================================================
-- PACKAGE DELIVERABLES
-- =====================================================

CREATE TABLE public.rate_card_package_items (
    package_id uuid NOT NULL,

    rate_card_id uuid NOT NULL,

    service_id uuid NOT NULL,

    quantity integer NOT NULL DEFAULT 1,

    notes text,

    sort_order integer NOT NULL DEFAULT 0,

    PRIMARY KEY (package_id, service_id),

    FOREIGN KEY (package_id, rate_card_id)
        REFERENCES public.rate_card_packages(
            id, rate_card_id
        )
        ON DELETE CASCADE,

    FOREIGN KEY (service_id, rate_card_id)
        REFERENCES public.rate_card_services(
            id, rate_card_id
        )
        ON DELETE NO ACTION,

    CHECK (quantity BETWEEN 1 AND 10000),

    CHECK (
        notes IS NULL
        OR char_length(notes) <= 1000
    ),

    CHECK (sort_order BETWEEN 0 AND 10000)
);

CREATE INDEX rate_card_package_items_service_idx
ON public.rate_card_package_items (
    service_id,
    rate_card_id
);

-- =====================================================
-- DATABASE SECURITY
-- =====================================================

ALTER TABLE public.rate_card_currencies
ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.rate_cards
ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.rate_card_services
ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.rate_card_packages
ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.rate_card_package_items
ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
    public.rate_card_currencies,
    public.rate_cards,
    public.rate_card_services,
    public.rate_card_packages,
    public.rate_card_package_items
FROM PUBLIC, anon, authenticated, service_role;

-- =====================================================
-- INTERNAL OWNER AUTHORIZATION
-- =====================================================

CREATE FUNCTION admin.require_rate_card_owner(
    p_identity_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE
    v_actor uuid;

BEGIN

    v_actor := public.current_application_user_id();

    IF v_actor IS NULL

       OR public.owns_individual_identity(
           p_identity_id
       ) IS NOT TRUE THEN

        RAISE EXCEPTION 'Rate card access denied.'
            USING ERRCODE = '42501';

    END IF;

    -- Lock the identity before its commercial records.

    PERFORM i.id
    FROM public.identities i
    WHERE i.id = p_identity_id
      AND i.kind = 'individual'
      AND i.status <> 'archived'
    FOR UPDATE;

    IF NOT FOUND THEN

        RAISE EXCEPTION 'Identity unavailable.'
            USING ERRCODE = '42501';

    END IF;

    -- Revalidate active account eligibility.

    PERFORM u.id
    FROM public.users u
    WHERE u.id = v_actor
      AND u.status = 'active'
    FOR UPDATE;

    IF NOT FOUND

       OR public.owns_individual_identity(
           p_identity_id
       ) IS NOT TRUE THEN

        RAISE EXCEPTION 'Rate card access denied.'
            USING ERRCODE = '42501';

    END IF;

    RETURN v_actor;

END;
$function$;

-- =====================================================
-- INTERNAL RATE CARD LOCK
-- =====================================================

CREATE FUNCTION admin.lock_owned_rate_card(
    p_rate_card_id uuid,
    p_expected_version integer
)
RETURNS public.rate_cards
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE
    v_identity_id uuid;
    v_card public.rate_cards%ROWTYPE;

BEGIN

    SELECT c.identity_id
    INTO v_identity_id
    FROM public.rate_cards c
    WHERE c.id = p_rate_card_id;

    IF NOT FOUND THEN

        RAISE EXCEPTION 'Rate card access denied.'
            USING ERRCODE = '42501';

    END IF;

    PERFORM admin.require_rate_card_owner(
        v_identity_id
    );

    SELECT c.*
    INTO v_card
    FROM public.rate_cards c
    WHERE c.id = p_rate_card_id
    FOR UPDATE;

    IF NOT FOUND THEN

        RAISE EXCEPTION 'Rate card unavailable.'
            USING ERRCODE = 'P0002';

    END IF;

    IF p_expected_version IS NULL
       OR v_card.version <> p_expected_version THEN

        RAISE EXCEPTION 'Rate card has changed. Refresh and try again.'
            USING ERRCODE = '40001';

    END IF;

    RETURN v_card;

END;
$function$;

-- =====================================================
-- INTERNAL PRICE VALIDATION
-- =====================================================

CREATE FUNCTION admin.validate_rate_card_price(
    p_currency_code text,
    p_pricing_model public.rate_card_pricing_model,
    p_amount numeric
)
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE
    v_minor_units integer;

BEGIN

    SELECT c.minor_units
    INTO v_minor_units
    FROM public.rate_card_currencies c
    WHERE c.code = p_currency_code
      AND c.active = true;

    IF NOT FOUND THEN

        RAISE EXCEPTION 'Unsupported currency.'
            USING ERRCODE = '22023';

    END IF;

    IF p_pricing_model IS NULL THEN

        RAISE EXCEPTION 'Pricing model required.'
            USING ERRCODE = '22023';

    END IF;

    IF p_pricing_model = 'quotation' THEN

        IF p_amount IS NOT NULL THEN

            RAISE EXCEPTION
                'Quotation-based services cannot contain a fixed amount.'
                USING ERRCODE = '22023';

        END IF;

    ELSE

        IF p_amount IS NULL

           OR p_amount::text IN (
               'NaN', 'Infinity', '-Infinity'
           )

           OR p_amount < 0

           OR p_amount > 1000000000

           OR p_amount <> round(
               p_amount,
               v_minor_units
           ) THEN

            RAISE EXCEPTION
                'Invalid amount or currency precision.'
                USING ERRCODE = '22023';

        END IF;

    END IF;

END;
$function$;

-- =====================================================
-- INTERNAL CARD VERSION MANAGEMENT
-- =====================================================

CREATE FUNCTION admin.bump_rate_card_version(
    p_rate_card_id uuid
)
RETURNS integer
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$

    UPDATE public.rate_cards c
    SET
        version = c.version + 1,
        updated_at = clock_timestamp()
    WHERE c.id = p_rate_card_id
    RETURNING c.version;

$function$;

-- =====================================================
-- CURRENCY CATALOGUE RPC
-- =====================================================

CREATE FUNCTION public.list_rate_card_currencies()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

    SELECT coalesce(
        jsonb_agg(
            jsonb_build_object(
                'code', c.code,
                'name', c.name,
                'minor_units', c.minor_units
            )
            ORDER BY c.code
        ),
        '[]'::jsonb
    )
    FROM public.rate_card_currencies c
    WHERE c.active = true;

$function$;

-- =====================================================
-- CREATE OR UPDATE PRIMARY RATE CARD
-- =====================================================

CREATE FUNCTION public.save_rate_card(
    p_identity_id uuid,
    p_title text,
    p_currency_code text,
    p_introduction text DEFAULT NULL,
    p_commercial_terms text DEFAULT NULL,
    p_visibility public.rate_card_visibility
        DEFAULT 'private',
    p_expected_version integer DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE

    v_card public.rate_cards%ROWTYPE;

    v_currency text;

BEGIN

    PERFORM admin.require_rate_card_owner(
        p_identity_id
    );

    v_currency := upper(btrim(p_currency_code));

    IF p_title IS NULL

       OR char_length(btrim(p_title))
          NOT BETWEEN 1 AND 120

       OR p_visibility IS NULL THEN

        RAISE EXCEPTION 'Invalid rate card details.'
            USING ERRCODE = '22023';

    END IF;

    IF char_length(coalesce(p_introduction, '')) > 2000
       OR char_length(coalesce(p_commercial_terms, '')) > 5000 THEN

        RAISE EXCEPTION 'Rate card text exceeds maximum length.'
            USING ERRCODE = '22023';

    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.rate_card_currencies c
        WHERE c.code = v_currency
          AND c.active = true
    ) THEN

        RAISE EXCEPTION 'Unsupported currency.'
            USING ERRCODE = '22023';

    END IF;

    SELECT c.*
    INTO v_card
    FROM public.rate_cards c
    WHERE c.identity_id = p_identity_id
    FOR UPDATE;

    IF NOT FOUND THEN

        IF p_expected_version IS NOT NULL THEN

            RAISE EXCEPTION 'Unexpected rate card version.'
                USING ERRCODE = '22023';

        END IF;

        INSERT INTO public.rate_cards (
            identity_id,
            title,
            currency_code,
            introduction,
            commercial_terms,
            visibility
        )
        VALUES (
            p_identity_id,
            btrim(p_title),
            v_currency,
            nullif(btrim(p_introduction), ''),
            nullif(btrim(p_commercial_terms), ''),
            p_visibility
        )
        RETURNING * INTO v_card;

    ELSE

        IF p_expected_version IS NULL
           OR v_card.version <> p_expected_version THEN

            RAISE EXCEPTION 'Rate card has changed.'
                USING ERRCODE = '40001';

        END IF;

        IF v_card.status = 'archived' THEN

            RAISE EXCEPTION 'Archived rate card is read-only.'
                USING ERRCODE = '22023';

        END IF;

        -- Never silently reinterpret existing monetary
        -- amounts in a different currency.

        IF v_card.currency_code <> v_currency

           AND (

               EXISTS (
                   SELECT 1
                   FROM public.rate_card_services s
                   WHERE s.rate_card_id = v_card.id
                     AND s.amount IS NOT NULL
               )

               OR EXISTS (
                   SELECT 1
                   FROM public.rate_card_packages p
                   WHERE p.rate_card_id = v_card.id
                     AND p.amount IS NOT NULL
               )

           ) THEN

            RAISE EXCEPTION
                'Currency cannot change while priced offerings exist.'
                USING ERRCODE = '22023';

        END IF;

        UPDATE public.rate_cards c
        SET
            title = btrim(p_title),
            currency_code = v_currency,
            introduction = nullif(
                btrim(p_introduction), ''
            ),
            commercial_terms = nullif(
                btrim(p_commercial_terms), ''
            ),
            visibility = p_visibility,
            version = c.version + 1,
            updated_at = clock_timestamp()
        WHERE c.id = v_card.id
        RETURNING * INTO v_card;

    END IF;

    RETURN to_jsonb(v_card);

END;
$function$;

-- =====================================================
-- CREATE OR UPDATE INDIVIDUAL SERVICE
-- =====================================================

CREATE FUNCTION public.save_rate_card_service(
    p_rate_card_id uuid,
    p_expected_card_version integer,
    p_name text,
    p_pricing_model public.rate_card_pricing_model,
    p_amount numeric,
    p_billing_unit text,
    p_description text DEFAULT NULL,
    p_external_account_id uuid DEFAULT NULL,
    p_estimated_delivery_days integer DEFAULT NULL,
    p_commercial_terms text DEFAULT NULL,
    p_sort_order integer DEFAULT 0,
    p_service_id uuid DEFAULT NULL,
    p_expected_service_version integer DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE

    v_card public.rate_cards%ROWTYPE;

    v_service public.rate_card_services%ROWTYPE;

    v_version integer;

BEGIN

    v_card := admin.lock_owned_rate_card(
        p_rate_card_id,
        p_expected_card_version
    );

    IF v_card.status = 'archived' THEN

        RAISE EXCEPTION 'Archived rate card is read-only.'
            USING ERRCODE = '22023';

    END IF;

    PERFORM admin.validate_rate_card_price(
        v_card.currency_code,
        p_pricing_model,
        p_amount
    );

    IF p_external_account_id IS NOT NULL

       AND NOT EXISTS (

           SELECT 1

           FROM public.external_platform_accounts a

           WHERE a.id = p_external_account_id

             AND a.identity_id = v_card.identity_id

             AND a.status = 'active'

       ) THEN

        RAISE EXCEPTION
            'External platform account is unavailable.'
            USING ERRCODE = '22023';

    END IF;

    IF p_service_id IS NULL THEN

        IF p_expected_service_version IS NOT NULL THEN

            RAISE EXCEPTION 'Unexpected service version.'
                USING ERRCODE = '22023';

        END IF;

        IF (
            SELECT count(*)
            FROM public.rate_card_services s
            WHERE s.rate_card_id = v_card.id
        ) >= 200 THEN

            RAISE EXCEPTION 'Maximum service limit reached.'
                USING ERRCODE = '22023';

        END IF;

        INSERT INTO public.rate_card_services (
            rate_card_id,
            external_account_id,
            name,
            description,
            pricing_model,
            amount,
            billing_unit,
            estimated_delivery_days,
            commercial_terms,
            sort_order
        )
        VALUES (
            v_card.id,
            p_external_account_id,
            btrim(p_name),
            nullif(btrim(p_description), ''),
            p_pricing_model,
            p_amount,
            btrim(p_billing_unit),
            p_estimated_delivery_days,
            nullif(btrim(p_commercial_terms), ''),
            p_sort_order
        )
        RETURNING * INTO v_service;

    ELSE

        SELECT s.*
        INTO v_service
        FROM public.rate_card_services s
        WHERE s.id = p_service_id
          AND s.rate_card_id = v_card.id
          AND s.status = 'active'
        FOR UPDATE;

        IF NOT FOUND THEN

            RAISE EXCEPTION 'Service unavailable.'
                USING ERRCODE = 'P0002';

        END IF;

        IF p_expected_service_version IS NULL

           OR v_service.version
               <> p_expected_service_version THEN

            RAISE EXCEPTION 'Service has changed.'
                USING ERRCODE = '40001';

        END IF;

        UPDATE public.rate_card_services s
        SET
            external_account_id = p_external_account_id,
            name = btrim(p_name),
            description = nullif(
                btrim(p_description), ''
            ),
            pricing_model = p_pricing_model,
            amount = p_amount,
            billing_unit = btrim(p_billing_unit),
            estimated_delivery_days =
                p_estimated_delivery_days,
            commercial_terms = nullif(
                btrim(p_commercial_terms), ''
            ),
            sort_order = p_sort_order,
            version = s.version + 1,
            updated_at = clock_timestamp()
        WHERE s.id = p_service_id
        RETURNING * INTO v_service;

    END IF;

    v_version := admin.bump_rate_card_version(
        v_card.id
    );

    RETURN jsonb_build_object(
        'service', to_jsonb(v_service),
        'rate_card_version', v_version
    );

END;
$function$;

-- =====================================================
-- CREATE OR UPDATE COMMERCIAL PACKAGE
-- =====================================================

CREATE FUNCTION public.save_rate_card_package(
    p_rate_card_id uuid,
    p_expected_card_version integer,
    p_name text,
    p_pricing_model public.rate_card_pricing_model,
    p_amount numeric,
    p_items jsonb,
    p_description text DEFAULT NULL,
    p_commercial_terms text DEFAULT NULL,
    p_sort_order integer DEFAULT 0,
    p_package_id uuid DEFAULT NULL,
    p_expected_package_version integer DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE

    v_card public.rate_cards%ROWTYPE;

    v_package public.rate_card_packages%ROWTYPE;

    v_item jsonb;

    v_service_id uuid;

    v_quantity integer;

    v_order integer := 0;

    v_seen uuid[] := ARRAY[]::uuid[];

    v_version integer;

BEGIN

    v_card := admin.lock_owned_rate_card(
        p_rate_card_id,
        p_expected_card_version
    );

    IF v_card.status = 'archived' THEN

        RAISE EXCEPTION 'Archived rate card is read-only.'
            USING ERRCODE = '22023';

    END IF;

    PERFORM admin.validate_rate_card_price(
        v_card.currency_code,
        p_pricing_model,
        p_amount
    );

    IF p_items IS NULL

       OR jsonb_typeof(p_items) <> 'array' THEN

        RAISE EXCEPTION 'Package items must be an array.'
            USING ERRCODE = '22023';

    END IF;

    IF jsonb_array_length(p_items)
       NOT BETWEEN 1 AND 50 THEN

        RAISE EXCEPTION
            'Packages require between 1 and 50 services.'
            USING ERRCODE = '22023';

    END IF;

    -- Validate every package item before mutation.

    FOR v_item IN

        SELECT value
        FROM jsonb_array_elements(p_items)

    LOOP

        IF jsonb_typeof(v_item) <> 'object'

           OR jsonb_typeof(v_item->'service_id')
              IS DISTINCT FROM 'string'

           OR jsonb_typeof(v_item->'quantity')
              IS DISTINCT FROM 'number'

           OR (v_item->>'quantity') !~ '^[0-9]{1,5}$'

           OR (

               v_item ? 'notes'

               AND jsonb_typeof(v_item->'notes')
                   NOT IN ('string', 'null')

           ) THEN

            RAISE EXCEPTION 'Invalid package deliverable.'
                USING ERRCODE = '22023';

        END IF;

        v_service_id := (v_item->>'service_id')::uuid;

        v_quantity := (v_item->>'quantity')::integer;

        IF v_quantity NOT BETWEEN 1 AND 10000 THEN

            RAISE EXCEPTION 'Invalid deliverable quantity.'
                USING ERRCODE = '22023';

        END IF;

        IF char_length(
            coalesce(v_item->>'notes', '')
        ) > 1000 THEN

            RAISE EXCEPTION 'Deliverable notes are too long.'
                USING ERRCODE = '22023';

        END IF;

        IF v_service_id = ANY(v_seen) THEN

            RAISE EXCEPTION 'Duplicate service in package.'
                USING ERRCODE = '22023';

        END IF;

        v_seen := array_append(
            v_seen,
            v_service_id
        );

        IF NOT EXISTS (

            SELECT 1

            FROM public.rate_card_services s

            WHERE s.id = v_service_id

              AND s.rate_card_id = v_card.id

              AND s.status = 'active'

        ) THEN

            RAISE EXCEPTION 'Package service unavailable.'
                USING ERRCODE = '22023';

        END IF;

    END LOOP;

    IF p_package_id IS NULL THEN

        IF p_expected_package_version IS NOT NULL THEN

            RAISE EXCEPTION 'Unexpected package version.'
                USING ERRCODE = '22023';

        END IF;

        IF (
            SELECT count(*)
            FROM public.rate_card_packages p
            WHERE p.rate_card_id = v_card.id
        ) >= 100 THEN

            RAISE EXCEPTION 'Maximum package limit reached.'
                USING ERRCODE = '22023';

        END IF;

        INSERT INTO public.rate_card_packages (
            rate_card_id,
            name,
            description,
            pricing_model,
            amount,
            commercial_terms,
            sort_order
        )
        VALUES (
            v_card.id,
            btrim(p_name),
            nullif(btrim(p_description), ''),
            p_pricing_model,
            p_amount,
            nullif(btrim(p_commercial_terms), ''),
            p_sort_order
        )
        RETURNING * INTO v_package;

    ELSE

        SELECT p.*
        INTO v_package
        FROM public.rate_card_packages p
        WHERE p.id = p_package_id
          AND p.rate_card_id = v_card.id
          AND p.status = 'active'
        FOR UPDATE;

        IF NOT FOUND THEN

            RAISE EXCEPTION 'Package unavailable.'
                USING ERRCODE = 'P0002';

        END IF;

        IF p_expected_package_version IS NULL

           OR v_package.version
              <> p_expected_package_version THEN

            RAISE EXCEPTION 'Package has changed.'
                USING ERRCODE = '40001';

        END IF;

        UPDATE public.rate_card_packages p
        SET
            name = btrim(p_name),
            description = nullif(
                btrim(p_description), ''
            ),
            pricing_model = p_pricing_model,
            amount = p_amount,
            commercial_terms = nullif(
                btrim(p_commercial_terms), ''
            ),
            sort_order = p_sort_order,
            version = p.version + 1,
            updated_at = clock_timestamp()
        WHERE p.id = p_package_id
        RETURNING * INTO v_package;

        DELETE FROM public.rate_card_package_items i
        WHERE i.package_id = v_package.id;

    END IF;

    FOR v_item IN

        SELECT value
        FROM jsonb_array_elements(p_items)

    LOOP

        INSERT INTO public.rate_card_package_items (
            package_id,
            rate_card_id,
            service_id,
            quantity,
            notes,
            sort_order
        )
        VALUES (
            v_package.id,
            v_card.id,
            (v_item->>'service_id')::uuid,
            (v_item->>'quantity')::integer,
            nullif(btrim(v_item->>'notes'), ''),
            v_order
        );

        v_order := v_order + 1;

    END LOOP;

    v_version := admin.bump_rate_card_version(
        v_card.id
    );

    RETURN jsonb_build_object(
        'package', to_jsonb(v_package),
        'rate_card_version', v_version
    );

END;
$function$;

-- =====================================================
-- ARCHIVE COMMERCIAL OFFERING
-- =====================================================

CREATE FUNCTION public.archive_rate_card_item(
    p_rate_card_id uuid,
    p_expected_card_version integer,
    p_item_type text,
    p_item_id uuid,
    p_expected_item_version integer
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE

    v_card public.rate_cards%ROWTYPE;

    v_item_version integer;

    v_new_version integer;

BEGIN

    v_card := admin.lock_owned_rate_card(
        p_rate_card_id,
        p_expected_card_version
    );

    IF v_card.status = 'archived' THEN

        RAISE EXCEPTION 'Archived rate card is read-only.'
            USING ERRCODE = '22023';

    END IF;

    IF p_item_type = 'service' THEN

        SELECT s.version
        INTO v_item_version
        FROM public.rate_card_services s
        WHERE s.id = p_item_id
          AND s.rate_card_id = v_card.id
          AND s.status = 'active'
        FOR UPDATE;

        IF NOT FOUND THEN

            RAISE EXCEPTION 'Service unavailable.'
                USING ERRCODE = 'P0002';

        END IF;

        IF p_expected_item_version IS NULL

           OR v_item_version
               <> p_expected_item_version THEN

            RAISE EXCEPTION 'Service has changed.'
                USING ERRCODE = '40001';

        END IF;

        -- Do not break active package deliverables.

        IF EXISTS (

            SELECT 1

            FROM public.rate_card_package_items i

            JOIN public.rate_card_packages p
                ON p.id = i.package_id

            WHERE i.service_id = p_item_id

              AND p.status = 'active'

        ) THEN

            RAISE EXCEPTION
                'Remove this service from active packages first.'
                USING ERRCODE = '22023';

        END IF;

        UPDATE public.rate_card_services s
        SET
            status = 'archived',
            version = s.version + 1,
            updated_at = clock_timestamp()
        WHERE s.id = p_item_id;

    ELSIF p_item_type = 'package' THEN

        SELECT p.version
        INTO v_item_version
        FROM public.rate_card_packages p
        WHERE p.id = p_item_id
          AND p.rate_card_id = v_card.id
          AND p.status = 'active'
        FOR UPDATE;

        IF NOT FOUND THEN

            RAISE EXCEPTION 'Package unavailable.'
                USING ERRCODE = 'P0002';

        END IF;

        IF p_expected_item_version IS NULL

           OR v_item_version
               <> p_expected_item_version THEN

            RAISE EXCEPTION 'Package has changed.'
                USING ERRCODE = '40001';

        END IF;

        UPDATE public.rate_card_packages p
        SET
            status = 'archived',
            version = p.version + 1,
            updated_at = clock_timestamp()
        WHERE p.id = p_item_id;

    ELSE

        RAISE EXCEPTION 'Invalid commercial item type.'
            USING ERRCODE = '22023';

    END IF;

    v_new_version := admin.bump_rate_card_version(
        v_card.id
    );

    RETURN jsonb_build_object(
        'item_id', p_item_id,
        'item_type', p_item_type,
        'status', 'archived',
        'item_version', v_item_version + 1,
        'rate_card_version', v_new_version
    );

END;
$function$;

-- =====================================================
-- RATE CARD PUBLICATION LIFECYCLE
-- =====================================================

CREATE FUNCTION public.set_rate_card_status(
    p_rate_card_id uuid,
    p_expected_card_version integer,
    p_status public.rate_card_status
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE

    v_card public.rate_cards%ROWTYPE;

BEGIN

    v_card := admin.lock_owned_rate_card(
        p_rate_card_id,
        p_expected_card_version
    );

    IF p_status IS NULL

       OR p_status = v_card.status THEN

        RAISE EXCEPTION 'Invalid status transition.'
            USING ERRCODE = '22023';

    END IF;

    IF v_card.status = 'archived'

       AND p_status <> 'draft' THEN

        RAISE EXCEPTION
            'Restore an archived rate card to draft first.'
            USING ERRCODE = '22023';

    END IF;

    IF p_status = 'published' THEN

        IF NOT EXISTS (

            SELECT 1
            FROM public.rate_card_services s
            WHERE s.rate_card_id = v_card.id
              AND s.status = 'active'

        ) THEN

            RAISE EXCEPTION
                'Add at least one active service before publishing.'
                USING ERRCODE = '22023';

        END IF;

    END IF;

    UPDATE public.rate_cards c
    SET

        status = p_status,

        visibility = CASE

            WHEN p_status = 'archived'

            THEN 'private'::public.rate_card_visibility

            ELSE c.visibility

        END,

        published_at = CASE

            WHEN p_status = 'published'

            THEN clock_timestamp()

            ELSE NULL

        END,

        version = c.version + 1,

        updated_at = clock_timestamp()

    WHERE c.id = v_card.id
    RETURNING * INTO v_card;

    RETURN to_jsonb(v_card);

END;
$function$;

-- =====================================================
-- OWNER RATE CARD RETRIEVAL
-- =====================================================

CREATE FUNCTION public.get_my_rate_card(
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

        RAISE EXCEPTION 'Rate card access denied.'
            USING ERRCODE = '42501';

    END IF;

    RETURN (

        SELECT jsonb_build_object(

            'rate_card',

            to_jsonb(c),

            'currency_minor_units',

            currency.minor_units,

            'services',

            coalesce(

                (

                    SELECT jsonb_agg(

                        to_jsonb(s)

                        ||

                        jsonb_build_object(

                            'external_account',

                            CASE

                                WHEN a.id IS NULL

                                THEN NULL

                                ELSE jsonb_build_object(

                                    'account_id', a.id,

                                    'account_name', a.account_name,

                                    'platform_name',

                                    coalesce(
                                        platform.name,
                                        a.custom_platform_name
                                    ),

                                    'visibility', a.visibility,

                                    'status', a.status

                                )

                            END

                        )

                        ORDER BY s.sort_order, s.created_at, s.id

                    )

                    FROM public.rate_card_services s

                    LEFT JOIN public.external_platform_accounts a

                        ON a.id = s.external_account_id

                        AND a.identity_id = c.identity_id

                    LEFT JOIN public.external_platforms platform

                        ON platform.code = a.platform_code

                    WHERE s.rate_card_id = c.id

                ),

                '[]'::jsonb

            ),

            'packages',

            coalesce(

                (

                    SELECT jsonb_agg(

                        to_jsonb(p)

                        ||

                        jsonb_build_object(

                            'items',

                            coalesce(

                                (

                                    SELECT jsonb_agg(

                                        jsonb_build_object(

                                            'service_id',
                                                i.service_id,

                                            'service_name',
                                                s.name,

                                            'quantity',
                                                i.quantity,

                                            'notes',
                                                i.notes,

                                            'sort_order',
                                                i.sort_order

                                        )

                                        ORDER BY i.sort_order

                                    )

                                    FROM public.rate_card_package_items i

                                    JOIN public.rate_card_services s

                                        ON s.id = i.service_id

                                        AND s.rate_card_id = c.id

                                    WHERE i.package_id = p.id

                                ),

                                '[]'::jsonb

                            )

                        )

                        ORDER BY p.sort_order, p.created_at, p.id

                    )

                    FROM public.rate_card_packages p

                    WHERE p.rate_card_id = c.id

                ),

                '[]'::jsonb

            )

        )

        FROM public.rate_cards c

        JOIN public.rate_card_currencies currency

            ON currency.code = c.currency_code

        WHERE c.identity_id = p_identity_id

    );

END;
$function$;

-- =====================================================
-- INTERNAL FUNCTION PERMISSIONS
-- =====================================================

REVOKE ALL ON FUNCTION

    admin.require_rate_card_owner(uuid),

    admin.lock_owned_rate_card(uuid, integer),

    admin.validate_rate_card_price(
        text,
        public.rate_card_pricing_model,
        numeric
    ),

    admin.bump_rate_card_version(uuid)

FROM PUBLIC, anon, authenticated, service_role;

-- =====================================================
-- OWNER RPC PERMISSIONS
-- =====================================================

REVOKE ALL ON FUNCTION

    public.list_rate_card_currencies(),

    public.get_my_rate_card(uuid),

    public.save_rate_card(
        uuid,
        text,
        text,
        text,
        text,
        public.rate_card_visibility,
        integer
    ),

    public.save_rate_card_service(
        uuid,
        integer,
        text,
        public.rate_card_pricing_model,
        numeric,
        text,
        text,
        uuid,
        integer,
        text,
        integer,
        uuid,
        integer
    ),

    public.save_rate_card_package(
        uuid,
        integer,
        text,
        public.rate_card_pricing_model,
        numeric,
        jsonb,
        text,
        text,
        integer,
        uuid,
        integer
    ),

    public.archive_rate_card_item(
        uuid,
        integer,
        text,
        uuid,
        integer
    ),

    public.set_rate_card_status(
        uuid,
        integer,
        public.rate_card_status
    )

FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION

    public.list_rate_card_currencies(),

    public.get_my_rate_card(uuid),

    public.save_rate_card(
        uuid,
        text,
        text,
        text,
        text,
        public.rate_card_visibility,
        integer
    ),

    public.save_rate_card_service(
        uuid,
        integer,
        text,
        public.rate_card_pricing_model,
        numeric,
        text,
        text,
        uuid,
        integer,
        text,
        integer,
        uuid,
        integer
    ),

    public.save_rate_card_package(
        uuid,
        integer,
        text,
        public.rate_card_pricing_model,
        numeric,
        jsonb,
        text,
        text,
        integer,
        uuid,
        integer
    ),

    public.archive_rate_card_item(
        uuid,
        integer,
        text,
        uuid,
        integer
    ),

    public.set_rate_card_status(
        uuid,
        integer,
        public.rate_card_status
    )

TO authenticated;

-- Public pricing retrieval is deliberately deferred
-- until the commercial access-control layer exists.

NOTIFY pgrst, 'reload schema';

COMMIT;
