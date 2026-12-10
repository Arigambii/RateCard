\set ON_ERROR_STOP on

BEGIN;

CREATE TEMP TABLE sg_results (
    name text PRIMARY KEY,
    passed boolean NOT NULL
);

CREATE TEMP TABLE sg_actors (
    actor text PRIMARY KEY,
    auth_id uuid DEFAULT gen_random_uuid(),
    user_id uuid,
    identity_id uuid,
    handle text DEFAULT (
        'sg_' || left(
            replace(gen_random_uuid()::text, '-', ''),
            24
        )
    )
);

CREATE TEMP TABLE sg_state (
    key text PRIMARY KEY,
    value text NOT NULL
);

GRANT SELECT ON sg_actors TO authenticated, anon;

GRANT SELECT, INSERT, UPDATE
ON sg_state TO authenticated;

GRANT SELECT ON sg_state TO anon;

GRANT SELECT, INSERT
ON sg_results TO authenticated, anon;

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

    INSERT INTO sg_results
    VALUES (p_name, true);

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

CREATE FUNCTION pg_temp.use_actor(
    p_actor text
)
RETURNS void
LANGUAGE plpgsql
AS $test$

DECLARE
    v_auth uuid;

BEGIN

    SELECT auth_id
    INTO v_auth

    FROM sg_actors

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
-- TEST IDENTITIES
-- =====================================================

INSERT INTO sg_actors (actor)

VALUES
    ('alice'),
    ('bob'),
    ('charlie');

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

FROM sg_actors;

INSERT INTO public.users (
    auth_subject,
    status
)

SELECT auth_id, 'active'

FROM sg_actors

ON CONFLICT (auth_subject) DO NOTHING;

UPDATE sg_actors a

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

    'Social Graph Test ' || actor,

    'published',

    'public'

FROM sg_actors;

UPDATE sg_actors a

SET identity_id = i.id

FROM public.identities i

WHERE i.handle::text = a.handle;

INSERT INTO public.individual_profiles (
    identity_id,
    user_id
)

SELECT identity_id, user_id

FROM sg_actors;

SELECT pg_temp.ok(

    'Test identities created',

    (

        SELECT count(*)

        FROM sg_actors

        WHERE identity_id IS NOT NULL

    ) = 3

);

-- =====================================================
-- ALICE FOLLOWS BOB AND REQUESTS CONNECTION
-- =====================================================

\echo
\echo === FOLLOW AND CONNECTION WORKFLOW ===

SELECT pg_temp.use_actor('alice');

SET LOCAL ROLE authenticated;

DO $test$

DECLARE

    v_alice uuid;

    v_bob uuid;

    v_result jsonb;

BEGIN

    SELECT identity_id INTO v_alice

    FROM sg_actors WHERE actor = 'alice';

    SELECT identity_id INTO v_bob

    FROM sg_actors WHERE actor = 'bob';

    PERFORM pg_temp.expect_error(

        'Self-follow rejected',

        format(
            'SELECT public.set_identity_follow(%L::uuid,true)',
            v_alice
        ),

        '22023'

    );

    v_result := public.set_identity_follow(
        v_bob,
        true
    );

    PERFORM pg_temp.ok(

        'Alice follows Bob',

        v_result->>'following' = 'true'

    );

    PERFORM public.set_identity_follow(
        v_bob,
        true
    );

    v_result :=
        public.get_identity_relationship(v_bob);

    PERFORM pg_temp.ok(

        'Duplicate follow remains idempotent',

        (v_result->>'followers_count')::integer = 1

    );

    PERFORM pg_temp.ok(

        'Viewer follow state available',

        v_result->>'viewer_follows' = 'true'

    );

    PERFORM pg_temp.ok(

        'Following network contains Bob',

        jsonb_array_length(
            public.get_my_network('following')
        ) = 1

    );

    v_result := public.request_identity_connection(
        v_bob
    );

    INSERT INTO sg_state VALUES (

        'connection_id',

        v_result->>'connection_id'

    );

    PERFORM pg_temp.ok(

        'Connection request created',

        v_result->>'status' = 'pending'

    );

    PERFORM pg_temp.expect_error(

        'Duplicate connection request rejected',

        format(
            'SELECT public.request_identity_connection(%L::uuid)',
            v_bob
        ),

        '23505'

    );

    PERFORM pg_temp.expect_error(

        'Requester cannot self-approve',

        format(

            'SELECT public.manage_identity_connection(%L::uuid,1,%L)',

            v_result->>'connection_id',

            'accept'

        ),

        '42501'

    );

END;

$test$;

RESET ROLE;

-- =====================================================
-- OUTSIDER CANNOT ACCEPT
-- =====================================================

SELECT pg_temp.use_actor('charlie');

SET LOCAL ROLE authenticated;

SELECT pg_temp.expect_error(

    'Outsider cannot manage relationship',

    format(

        'SELECT public.manage_identity_connection(%L::uuid,1,%L)',

        (SELECT value FROM sg_state
         WHERE key = 'connection_id'),

        'accept'

    ),

    '42501'

);

RESET ROLE;

-- =====================================================
-- BOB ACCEPTS AND FOLLOWS ALICE
-- =====================================================

SELECT pg_temp.use_actor('bob');

SET LOCAL ROLE authenticated;

DO $test$

DECLARE

    v_alice uuid;

    v_connection uuid;

    v_result jsonb;

BEGIN

    SELECT identity_id INTO v_alice

    FROM sg_actors WHERE actor = 'alice';

    SELECT value::uuid INTO v_connection

    FROM sg_state WHERE key = 'connection_id';

    PERFORM pg_temp.ok(

        'Bob receives incoming request',

        jsonb_array_length(
            public.get_my_network('incoming')
        ) = 1

    );

    PERFORM pg_temp.expect_error(

        'Stale relationship version rejected',

        format(

            'SELECT public.manage_identity_connection(%L::uuid,99,%L)',

            v_connection,

            'accept'

        ),

        '40001'

    );

    v_result := public.manage_identity_connection(

        v_connection,

        1,

        'accept'

    );

    PERFORM pg_temp.ok(

        'Bob accepts professional connection',

        v_result->>'status' = 'accepted'

    );

    PERFORM public.set_identity_follow(
        v_alice,
        true
    );

    PERFORM pg_temp.ok(

        'Follow and connection remain independent',

        public.get_identity_relationship(
            v_alice
        )->>'connection_status' = 'connected'

        AND

        public.get_identity_relationship(
            v_alice
        )->>'viewer_follows' = 'true'

    );

    PERFORM pg_temp.ok(

        'Accepted network contains Alice',

        jsonb_array_length(
            public.get_my_network('connections')
        ) = 1

    );

END;

$test$;

RESET ROLE;

-- =====================================================
-- CREATE RESTRICTED COMMERCIAL OFFERING
-- =====================================================

\echo
\echo === COMMERCIAL GRANT FIXTURE ===

SELECT pg_temp.use_actor('alice');

SET LOCAL ROLE authenticated;

DO $test$

DECLARE

    v_identity uuid;

    v_card uuid;

    v_result jsonb;

BEGIN

    SELECT identity_id INTO v_identity

    FROM sg_actors WHERE actor = 'alice';

    v_result := public.save_rate_card(

        p_identity_id => v_identity,

        p_title => 'Social test rate card',

        p_currency_code => 'ZAR',

        p_visibility => 'on_request'

    );

    v_card := (v_result->>'id')::uuid;

    v_result := public.save_rate_card_service(

        p_rate_card_id => v_card,

        p_expected_card_version => 1,

        p_name => 'Creative consultation',

        p_pricing_model => 'fixed',

        p_amount => 500,

        p_billing_unit => 'Per hour'

    );

    PERFORM public.set_rate_card_status(

        v_card,

        (v_result->>'rate_card_version')::integer,

        'published'

    );

    INSERT INTO sg_state VALUES (
        'card_id', v_card::text
    );

END;

$test$;

RESET ROLE;

SELECT pg_temp.use_actor('bob');

SET LOCAL ROLE authenticated;

INSERT INTO sg_state VALUES (

    'request_id',

    public.request_rate_card_access(

        (SELECT handle FROM sg_actors
         WHERE actor = 'alice'),

        'Social graph integration test'

    )->>'request_id'

);

RESET ROLE;

SELECT pg_temp.use_actor('alice');

SET LOCAL ROLE authenticated;

INSERT INTO sg_state VALUES (

    'grant_id',

    public.respond_rate_card_access(

        (SELECT value::uuid FROM sg_state
         WHERE key = 'request_id'),

        1,

        true,

        30

    )->>'grant_id'

);

RESET ROLE;

SELECT pg_temp.use_actor('bob');

SET LOCAL ROLE authenticated;

SELECT pg_temp.ok(

    'Bob has approved commercial access',

    public.get_public_rate_card(

        (SELECT handle FROM sg_actors
         WHERE actor = 'alice')

    )->>'pricing_access' = 'true'

);

RESET ROLE;

-- =====================================================
-- ALICE BLOCKS BOB
-- =====================================================

\echo
\echo === BLOCKING AND PRIVACY ===

SELECT pg_temp.use_actor('alice');

SET LOCAL ROLE authenticated;

SELECT pg_temp.ok(

    'Alice blocks Bob',

    public.set_identity_block(

        (SELECT identity_id FROM sg_actors
         WHERE actor = 'bob'),

        true

    )->>'blocked' = 'true'

);

SELECT pg_temp.ok(

    'Blocked account appears in owner block list',

    jsonb_array_length(
        public.get_my_blocked_identities()
    ) = 1

);

SELECT pg_temp.ok(

    'Blocked profile hidden from blocker',

    NOT EXISTS (

        SELECT 1

        FROM public.get_public_profile(

            (SELECT handle FROM sg_actors
             WHERE actor = 'bob')

        )

    )

);

SELECT pg_temp.ok(

    'Blocked profile hidden from Discover',

    public.discover_professionals(

        (SELECT handle FROM sg_actors
         WHERE actor = 'bob')

    ) = '[]'::jsonb

);

SELECT pg_temp.ok(

    'Blocked profile hidden through direct identity RLS',

    NOT EXISTS (

        SELECT 1

        FROM public.identities

        WHERE id = (

            SELECT identity_id

            FROM sg_actors

            WHERE actor = 'bob'

        )

    )

);

SELECT pg_temp.ok(

    'Blocked connection removed from network',

    public.get_my_network(
        'connections'
    ) = '[]'::jsonb

);

SELECT pg_temp.ok(

    'Blocked following removed from network',

    public.get_my_network(
        'following'
    ) = '[]'::jsonb

);

RESET ROLE;

-- Confirm underlying relationships were removed,
-- not merely hidden from the UI.

SELECT pg_temp.ok(

    'Both follow relationships deleted',

    NOT EXISTS (

        SELECT 1

        FROM public.identity_follows f

        WHERE f.follower_identity_id IN (
            SELECT identity_id FROM sg_actors
        )

        AND f.followed_identity_id IN (
            SELECT identity_id FROM sg_actors
        )

    )

);

SELECT pg_temp.ok(

    'Accepted connection disconnected',

    EXISTS (

        SELECT 1

        FROM public.identity_connections c

        WHERE c.id = (

            SELECT value::uuid

            FROM sg_state

            WHERE key = 'connection_id'

        )

        AND c.status = 'disconnected'

    )

);

SELECT pg_temp.ok(

    'Commercial grant revoked on block',

    EXISTS (

        SELECT 1

        FROM public.rate_card_access_grants g

        WHERE g.id = (

            SELECT value::uuid

            FROM sg_state

            WHERE key = 'grant_id'

        )

        AND g.revoked_at IS NOT NULL

        AND g.revocation_reason = 'social_block'

    )

);

-- =====================================================
-- BLOCKED ACCOUNT AUTHORIZATION
-- =====================================================

SELECT pg_temp.use_actor('bob');

SET LOCAL ROLE authenticated;

SELECT pg_temp.ok(

    'Bob cannot retrieve Alice public profile',

    NOT EXISTS (

        SELECT 1

        FROM public.get_public_profile(

            (SELECT handle FROM sg_actors
             WHERE actor = 'alice')

        )

    )

);

SELECT pg_temp.ok(

    'Bob cannot discover Alice',

    public.discover_professionals(

        (SELECT handle FROM sg_actors
         WHERE actor = 'alice')

    ) = '[]'::jsonb

);

SELECT pg_temp.ok(

    'Bob cannot retrieve Alice rate card',

    public.get_public_rate_card(

        (SELECT handle FROM sg_actors
         WHERE actor = 'alice')

    ) IS NULL

);

SELECT pg_temp.expect_error(

    'Blocked account cannot follow',

    format(

        'SELECT public.set_identity_follow(%L::uuid,true)',

        (SELECT identity_id FROM sg_actors
         WHERE actor = 'alice')

    ),

    'P0002'

);

SELECT pg_temp.expect_error(

    'Blocked account cannot request connection',

    format(

        'SELECT public.request_identity_connection(%L::uuid)',

        (SELECT identity_id FROM sg_actors
         WHERE actor = 'alice')

    ),

    'P0002'

);

SELECT pg_temp.expect_error(

    'Blocked account cannot request pricing access',

    format(

        'SELECT public.request_rate_card_access(%L)',

        (SELECT handle FROM sg_actors
         WHERE actor = 'alice')

    ),

    'P0002'

);

SELECT pg_temp.ok(

    'Bob cannot view Alice block list',

    public.get_my_blocked_identities()
        = '[]'::jsonb

);

RESET ROLE;

-- =====================================================
-- OTHER USERS UNAFFECTED
-- =====================================================

SELECT pg_temp.use_actor('charlie');

SET LOCAL ROLE authenticated;

SELECT pg_temp.ok(

    'Unrelated account can retrieve Alice profile',

    EXISTS (

        SELECT 1

        FROM public.get_public_profile(

            (SELECT handle FROM sg_actors
             WHERE actor = 'alice')

        )

    )

);

SELECT pg_temp.ok(

    'Unrelated account can discover Bob',

    jsonb_array_length(

        public.discover_professionals(

            (SELECT handle FROM sg_actors
             WHERE actor = 'bob')

        )

    ) = 1

);

RESET ROLE;

-- =====================================================
-- ANONYMOUS PUBLIC PROFILE BEHAVIOUR
-- =====================================================

SELECT pg_temp.use_actor('anon');

SET LOCAL ROLE anon;

SELECT pg_temp.ok(

    'Anonymous public profile remains accessible',

    EXISTS (

        SELECT 1

        FROM public.get_public_profile(

            (SELECT handle FROM sg_actors
             WHERE actor = 'alice')

        )

    )

);

SELECT pg_temp.ok(

    'Anonymous restricted pricing remains hidden',

    public.get_public_rate_card(

        (SELECT handle FROM sg_actors
         WHERE actor = 'alice')

    )->>'pricing_access' = 'false'

);

SELECT pg_temp.expect_error(

    'Anonymous blocking denied',

    format(

        'SELECT public.set_identity_block(%L::uuid,true)',

        (SELECT identity_id FROM sg_actors
         WHERE actor = 'alice')

    ),

    '42501'

);

RESET ROLE;

-- =====================================================
-- UNBLOCK WITHOUT RESTORING RELATIONSHIPS
-- =====================================================

\echo
\echo === UNBLOCK WORKFLOW ===

SELECT pg_temp.use_actor('alice');

SET LOCAL ROLE authenticated;

SELECT pg_temp.ok(

    'Alice unblocks Bob',

    public.set_identity_block(

        (SELECT identity_id FROM sg_actors
         WHERE actor = 'bob'),

        false

    )->>'blocked' = 'false'

);

SELECT pg_temp.ok(

    'Block list cleared',

    public.get_my_blocked_identities()
        = '[]'::jsonb

);

SELECT pg_temp.ok(

    'Unblocking restores eligible profile visibility',

    EXISTS (

        SELECT 1

        FROM public.get_public_profile(

            (SELECT handle FROM sg_actors
             WHERE actor = 'bob')

        )

    )

);

SELECT pg_temp.ok(

    'Unblocking does not restore follows',

    public.get_my_network(
        'following'
    ) = '[]'::jsonb

);

SELECT pg_temp.ok(

    'Unblocking does not restore connection',

    public.get_my_network(
        'connections'
    ) = '[]'::jsonb

);

RESET ROLE;

SELECT pg_temp.use_actor('bob');

SET LOCAL ROLE authenticated;

SELECT pg_temp.ok(

    'Unblocking does not restore commercial approval',

    public.get_public_rate_card(

        (SELECT handle FROM sg_actors
         WHERE actor = 'alice')

    )->>'pricing_access' = 'false'

);

RESET ROLE;

-- =====================================================
-- DISCOVERY PRIVACY AND ACCOUNT ELIGIBILITY
-- =====================================================

\echo
\echo === DISCOVERY SECURITY ===

UPDATE public.identities

SET audience = 'private'

WHERE id = (

    SELECT identity_id FROM sg_actors

    WHERE actor = 'bob'

);

SELECT pg_temp.use_actor('charlie');

SET LOCAL ROLE authenticated;

SELECT pg_temp.ok(

    'Private profile excluded from Discover',

    public.discover_professionals(

        (SELECT handle FROM sg_actors
         WHERE actor = 'bob')

    ) = '[]'::jsonb

);

RESET ROLE;

UPDATE public.identities

SET audience = 'public'

WHERE id = (

    SELECT identity_id FROM sg_actors

    WHERE actor = 'bob'

);

UPDATE public.users

SET status = 'suspended'

WHERE id = (

    SELECT user_id FROM sg_actors

    WHERE actor = 'bob'

);

SELECT pg_temp.use_actor('charlie');

SET LOCAL ROLE authenticated;

SELECT pg_temp.ok(

    'Suspended profile excluded from Discover',

    public.discover_professionals(

        (SELECT handle FROM sg_actors
         WHERE actor = 'bob')

    ) = '[]'::jsonb

);

RESET ROLE;

SELECT pg_temp.use_actor('bob');

SET LOCAL ROLE authenticated;

SELECT pg_temp.expect_error(

    'Suspended account cannot follow',

    format(

        'SELECT public.set_identity_follow(%L::uuid,true)',

        (SELECT identity_id FROM sg_actors
         WHERE actor = 'alice')

    ),

    '42501'

);

SELECT pg_temp.expect_error(

    'Suspended account cannot discover',

    'SELECT public.discover_professionals()',

    '42501'

);

RESET ROLE;

-- =====================================================
-- BLOCK TABLE AND RPC SECURITY
-- =====================================================

DO $test$

DECLARE

    v_role text;

    v_privilege text;

    v_count integer := 0;

BEGIN

    FOREACH v_role IN ARRAY ARRAY[
        'anon',
        'authenticated',
        'service_role'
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

                'public.identity_blocks',

                v_privilege

            ) THEN

                RAISE EXCEPTION
                    'Unexpected block-table permission: % %',
                    v_role,
                    v_privilege;

            END IF;

            v_count := v_count + 1;

        END LOOP;

    END LOOP;

    PERFORM pg_temp.ok(

        'All 21 direct block-table checks passed',

        v_count = 21

    );

    PERFORM pg_temp.ok(

        'Block table protected by RLS',

        (

            SELECT relrowsecurity

            FROM pg_catalog.pg_class

            WHERE oid =
                'public.identity_blocks'::regclass

        )

    );

END;

$test$;

\echo
\echo === SOCIAL GRAPH INTEGRATION RESULTS ===

SELECT

    count(*) AS total_tests,

    count(*) FILTER (
        WHERE passed
    ) AS passed,

    count(*) FILTER (
        WHERE NOT passed
    ) AS failed

FROM sg_results;

ROLLBACK;

\echo SOCIAL GRAPH INTEGRATION TESTS PASSED
\echo TEST FIXTURES ROLLED BACK
