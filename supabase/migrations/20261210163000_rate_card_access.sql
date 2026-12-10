BEGIN;

-- =====================================================
-- ACCESS REQUESTS
-- =====================================================

CREATE TABLE public.rate_card_access_requests (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    rate_card_id uuid NOT NULL
        REFERENCES public.rate_cards(id)
        ON DELETE CASCADE,

    requester_user_id uuid NOT NULL
        REFERENCES public.users(id)
        ON DELETE CASCADE,

    requester_display_name text NOT NULL,

    target_handle text NOT NULL,

    message text,

    status text NOT NULL DEFAULT 'pending',

    version integer NOT NULL DEFAULT 1,

    requested_at timestamptz NOT NULL
        DEFAULT clock_timestamp(),

    responded_at timestamptz,

    responded_by uuid,

    CHECK (
        status IN (
            'pending',
            'approved',
            'declined',
            'cancelled'
        )
    ),

    CHECK (
        message IS NULL
        OR char_length(message) <= 1000
    ),

    CHECK (version >= 1),

    CHECK (
        (status = 'pending' AND responded_at IS NULL)
        OR
        (status <> 'pending' AND responded_at IS NOT NULL)
    )
);

CREATE UNIQUE INDEX rate_card_pending_request_idx
ON public.rate_card_access_requests (
    rate_card_id,
    requester_user_id
)
WHERE status = 'pending';

CREATE INDEX rate_card_requests_owner_idx
ON public.rate_card_access_requests (
    rate_card_id,
    requested_at DESC
);

CREATE INDEX rate_card_requests_requester_idx
ON public.rate_card_access_requests (
    requester_user_id,
    requested_at DESC
);

-- =====================================================
-- ACCESS GRANTS
-- =====================================================

CREATE TABLE public.rate_card_access_grants (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    request_id uuid NOT NULL UNIQUE
        REFERENCES public.rate_card_access_requests(id)
        ON DELETE CASCADE,

    granted_by uuid NOT NULL,

    granted_at timestamptz NOT NULL
        DEFAULT clock_timestamp(),

    expires_at timestamptz,

    revoked_at timestamptz,

    revoked_by uuid,

    revocation_reason text,

    CHECK (
        expires_at IS NULL
        OR expires_at > granted_at
    ),

    CHECK (
        revoked_at IS NULL
        OR revoked_at >= granted_at
    ),

    CHECK (
        revocation_reason IS NULL
        OR revocation_reason IN (
            'owner_revoked',
            'publication_changed'
        )
    )
);

ALTER TABLE public.rate_card_access_requests
ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.rate_card_access_grants
ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
    public.rate_card_access_requests,
    public.rate_card_access_grants
FROM PUBLIC, anon, authenticated, service_role;

-- =====================================================
-- INTERNAL ACCESS AUTHORIZATION
-- =====================================================

CREATE FUNCTION admin.has_rate_card_access(
    p_rate_card_id uuid,
    p_requester_user_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

    SELECT EXISTS (

        SELECT 1

        FROM public.rate_card_access_requests r

        JOIN public.rate_card_access_grants g
            ON g.request_id = r.id

        JOIN public.users u
            ON u.id = r.requester_user_id

        WHERE r.rate_card_id = p_rate_card_id

          AND r.requester_user_id =
              p_requester_user_id

          AND r.status = 'approved'

          AND u.status = 'active'

          AND g.revoked_at IS NULL

          AND (
              g.expires_at IS NULL
              OR g.expires_at > statement_timestamp()
          )

    );

$function$;

-- =====================================================
-- CREATE ACCESS REQUEST
-- =====================================================

CREATE FUNCTION public.request_rate_card_access(
    p_handle text,
    p_message text DEFAULT NULL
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
    v_card public.rate_cards%ROWTYPE;
    v_request public.rate_card_access_requests%ROWTYPE;
    v_name text;
    v_handle text;

BEGIN

    v_actor := public.current_application_user_id();

    IF v_actor IS NULL THEN
        RAISE EXCEPTION 'Active account required.'
            USING ERRCODE = '42501';
    END IF;

    IF char_length(coalesce(p_message, '')) > 1000 THEN
        RAISE EXCEPTION 'Request message is too long.'
            USING ERRCODE = '22023';
    END IF;

    SELECT i.id, i.handle::text
    INTO v_identity_id, v_handle
    FROM public.identities i
    WHERE i.handle::text = lower(btrim(p_handle))
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Rate card unavailable.'
            USING ERRCODE = 'P0002';
    END IF;

    -- Serialize requests by the requesting account.

    PERFORM u.id
    FROM public.users u
    WHERE u.id = v_actor
      AND u.status = 'active'
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Active account required.'
            USING ERRCODE = '42501';
    END IF;

    SELECT c.*
    INTO v_card
    FROM public.rate_cards c
    WHERE c.identity_id = v_identity_id
      AND c.status = 'published'
      AND c.visibility = 'on_request'
    FOR UPDATE;

    IF NOT FOUND

       OR public.is_identity_public(
           v_identity_id
       ) IS NOT TRUE THEN

        RAISE EXCEPTION 'Rate card unavailable.'
            USING ERRCODE = 'P0002';

    END IF;

    IF public.owns_individual_identity(
        v_identity_id
    ) THEN

        RAISE EXCEPTION
            'You cannot request access to your own rate card.'
            USING ERRCODE = '22023';

    END IF;

    -- Require a professional identity for accountability.

    SELECT i.display_name
    INTO v_name
    FROM public.individual_profiles p
    JOIN public.identities i
        ON i.id = p.identity_id
    WHERE p.user_id = v_actor
      AND i.status <> 'archived';

    IF NOT FOUND THEN

        RAISE EXCEPTION
            'Create a professional profile before requesting access.'
            USING ERRCODE = '22023';

    END IF;

    IF admin.has_rate_card_access(
        v_card.id,
        v_actor
    ) THEN

        RAISE EXCEPTION
            'You already have access to this rate card.'
            USING ERRCODE = '22023';

    END IF;

    IF EXISTS (

        SELECT 1
        FROM public.rate_card_access_requests r
        WHERE r.rate_card_id = v_card.id
          AND r.requester_user_id = v_actor
          AND r.status = 'pending'

    ) THEN

        RAISE EXCEPTION
            'An access request is already pending.'
            USING ERRCODE = '23505';

    END IF;

    -- Initial anti-spam limits.

    IF (

        SELECT count(*)
        FROM public.rate_card_access_requests r
        WHERE r.requester_user_id = v_actor
          AND r.requested_at >
              clock_timestamp() - interval '24 hours'

    ) >= 30 THEN

        RAISE EXCEPTION
            'Daily access request limit reached.'
            USING ERRCODE = '22023';

    END IF;

    IF (

        SELECT count(*)
        FROM public.rate_card_access_requests r
        WHERE r.requester_user_id = v_actor
          AND r.rate_card_id = v_card.id
          AND r.requested_at >
              clock_timestamp() - interval '24 hours'

    ) >= 3 THEN

        RAISE EXCEPTION
            'Too many recent requests for this rate card.'
            USING ERRCODE = '22023';

    END IF;

    INSERT INTO public.rate_card_access_requests (
        rate_card_id,
        requester_user_id,
        requester_display_name,
        target_handle,
        message
    )
    VALUES (
        v_card.id,
        v_actor,
        v_name,
        v_handle,
        nullif(btrim(p_message), '')
    )
    RETURNING * INTO v_request;

    RETURN jsonb_build_object(
        'request_id', v_request.id,
        'status', v_request.status,
        'version', v_request.version,
        'requested_at', v_request.requested_at
    );

END;

$function$;

-- =====================================================
-- APPROVE OR DECLINE REQUEST
-- =====================================================

CREATE FUNCTION public.respond_rate_card_access(
    p_request_id uuid,
    p_expected_version integer,
    p_approve boolean,
    p_duration_days integer DEFAULT NULL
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
    v_card_id uuid;
    v_card public.rate_cards%ROWTYPE;
    v_request public.rate_card_access_requests%ROWTYPE;
    v_grant public.rate_card_access_grants%ROWTYPE;
    v_now timestamptz;

BEGIN

    SELECT c.identity_id, c.id
    INTO v_identity_id, v_card_id

    FROM public.rate_card_access_requests r

    JOIN public.rate_cards c
        ON c.id = r.rate_card_id

    WHERE r.id = p_request_id;

    IF NOT FOUND THEN

        RAISE EXCEPTION 'Request access denied.'
            USING ERRCODE = '42501';

    END IF;

    v_actor := admin.require_rate_card_owner(
        v_identity_id
    );

    SELECT c.*
    INTO v_card
    FROM public.rate_cards c
    WHERE c.id = v_card_id
    FOR UPDATE;

    SELECT r.*
    INTO v_request
    FROM public.rate_card_access_requests r
    WHERE r.id = p_request_id
      AND r.rate_card_id = v_card_id
    FOR UPDATE;

    IF NOT FOUND THEN

        RAISE EXCEPTION 'Access request unavailable.'
            USING ERRCODE = 'P0002';

    END IF;

    IF p_expected_version IS NULL
       OR v_request.version <> p_expected_version THEN

        RAISE EXCEPTION 'Access request has changed.'
            USING ERRCODE = '40001';

    END IF;

    IF v_request.status <> 'pending' THEN

        RAISE EXCEPTION 'Request is no longer pending.'
            USING ERRCODE = '22023';

    END IF;

    IF v_actor = v_request.requester_user_id THEN

        RAISE EXCEPTION
            'Self-approval is not permitted.'
            USING ERRCODE = '42501';

    END IF;

    IF p_approve IS NULL

       OR (
           p_duration_days IS NOT NULL
           AND p_duration_days NOT IN (7, 30, 90)
       )

       OR (
           NOT p_approve
           AND p_duration_days IS NOT NULL
       ) THEN

        RAISE EXCEPTION 'Invalid access decision.'
            USING ERRCODE = '22023';

    END IF;

    v_now := clock_timestamp();

    IF p_approve THEN

        IF v_card.status <> 'published'

           OR v_card.visibility <> 'on_request'

           OR public.is_identity_public(
               v_identity_id
           ) IS NOT TRUE THEN

            RAISE EXCEPTION
                'Rate card is not available for access approval.'
                USING ERRCODE = '22023';

        END IF;

        IF NOT EXISTS (

            SELECT 1
            FROM public.users u
            WHERE u.id = v_request.requester_user_id
              AND u.status = 'active'

        ) THEN

            RAISE EXCEPTION
                'Requesting account is no longer active.'
                USING ERRCODE = '22023';

        END IF;

        IF admin.has_rate_card_access(
            v_card.id,
            v_request.requester_user_id
        ) THEN

            RAISE EXCEPTION 'Active access already exists.'
                USING ERRCODE = '22023';

        END IF;

        INSERT INTO public.rate_card_access_grants (
            request_id,
            granted_by,
            granted_at,
            expires_at
        )
        VALUES (
            v_request.id,
            v_actor,
            v_now,
            CASE
                WHEN p_duration_days IS NULL
                THEN NULL
                ELSE v_now + make_interval(
                    days => p_duration_days
                )
            END
        )
        RETURNING * INTO v_grant;

    END IF;

    UPDATE public.rate_card_access_requests r
    SET
        status = CASE
            WHEN p_approve THEN 'approved'
            ELSE 'declined'
        END,
        responded_at = v_now,
        responded_by = v_actor,
        version = r.version + 1
    WHERE r.id = v_request.id
    RETURNING * INTO v_request;

    RETURN jsonb_build_object(
        'request_id', v_request.id,
        'status', v_request.status,
        'version', v_request.version,
        'grant_id', v_grant.id,
        'expires_at', v_grant.expires_at
    );

END;

$function$;

-- =====================================================
-- CANCEL OWN PENDING REQUEST
-- =====================================================

CREATE FUNCTION public.cancel_rate_card_access_request(
    p_request_id uuid,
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
    v_request public.rate_card_access_requests%ROWTYPE;

BEGIN

    v_actor := public.current_application_user_id();

    IF v_actor IS NULL THEN

        RAISE EXCEPTION 'Active account required.'
            USING ERRCODE = '42501';

    END IF;

    SELECT r.*
    INTO v_request
    FROM public.rate_card_access_requests r
    WHERE r.id = p_request_id
      AND r.requester_user_id = v_actor
    FOR UPDATE;

    IF NOT FOUND THEN

        RAISE EXCEPTION 'Request access denied.'
            USING ERRCODE = '42501';

    END IF;

    IF p_expected_version IS NULL
       OR v_request.version <> p_expected_version THEN

        RAISE EXCEPTION 'Request has changed.'
            USING ERRCODE = '40001';

    END IF;

    IF v_request.status <> 'pending' THEN

        RAISE EXCEPTION 'Request is no longer pending.'
            USING ERRCODE = '22023';

    END IF;

    UPDATE public.rate_card_access_requests r
    SET
        status = 'cancelled',
        responded_at = clock_timestamp(),
        responded_by = v_actor,
        version = r.version + 1
    WHERE r.id = p_request_id
    RETURNING * INTO v_request;

    RETURN jsonb_build_object(
        'request_id', v_request.id,
        'status', v_request.status,
        'version', v_request.version
    );

END;

$function$;

-- =====================================================
-- REVOKE PREVIOUSLY APPROVED ACCESS
-- =====================================================

CREATE FUNCTION public.revoke_rate_card_access(
    p_grant_id uuid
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
    v_card_id uuid;
    v_grant public.rate_card_access_grants%ROWTYPE;

BEGIN

    SELECT c.identity_id, c.id

    INTO v_identity_id, v_card_id

    FROM public.rate_card_access_grants g

    JOIN public.rate_card_access_requests r
        ON r.id = g.request_id

    JOIN public.rate_cards c
        ON c.id = r.rate_card_id

    WHERE g.id = p_grant_id;

    IF NOT FOUND THEN

        RAISE EXCEPTION 'Grant access denied.'
            USING ERRCODE = '42501';

    END IF;

    v_actor := admin.require_rate_card_owner(
        v_identity_id
    );

    PERFORM c.id
    FROM public.rate_cards c
    WHERE c.id = v_card_id
    FOR UPDATE;

    SELECT g.*
    INTO v_grant
    FROM public.rate_card_access_grants g
    WHERE g.id = p_grant_id
    FOR UPDATE;

    IF NOT FOUND THEN

        RAISE EXCEPTION 'Access grant unavailable.'
            USING ERRCODE = 'P0002';

    END IF;

    IF v_grant.revoked_at IS NOT NULL THEN

        RAISE EXCEPTION 'Access has already been revoked.'
            USING ERRCODE = '22023';

    END IF;

    UPDATE public.rate_card_access_grants g
    SET
        revoked_at = clock_timestamp(),
        revoked_by = v_actor,
        revocation_reason = 'owner_revoked'
    WHERE g.id = p_grant_id
    RETURNING * INTO v_grant;

    RETURN jsonb_build_object(
        'grant_id', v_grant.id,
        'status', 'revoked',
        'revoked_at', v_grant.revoked_at
    );

END;

$function$;

-- =====================================================
-- AUTOMATIC ACCESS INVALIDATION
-- =====================================================

CREATE FUNCTION admin.invalidate_rate_card_access()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$

BEGIN

    IF OLD.status = 'published'

       AND OLD.visibility = 'on_request'

       AND (
           NEW.status <> 'published'
           OR NEW.visibility <> 'on_request'
       ) THEN

        UPDATE public.rate_card_access_grants g

        SET

            revoked_at = clock_timestamp(),

            revoked_by =
                public.current_application_user_id(),

            revocation_reason =
                'publication_changed'

        FROM public.rate_card_access_requests r

        WHERE r.id = g.request_id

          AND r.rate_card_id = NEW.id

          AND g.revoked_at IS NULL;

        UPDATE public.rate_card_access_requests r

        SET

            status = 'cancelled',

            responded_at = clock_timestamp(),

            responded_by =
                public.current_application_user_id(),

            version = r.version + 1

        WHERE r.rate_card_id = NEW.id

          AND r.status = 'pending';

    END IF;

    RETURN NEW;

END;

$function$;

CREATE TRIGGER invalidate_rate_card_access_on_change

AFTER UPDATE OF status, visibility

ON public.rate_cards

FOR EACH ROW

EXECUTE FUNCTION admin.invalidate_rate_card_access();

-- =====================================================
-- INTERNAL REQUEST STATUS PRESENTATION
-- =====================================================

CREATE FUNCTION admin.rate_card_request_state(
    p_request_status text,
    p_revoked_at timestamptz,
    p_expires_at timestamptz
)
RETURNS text
LANGUAGE sql
STABLE
SET search_path = ''
AS $function$

    SELECT CASE

        WHEN p_request_status <> 'approved'
        THEN p_request_status

        WHEN p_revoked_at IS NOT NULL
        THEN 'revoked'

        WHEN p_expires_at IS NOT NULL
             AND p_expires_at <= statement_timestamp()
        THEN 'expired'

        ELSE 'approved'

    END;

$function$;

-- =====================================================
-- CREATOR'S INCOMING ACCESS REQUESTS
-- =====================================================

CREATE FUNCTION public.get_my_rate_card_requests(
    p_identity_id uuid,
    p_limit integer DEFAULT 50,
    p_offset integer DEFAULT 0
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

        RAISE EXCEPTION 'Access denied.'
            USING ERRCODE = '42501';

    END IF;

    IF p_limit IS NULL
       OR p_limit NOT BETWEEN 1 AND 100
       OR p_offset IS NULL
       OR p_offset NOT BETWEEN 0 AND 100000 THEN

        RAISE EXCEPTION 'Invalid pagination.'
            USING ERRCODE = '22023';

    END IF;

    RETURN (

        SELECT coalesce(
            jsonb_agg(
                q.record
                ORDER BY q.requested_at DESC, q.id
            ),
            '[]'::jsonb
        )

        FROM (

            SELECT

                r.id,

                r.requested_at,

                jsonb_build_object(

                    'request_id', r.id,

                    'requester_display_name',
                        r.requester_display_name,

                    'message', r.message,

                    'status',
                        admin.rate_card_request_state(
                            r.status,
                            g.revoked_at,
                            g.expires_at
                        ),

                    'version', r.version,

                    'requested_at', r.requested_at,

                    'responded_at', r.responded_at,

                    'grant_id', g.id,

                    'granted_at', g.granted_at,

                    'expires_at', g.expires_at,

                    'revoked_at', g.revoked_at

                ) AS record

            FROM public.rate_card_access_requests r

            JOIN public.rate_cards c
                ON c.id = r.rate_card_id

            LEFT JOIN public.rate_card_access_grants g
                ON g.request_id = r.id

            WHERE c.identity_id = p_identity_id

            ORDER BY r.requested_at DESC, r.id

            LIMIT p_limit OFFSET p_offset

        ) q

    );

END;

$function$;

-- =====================================================
-- REQUESTER'S OUTGOING ACCESS REQUESTS
-- =====================================================

CREATE FUNCTION public.get_my_requested_rate_cards(
    p_limit integer DEFAULT 50,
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

    v_actor := public.current_application_user_id();

    IF v_actor IS NULL THEN

        RAISE EXCEPTION 'Active account required.'
            USING ERRCODE = '42501';

    END IF;

    IF p_limit IS NULL
       OR p_limit NOT BETWEEN 1 AND 100
       OR p_offset IS NULL
       OR p_offset NOT BETWEEN 0 AND 100000 THEN

        RAISE EXCEPTION 'Invalid pagination.'
            USING ERRCODE = '22023';

    END IF;

    RETURN (

        SELECT coalesce(
            jsonb_agg(
                q.record
                ORDER BY q.requested_at DESC, q.id
            ),
            '[]'::jsonb
        )

        FROM (

            SELECT

                r.id,

                r.requested_at,

                jsonb_build_object(

                    'request_id', r.id,

                    'target_handle', r.target_handle,

                    'message', r.message,

                    'status',
                        admin.rate_card_request_state(
                            r.status,
                            g.revoked_at,
                            g.expires_at
                        ),

                    'version', r.version,

                    'requested_at', r.requested_at,

                    'responded_at', r.responded_at,

                    'expires_at', g.expires_at,

                    'revoked_at', g.revoked_at

                ) AS record

            FROM public.rate_card_access_requests r

            LEFT JOIN public.rate_card_access_grants g
                ON g.request_id = r.id

            WHERE r.requester_user_id = v_actor

            ORDER BY r.requested_at DESC, r.id

            LIMIT p_limit OFFSET p_offset

        ) q

    );

END;

$function$;

-- =====================================================
-- PUBLIC COMMERCIAL OFFERING ELIGIBILITY
-- =====================================================

CREATE FUNCTION admin.is_rate_card_service_available(
    p_service_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

    SELECT EXISTS (

        SELECT 1

        FROM public.rate_card_services s

        JOIN public.rate_cards c
            ON c.id = s.rate_card_id

        WHERE s.id = p_service_id

          AND s.status = 'active'

          AND (

              s.external_account_id IS NULL

              OR EXISTS (

                  SELECT 1

                  FROM public.external_platform_accounts a

                  WHERE a.id = s.external_account_id

                    AND a.identity_id = c.identity_id

                    AND a.status = 'active'

              )

          )

    );

$function$;

-- =====================================================
-- PUBLIC RATE CARD RETRIEVAL
-- =====================================================

CREATE FUNCTION public.get_public_rate_card(
    p_handle text
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE

    v_card public.rate_cards%ROWTYPE;

    v_actor uuid;

    v_can_view_prices boolean := false;

    v_services jsonb;

    v_packages jsonb;

BEGIN

    v_actor := public.current_application_user_id();

    SELECT c.*

    INTO v_card

    FROM public.rate_cards c

    JOIN public.identities i
        ON i.id = c.identity_id

    WHERE i.handle::text = lower(btrim(p_handle))

      AND c.status = 'published'

      AND c.visibility <> 'private'

      AND public.is_identity_public(i.id);

    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    v_can_view_prices := (

        v_card.visibility = 'public'

        OR (

            v_actor IS NOT NULL

            AND (

                public.owns_individual_identity(
                    v_card.identity_id
                ) IS TRUE

                OR admin.has_rate_card_access(
                    v_card.id,
                    v_actor
                )

            )

        )

    );

    -- Explicit allowlist of public service fields.
    -- Never serialize the complete service record.

    SELECT coalesce(

        jsonb_agg(

            jsonb_build_object(

                'service_id', s.id,

                'name', s.name,

                'description', s.description,

                'billing_unit', s.billing_unit,

                'estimated_delivery_days',
                    s.estimated_delivery_days,

                'external_account',

                    CASE

                        WHEN a.id IS NULL
                        THEN NULL

                        ELSE jsonb_build_object(

                            'platform_name',

                                coalesce(
                                    platform.name,
                                    a.custom_platform_name
                                ),

                            'account_name',
                                a.account_name,

                            'handle', a.handle,

                            'profile_url',
                                a.profile_url

                        )

                    END

            )

            ||

            CASE

                WHEN v_can_view_prices THEN

                    jsonb_build_object(

                        'pricing_model',
                            s.pricing_model,

                        'amount',
                            s.amount::text,

                        'commercial_terms',
                            s.commercial_terms

                    )

                ELSE '{}'::jsonb

            END

            ORDER BY s.sort_order, s.created_at, s.id

        ),

        '[]'::jsonb

    )

    INTO v_services

    FROM public.rate_card_services s

    LEFT JOIN public.external_platform_accounts a

        ON a.id = s.external_account_id

        AND a.identity_id = v_card.identity_id

        AND a.status = 'active'

        AND a.visibility = 'public'

    LEFT JOIN public.external_platforms platform

        ON platform.code = a.platform_code

    WHERE s.rate_card_id = v_card.id

      AND admin.is_rate_card_service_available(s.id);

    -- Do not advertise an empty commercial offering.

    IF jsonb_array_length(v_services) = 0 THEN

        RETURN NULL;

    END IF;

    -- Packages with unavailable services are excluded.
    -- Pricing is not inferred or calculated for visitors.

    SELECT coalesce(

        jsonb_agg(

            jsonb_build_object(

                'package_id', p.id,

                'name', p.name,

                'description', p.description,

                'items',

                    (

                        SELECT coalesce(

                            jsonb_agg(

                                jsonb_build_object(

                                    'service_id',
                                        s.id,

                                    'service_name',
                                        s.name,

                                    'quantity',
                                        i.quantity

                                )

                                ||

                                CASE

                                    WHEN v_can_view_prices

                                    THEN jsonb_build_object(
                                        'notes', i.notes
                                    )

                                    ELSE '{}'::jsonb

                                END

                                ORDER BY i.sort_order

                            ),

                            '[]'::jsonb

                        )

                        FROM public.rate_card_package_items i

                        JOIN public.rate_card_services s

                            ON s.id = i.service_id

                            AND s.rate_card_id = v_card.id

                        WHERE i.package_id = p.id

                    )

            )

            ||

            CASE

                WHEN v_can_view_prices THEN

                    jsonb_build_object(

                        'pricing_model',
                            p.pricing_model,

                        'amount',
                            p.amount::text,

                        'commercial_terms',
                            p.commercial_terms

                    )

                ELSE '{}'::jsonb

            END

            ORDER BY p.sort_order, p.created_at, p.id

        ),

        '[]'::jsonb

    )

    INTO v_packages

    FROM public.rate_card_packages p

    WHERE p.rate_card_id = v_card.id

      AND p.status = 'active'

      AND EXISTS (

          SELECT 1

          FROM public.rate_card_package_items i

          WHERE i.package_id = p.id

      )

      AND NOT EXISTS (

          SELECT 1

          FROM public.rate_card_package_items i

          WHERE i.package_id = p.id

            AND NOT admin.is_rate_card_service_available(
                i.service_id
            )

      );

    RETURN jsonb_build_object(

        'title', v_card.title,

        'introduction', v_card.introduction,

        'visibility', v_card.visibility,

        'pricing_access', v_can_view_prices,

        'can_request_access',

            (
                v_card.visibility = 'on_request'

                AND NOT v_can_view_prices

                AND v_actor IS NOT NULL

                AND NOT EXISTS (

                    SELECT 1

                    FROM public.rate_card_access_requests r

                    WHERE r.rate_card_id = v_card.id

                      AND r.requester_user_id = v_actor

                      AND r.status = 'pending'

                )
            ),

        'request_pending',

            (

                v_actor IS NOT NULL

                AND NOT v_can_view_prices

                AND EXISTS (

                    SELECT 1

                    FROM public.rate_card_access_requests r

                    WHERE r.rate_card_id = v_card.id

                      AND r.requester_user_id = v_actor

                      AND r.status = 'pending'

                )

            ),

        'services', v_services,

        'packages', v_packages

    )

    ||

    CASE

        WHEN v_can_view_prices THEN

            jsonb_build_object(

                'currency_code',
                    v_card.currency_code,

                'commercial_terms',
                    v_card.commercial_terms

            )

        ELSE '{}'::jsonb

    END;

END;

$function$;

-- =====================================================
-- INTERNAL FUNCTION PROTECTION
-- =====================================================

REVOKE ALL ON FUNCTION

    admin.has_rate_card_access(uuid, uuid),

    admin.invalidate_rate_card_access(),

    admin.rate_card_request_state(
        text,
        timestamptz,
        timestamptz
    ),

    admin.is_rate_card_service_available(uuid)

FROM PUBLIC, anon, authenticated, service_role;

-- =====================================================
-- PUBLIC RPC PERMISSIONS
-- =====================================================

REVOKE ALL ON FUNCTION

    public.request_rate_card_access(text, text),

    public.respond_rate_card_access(
        uuid,
        integer,
        boolean,
        integer
    ),

    public.cancel_rate_card_access_request(
        uuid,
        integer
    ),

    public.revoke_rate_card_access(uuid),

    public.get_my_rate_card_requests(
        uuid,
        integer,
        integer
    ),

    public.get_my_requested_rate_cards(
        integer,
        integer
    ),

    public.get_public_rate_card(text)

FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION

    public.request_rate_card_access(text, text),

    public.respond_rate_card_access(
        uuid,
        integer,
        boolean,
        integer
    ),

    public.cancel_rate_card_access_request(
        uuid,
        integer
    ),

    public.revoke_rate_card_access(uuid),

    public.get_my_rate_card_requests(
        uuid,
        integer,
        integer
    ),

    public.get_my_requested_rate_cards(
        integer,
        integer
    )

TO authenticated;

GRANT EXECUTE ON FUNCTION

    public.get_public_rate_card(text)

TO anon, authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
