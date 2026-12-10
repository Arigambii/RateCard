\set ON_ERROR_STOP on

BEGIN;

CREATE TEMP TABLE rc_results (
    name text PRIMARY KEY,
    passed boolean NOT NULL
);

CREATE TEMP TABLE rc_actors (
    actor text PRIMARY KEY,
    auth_id uuid DEFAULT gen_random_uuid(),
    user_id uuid,
    identity_id uuid,
    handle text DEFAULT (
        'rc_' || left(
            replace(gen_random_uuid()::text, '-', ''),
            24
        )
    )
);

CREATE TEMP TABLE rc_state (
    key text PRIMARY KEY,
    value text NOT NULL
);

GRANT SELECT ON rc_actors TO authenticated, anon;

GRANT SELECT, INSERT, UPDATE
ON rc_state TO authenticated;

GRANT SELECT ON rc_state TO anon;

GRANT SELECT, INSERT
ON rc_results TO authenticated, anon;

CREATE FUNCTION pg_temp.ok(
    p_name text,
    p_condition boolean
)
RETURNS void
LANGUAGE plpgsql
AS $test$
BEGIN

    IF p_condition IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'FAIL: %', p_name;
    END IF;

    INSERT INTO rc_results VALUES (p_name, true);

    RAISE NOTICE 'PASS: %', p_name;

END;
$test$;

CREATE FUNCTION pg_temp.expect_error(
    p_name text,
    p_sql text,
    p_expected text
)
RETURNS void
LANGUAGE plpgsql
AS $test$

DECLARE
    v_state text;

BEGIN

    BEGIN
        EXECUTE p_sql;

    EXCEPTION WHEN OTHERS THEN

        GET STACKED DIAGNOSTICS
            v_state = RETURNED_SQLSTATE;

    END;

    IF v_state IS DISTINCT FROM p_expected THEN

        RAISE EXCEPTION
            'FAIL: %. Expected %, received %',
            p_name,
            p_expected,
            coalesce(v_state, 'NO ERROR');

    END IF;

    PERFORM pg_temp.ok(p_name, true);

END;

$test$;

CREATE FUNCTION pg_temp.use_actor(p_actor text)
RETURNS void
LANGUAGE plpgsql
AS $test$

DECLARE
    v_auth uuid;

BEGIN

    SELECT auth_id INTO v_auth
    FROM rc_actors
    WHERE actor = p_actor;

    PERFORM set_config(
        'request.jwt.claim.sub',
        coalesce(v_auth::text, ''),
        true
    );

    PERFORM set_config(
        'request.jwt.claims',
        CASE

            WHEN v_auth IS NULL
            THEN '{"role":"anon"}'

            ELSE jsonb_build_object(
                'sub', v_auth,
                'role', 'authenticated',
                'aal', 'aal1'
            )::text

        END,
        true
    );

END;

$test$;

-- =====================================================
-- CREATE TEMPORARY TEST IDENTITIES
-- =====================================================

INSERT INTO rc_actors (actor)
VALUES ('owner'), ('requester'), ('outsider');

INSERT INTO auth.users (
    id,
    instance_id,
    aud,
    role,
    email,
    email_confirmed_at,
    raw_app_meta_data,
    raw_user_meta_data,
    created_at,
    updated_at
)
SELECT
    auth_id,
    '00000000-0000-0000-0000-000000000000',
    'authenticated',
    'authenticated',
    handle || '@example.invalid',
    now(),
    '{"provider":"email","providers":["email"]}',
    '{}',
    now(),
    now()
FROM rc_actors;

INSERT INTO public.users (auth_subject, status)
SELECT auth_id, 'active'
FROM rc_actors
ON CONFLICT (auth_subject) DO NOTHING;

UPDATE rc_actors a
SET user_id = u.id
FROM public.users u
WHERE u.auth_subject = a.auth_id;

INSERT INTO public.identities (
    kind,
    handle,
    display_name,
    status,
    audience
)
SELECT
    'individual',
    handle,
    'Rate Card Access Test ' || actor,
    'published',
    'public'
FROM rc_actors;

UPDATE rc_actors a
SET identity_id = i.id
FROM public.identities i
WHERE i.handle::text = a.handle;

INSERT INTO public.individual_profiles (
    identity_id,
    user_id
)
SELECT identity_id, user_id
FROM rc_actors;

SELECT pg_temp.ok(
    'Test identities created',
    (SELECT count(*) FROM rc_actors
     WHERE identity_id IS NOT NULL) = 3
);

-- =====================================================
-- OWNER COMMERCIAL WORKFLOW
-- =====================================================

\echo
\echo === OWNER RATE CARD CREATION ===

SELECT pg_temp.use_actor('owner');

SET LOCAL ROLE authenticated;

DO $test$

DECLARE

    v_identity uuid;
    v_card uuid;
    v_service uuid;
    v_version integer;
    v_result jsonb;

BEGIN

    SELECT identity_id INTO v_identity
    FROM rc_actors
    WHERE actor = 'owner';

    v_result := public.save_rate_card(
        p_identity_id => v_identity,
        p_title => 'Integration rate card',
        p_currency_code => 'ZAR',
        p_commercial_terms => 'Confidential terms',
        p_visibility => 'on_request'
    );

    v_card := (v_result->>'id')::uuid;
    v_version := (v_result->>'version')::integer;

    PERFORM pg_temp.ok(
        'Owner creates draft rate card',
        v_result->>'status' = 'draft'
    );

    PERFORM pg_temp.expect_error(
        'Empty card cannot be published',
        format(
            'SELECT public.set_rate_card_status(%L::uuid,%s,%L)',
            v_card, v_version, 'published'
        ),
        '22023'
    );

    v_result := public.save_rate_card_service(
        p_rate_card_id => v_card,
        p_expected_card_version => v_version,
        p_name => 'Creative consultation',
        p_pricing_model => 'fixed',
        p_amount => 500.25,
        p_billing_unit => 'Per hour',
        p_commercial_terms => 'Private service terms'
    );

    v_service := (v_result->'service'->>'id')::uuid;
    v_version := (v_result->>'rate_card_version')::integer;

    PERFORM pg_temp.ok(
        'Owner creates exact-price service',
        (v_result->'service'->>'amount')::numeric = 500.25
    );

    v_result := public.save_rate_card_package(
        p_rate_card_id => v_card,
        p_expected_card_version => v_version,
        p_name => 'Consultation package',
        p_pricing_model => 'fixed',
        p_amount => 900,
        p_items => jsonb_build_array(
            jsonb_build_object(
                'service_id', v_service,
                'quantity', 2,
                'notes', 'Private package notes'
            )
        )
    );

    v_version := (v_result->>'rate_card_version')::integer;

    PERFORM pg_temp.ok(
        'Owner creates package',
        (v_result->'package'->>'amount')::numeric = 900
    );

    PERFORM pg_temp.expect_error(
        'Cannot archive service in active package',
        format(
            'SELECT public.archive_rate_card_item(%L::uuid,%s,%L,%L::uuid,1)',
            v_card, v_version, 'service', v_service
        ),
        '22023'
    );

    v_result := public.set_rate_card_status(
        v_card,
        v_version,
        'published'
    );

    PERFORM pg_temp.ok(
        'Owner publishes rate card',
        v_result->>'status' = 'published'
    );

    INSERT INTO rc_state VALUES
        ('card_id', v_card::text),
        ('card_version', v_result->>'version'),
        ('service_id', v_service::text);

    PERFORM pg_temp.ok(
        'Owner retrieves commercial workspace',
        jsonb_array_length(
            public.get_my_rate_card(v_identity)->'services'
        ) = 1
    );

END;
$test$;

RESET ROLE;

-- =====================================================
-- ANONYMOUS PRICING PRIVACY
-- =====================================================

\echo
\echo === ANONYMOUS PRICING PRIVACY ===

SELECT pg_temp.use_actor('anon');

SET LOCAL ROLE anon;

DO $test$

DECLARE

    v_handle text;
    v_result jsonb;

BEGIN

    SELECT handle INTO v_handle
    FROM rc_actors
    WHERE actor = 'owner';

    v_result := public.get_public_rate_card(v_handle);

    PERFORM pg_temp.ok(
        'Restricted card remains discoverable',
        v_result IS NOT NULL
    );

    PERFORM pg_temp.ok(
        'Anonymous pricing access denied',
        v_result->>'pricing_access' = 'false'
    );

    PERFORM pg_temp.ok(
        'Restricted service price omitted',
        NOT ((v_result->'services'->0) ? 'amount')
    );

    PERFORM pg_temp.ok(
        'Restricted package price omitted',
        NOT ((v_result->'packages'->0) ? 'amount')
    );

    PERFORM pg_temp.ok(
        'Restricted commercial terms omitted',
        NOT (v_result ? 'commercial_terms')
        AND NOT (
            (v_result->'services'->0)
            ? 'commercial_terms'
        )
    );

    PERFORM pg_temp.ok(
        'Restricted package notes omitted',
        NOT (
            (v_result->'packages'->0->'items'->0)
            ? 'notes'
        )
    );

    PERFORM pg_temp.expect_error(
        'Anonymous access request denied',
        format(
            'SELECT public.request_rate_card_access(%L)',
            v_handle
        ),
        '42501'
    );

END;
$test$;

RESET ROLE;

-- =====================================================
-- REQUESTER WORKFLOW
-- =====================================================

\echo
\echo === REQUESTER AUTHORIZATION ===

SELECT pg_temp.use_actor('requester');

SET LOCAL ROLE authenticated;

DO $test$

DECLARE

    v_handle text;
    v_result jsonb;
    v_request uuid;
    v_identity uuid;

BEGIN

    SELECT handle, identity_id
    INTO v_handle, v_identity
    FROM rc_actors
    WHERE actor = 'owner';

    v_result := public.request_rate_card_access(
        v_handle,
        'We would like to discuss a campaign.'
    );

    v_request := (v_result->>'request_id')::uuid;

    INSERT INTO rc_state VALUES
        ('request_id', v_request::text);

    PERFORM pg_temp.ok(
        'Authenticated requester creates request',
        v_result->>'status' = 'pending'
    );

    PERFORM pg_temp.ok(
        'Pending request does not unlock pricing',
        public.get_public_rate_card(
            v_handle
        )->>'pricing_access' = 'false'
    );

    PERFORM pg_temp.ok(
        'Pending request state displayed',
        public.get_public_rate_card(
            v_handle
        )->>'request_pending' = 'true'
    );

    PERFORM pg_temp.expect_error(
        'Duplicate pending request rejected',
        format(
            'SELECT public.request_rate_card_access(%L)',
            v_handle
        ),
        '23505'
    );

    PERFORM pg_temp.expect_error(
        'Requester cannot approve own request',
        format(
            'SELECT public.respond_rate_card_access(%L::uuid,1,true,30)',
            v_request
        ),
        '42501'
    );

    PERFORM pg_temp.expect_error(
        'Requester cannot read owner workspace',
        format(
            'SELECT public.get_my_rate_card(%L::uuid)',
            v_identity
        ),
        '42501'
    );

    PERFORM pg_temp.ok(
        'Requester can view outgoing requests',
        jsonb_array_length(
            public.get_my_requested_rate_cards()
        ) = 1
    );

END;
$test$;

RESET ROLE;

-- =====================================================
-- OWNER APPROVAL
-- =====================================================

\echo
\echo === OWNER ACCESS APPROVAL ===

SELECT pg_temp.use_actor('owner');

SET LOCAL ROLE authenticated;

DO $test$

DECLARE

    v_identity uuid;
    v_request uuid;
    v_result jsonb;

BEGIN

    SELECT identity_id INTO v_identity
    FROM rc_actors
    WHERE actor = 'owner';

    SELECT value::uuid INTO v_request
    FROM rc_state WHERE key = 'request_id';

    PERFORM pg_temp.ok(
        'Owner can view incoming requests',
        jsonb_array_length(
            public.get_my_rate_card_requests(v_identity)
        ) = 1
    );

    PERFORM pg_temp.expect_error(
        'Stale request version rejected',
        format(
            'SELECT public.respond_rate_card_access(%L::uuid,99,true,30)',
            v_request
        ),
        '40001'
    );

    v_result := public.respond_rate_card_access(
        v_request,
        1,
        true,
        30
    );

    INSERT INTO rc_state VALUES
        ('grant_id', v_result->>'grant_id');

    PERFORM pg_temp.ok(
        'Owner approves 30-day access',
        v_result->>'status' = 'approved'
        AND v_result->>'expires_at' IS NOT NULL
    );

END;
$test$;

RESET ROLE;

-- =====================================================
-- APPROVED PRICING RETRIEVAL
-- =====================================================

\echo
\echo === APPROVED PRICING RETRIEVAL ===

SELECT pg_temp.use_actor('requester');

SET LOCAL ROLE authenticated;

DO $test$

DECLARE

    v_handle text;
    v_result jsonb;

BEGIN

    SELECT handle INTO v_handle
    FROM rc_actors
    WHERE actor = 'owner';

    v_result := public.get_public_rate_card(v_handle);

    PERFORM pg_temp.ok(
        'Approved account can retrieve full pricing',
        v_result->>'pricing_access' = 'true'
    );

    PERFORM pg_temp.ok(
        'Approved service price is exact',
        (v_result->'services'->0->>'amount')::numeric
        = 500.25
    );

    PERFORM pg_temp.ok(
        'Approved package price available',
        (v_result->'packages'->0->>'amount')::numeric
        = 900
    );

    PERFORM pg_temp.ok(
        'Approved commercial terms available',
        v_result->>'commercial_terms' = 'Confidential terms'
    );

END;
$test$;

RESET ROLE;

-- =====================================================
-- GRANT ISOLATION
-- =====================================================

SELECT pg_temp.use_actor('outsider');

SET LOCAL ROLE authenticated;

SELECT pg_temp.ok(
    'Approval does not unlock pricing for another account',
    public.get_public_rate_card(
        (SELECT handle FROM rc_actors
         WHERE actor = 'owner')
    )->>'pricing_access' = 'false'
);

SELECT pg_temp.expect_error(
    'Unauthorized grant revocation denied',
    format(
        'SELECT public.revoke_rate_card_access(%L::uuid)',
        (SELECT value FROM rc_state WHERE key = 'grant_id')
    ),
    '42501'
);

SELECT pg_temp.ok(
    'Other requester cannot see access request history',
    public.get_my_requested_rate_cards() = '[]'::jsonb
);

RESET ROLE;

-- =====================================================
-- EXPIRATION
-- =====================================================

UPDATE public.rate_card_access_grants
SET
    granted_at = clock_timestamp() - interval '31 days',
    expires_at = clock_timestamp() - interval '1 day'
WHERE id = (
    SELECT value::uuid
    FROM rc_state
    WHERE key = 'grant_id'
);

SELECT pg_temp.use_actor('requester');

SET LOCAL ROLE authenticated;

SELECT pg_temp.ok(
    'Expired grant denies pricing access',
    public.get_public_rate_card(
        (SELECT handle FROM rc_actors
         WHERE actor = 'owner')
    )->>'pricing_access' = 'false'
);

RESET ROLE;

-- Restore active test grant.

UPDATE public.rate_card_access_grants
SET
    granted_at = clock_timestamp(),
    expires_at = clock_timestamp() + interval '30 days'
WHERE id = (
    SELECT value::uuid
    FROM rc_state
    WHERE key = 'grant_id'
);

-- =====================================================
-- SUSPENDED REQUESTER
-- =====================================================

UPDATE public.users
SET status = 'suspended'
WHERE id = (
    SELECT user_id FROM rc_actors
    WHERE actor = 'requester'
);

SELECT pg_temp.use_actor('requester');

SET LOCAL ROLE authenticated;

SELECT pg_temp.ok(
    'Suspended requester loses restricted pricing access',
    public.get_public_rate_card(
        (SELECT handle FROM rc_actors
         WHERE actor = 'owner')
    )->>'pricing_access' = 'false'
);

RESET ROLE;

UPDATE public.users
SET status = 'active'
WHERE id = (
    SELECT user_id FROM rc_actors
    WHERE actor = 'requester'
);

-- =====================================================
-- OWNER REVOCATION
-- =====================================================

SELECT pg_temp.use_actor('owner');

SET LOCAL ROLE authenticated;

SELECT pg_temp.ok(
    'Owner revokes previously approved access',
    public.revoke_rate_card_access(
        (SELECT value::uuid FROM rc_state
         WHERE key = 'grant_id')
    )->>'status' = 'revoked'
);

RESET ROLE;

SELECT pg_temp.use_actor('requester');

SET LOCAL ROLE authenticated;

SELECT pg_temp.ok(
    'Revoked grant denies pricing access',
    public.get_public_rate_card(
        (SELECT handle FROM rc_actors
         WHERE actor = 'owner')
    )->>'pricing_access' = 'false'
);

-- Create a new request after revocation.

INSERT INTO rc_state
VALUES (
    'second_request_id',
    public.request_rate_card_access(
        (SELECT handle FROM rc_actors
         WHERE actor = 'owner'),
        'Follow-up collaboration'
    )->>'request_id'
);

RESET ROLE;

-- =====================================================
-- VISIBILITY TRANSITIONS
-- =====================================================

SELECT pg_temp.use_actor('owner');

SET LOCAL ROLE authenticated;

DO $test$

DECLARE
    v_result jsonb;
    v_identity uuid;
    v_request uuid;

BEGIN

    SELECT identity_id INTO v_identity
    FROM rc_actors
    WHERE actor = 'owner';

    SELECT value::uuid INTO v_request
    FROM rc_state
    WHERE key = 'second_request_id';

    v_result := public.respond_rate_card_access(
        v_request, 1, true, NULL
    );

    INSERT INTO rc_state VALUES (
        'second_grant_id',
        v_result->>'grant_id'
    );

    PERFORM pg_temp.ok(
        'Unlimited access grant supported',
        v_result->>'status' = 'approved'
        AND v_result->>'expires_at' IS NULL
    );

    v_result := public.save_rate_card(

        p_identity_id => v_identity,

        p_title => 'Integration rate card',

        p_currency_code => 'ZAR',

        p_visibility => 'private',

        p_expected_version => (
            SELECT value::integer FROM rc_state
            WHERE key = 'card_version'
        )

    );

    UPDATE rc_state
    SET value = v_result->>'version'
    WHERE key = 'card_version';

    PERFORM pg_temp.ok(
        'Private visibility saved',
        v_result->>'visibility' = 'private'
    );

END;
$test$;

RESET ROLE;

SELECT pg_temp.ok(
    'Private mode automatically revokes active grants',
    EXISTS (
        SELECT 1
        FROM public.rate_card_access_grants
        WHERE id = (
            SELECT value::uuid FROM rc_state
            WHERE key = 'second_grant_id'
        )
        AND revoked_at IS NOT NULL
        AND revocation_reason = 'publication_changed'
    )
);

SELECT pg_temp.use_actor('requester');

SET LOCAL ROLE authenticated;

SELECT pg_temp.ok(
    'Private rate card hidden completely',
    public.get_public_rate_card(
        (SELECT handle FROM rc_actors
         WHERE actor = 'owner')
    ) IS NULL
);

RESET ROLE;

SELECT pg_temp.use_actor('owner');

SET LOCAL ROLE authenticated;

DO $test$

DECLARE
    v_result jsonb;

BEGIN

    v_result := public.save_rate_card(

        p_identity_id => (
            SELECT identity_id FROM rc_actors
            WHERE actor = 'owner'
        ),

        p_title => 'Integration rate card',

        p_currency_code => 'ZAR',

        p_visibility => 'public',

        p_expected_version => (
            SELECT value::integer FROM rc_state
            WHERE key = 'card_version'
        )

    );

    UPDATE rc_state
    SET value = v_result->>'version'
    WHERE key = 'card_version';

END;
$test$;

RESET ROLE;

-- =====================================================
-- PUBLIC PRICING
-- =====================================================

SELECT pg_temp.use_actor('anon');

SET LOCAL ROLE anon;

SELECT pg_temp.ok(
    'Public pricing accessible without registration',
    public.get_public_rate_card(
        (SELECT handle FROM rc_actors
         WHERE actor = 'owner')
    )->>'pricing_access' = 'true'
);

SELECT pg_temp.ok(
    'Public service price available',
    (
        public.get_public_rate_card(
            (SELECT handle FROM rc_actors
             WHERE actor = 'owner')
        )->'services'->0->>'amount'
    )::numeric = 500.25
);

RESET ROLE;

-- =====================================================
-- PARENT PROFILE PRIVACY
-- =====================================================

UPDATE public.identities
SET audience = 'private'
WHERE id = (
    SELECT identity_id FROM rc_actors
    WHERE actor = 'owner'
);

SELECT pg_temp.ok(
    'Private professional profile hides public rate card',
    public.get_public_rate_card(
        (SELECT handle FROM rc_actors
         WHERE actor = 'owner')
    ) IS NULL
);

-- =====================================================
-- DIRECT TABLE PERMISSION CHECKS
-- =====================================================

DO $test$

DECLARE
    v_role text;
    v_table text;
    v_privilege text;
    v_count integer := 0;

BEGIN

    FOREACH v_role IN ARRAY ARRAY[
        'anon',
        'authenticated',
        'service_role'
    ]

    LOOP

        FOREACH v_table IN ARRAY ARRAY[
            'public.rate_card_access_requests',
            'public.rate_card_access_grants'
        ]

        LOOP

            FOREACH v_privilege IN ARRAY ARRAY[
                'SELECT',
                'INSERT',
                'UPDATE',
                'DELETE',
                'TRUNCATE',
                'REFERENCES',
                'TRIGGER'
            ]

            LOOP

                IF has_table_privilege(
                    v_role,
                    v_table,
                    v_privilege
                ) THEN

                    RAISE EXCEPTION
                        'Unexpected table privilege: % % %',
                        v_role,
                        v_table,
                        v_privilege;

                END IF;

                v_count := v_count + 1;

            END LOOP;

        END LOOP;

    END LOOP;

    RAISE NOTICE
        'PASS: All % direct access-table permission checks.',
        v_count;

    PERFORM pg_temp.ok(
        'Direct access-table permissions denied',
        v_count = 42
    );

    PERFORM pg_temp.ok(
        'Both access tables protected by RLS',
        (
            SELECT count(*)
            FROM pg_catalog.pg_class
            WHERE oid IN (
                'public.rate_card_access_requests'::regclass,
                'public.rate_card_access_grants'::regclass
            )
            AND relrowsecurity
        ) = 2
    );

END;
$test$;

\echo
\echo === COMMERCIAL ACCESS INTEGRATION RESULTS ===

SELECT
    count(*) AS total_tests,
    count(*) FILTER (WHERE passed) AS passed,
    count(*) FILTER (WHERE NOT passed) AS failed
FROM rc_results;

ROLLBACK;

\echo
\echo COMMERCIAL ACCESS INTEGRATION TESTS PASSED
\echo TEST FIXTURES ROLLED BACK
