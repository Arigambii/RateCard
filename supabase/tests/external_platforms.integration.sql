\set ON_ERROR_STOP on

BEGIN;

-- =====================================================
-- TEST INFRASTRUCTURE
-- =====================================================

CREATE TEMP TABLE test_results (
    test_name text PRIMARY KEY,
    passed boolean NOT NULL
) ON COMMIT DROP;

CREATE TEMP TABLE test_actors (
    actor text PRIMARY KEY,
    auth_id uuid NOT NULL DEFAULT gen_random_uuid(),
    user_id uuid,
    identity_id uuid,
    handle text NOT NULL DEFAULT (
        'ep_' || left(
            replace(gen_random_uuid()::text, '-', ''),
            24
        )
    )
) ON COMMIT DROP;

CREATE TEMP TABLE test_accounts (
    account_name text PRIMARY KEY,
    account_id uuid NOT NULL,
    version integer NOT NULL
) ON COMMIT DROP;

GRANT SELECT ON test_actors TO authenticated, anon;

GRANT SELECT, INSERT, UPDATE
ON test_accounts TO authenticated;

GRANT SELECT ON test_accounts TO anon;

GRANT SELECT, INSERT
ON test_results TO authenticated, anon;

-- Assert a successful condition.

CREATE FUNCTION pg_temp.assert_true(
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

    INSERT INTO test_results
    VALUES (p_name, true);

    RAISE NOTICE 'PASS: %', p_name;

END;
$test$;

-- Assert that an operation fails with the expected SQLSTATE.

CREATE FUNCTION pg_temp.assert_error(
    p_name text,
    p_statement text,
    p_expected_state text
)
RETURNS void
LANGUAGE plpgsql
AS $test$

DECLARE

    v_state text;

BEGIN

    BEGIN

        EXECUTE p_statement;

    EXCEPTION WHEN OTHERS THEN

        GET STACKED DIAGNOSTICS
            v_state = RETURNED_SQLSTATE;

    END;

    IF v_state IS DISTINCT FROM p_expected_state THEN

        RAISE EXCEPTION

            'FAIL: %. Expected SQLSTATE %, received %',

            p_name,

            p_expected_state,

            coalesce(v_state, 'NO ERROR');

    END IF;

    INSERT INTO test_results
    VALUES (p_name, true);

    RAISE NOTICE 'PASS: % [%]',
        p_name,
        p_expected_state;

END;

$test$;

-- =====================================================
-- CREATE ISOLATED TEST CREATORS
-- =====================================================

\echo
\echo === CREATING TEMPORARY TEST CREATORS ===

INSERT INTO test_actors (actor)
VALUES
    ('owner'),
    ('visitor');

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

    a.auth_id,

    '00000000-0000-0000-0000-000000000000'::uuid,

    'authenticated',

    'authenticated',

    a.handle || '@example.invalid',

    now(),

    '{"provider":"email","providers":["email"]}'::jsonb,

    '{}'::jsonb,

    now(),

    now()

FROM test_actors a;

INSERT INTO public.users (
    auth_subject,
    status
)
SELECT
    a.auth_id,
    'active'
FROM test_actors a
ON CONFLICT (auth_subject) DO NOTHING;

UPDATE test_actors a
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

    a.handle,

    'External Platform Test ' || a.actor,

    'published',

    'public'

FROM test_actors a;

UPDATE test_actors a
SET identity_id = i.id
FROM public.identities i
WHERE i.handle::text = a.handle;

INSERT INTO public.individual_profiles (
    identity_id,
    user_id
)
SELECT
    identity_id,
    user_id
FROM test_actors;

SELECT pg_temp.assert_true(

    '01 - Test identities created',

    (
        SELECT count(*)
        FROM test_actors
        WHERE user_id IS NOT NULL
          AND identity_id IS NOT NULL
    ) = 2

);

SELECT pg_temp.assert_true(

    '02 - Owner profile is publicly eligible',

    public.is_identity_public(

        (
            SELECT identity_id
            FROM test_actors
            WHERE actor = 'owner'
        )

    )

);

-- =====================================================
-- OWNER AUTHENTICATION
-- =====================================================

\echo
\echo === OWNER ACCOUNT MANAGEMENT ===

SELECT set_config(

    'request.jwt.claim.sub',

    (
        SELECT auth_id::text
        FROM test_actors
        WHERE actor = 'owner'
    ),

    true

);

SELECT set_config(

    'request.jwt.claims',

    (
        SELECT jsonb_build_object(

            'sub', auth_id,

            'role', 'authenticated',

            'aal', 'aal1'

        )::text

        FROM test_actors

        WHERE actor = 'owner'
    ),

    true

);

SET LOCAL ROLE authenticated;

DO $test$

DECLARE

    v_owner uuid;

    v_result jsonb;

    v_account uuid;

    v_accounts jsonb;

BEGIN

    SELECT identity_id
    INTO v_owner
    FROM test_actors
    WHERE actor = 'owner';

    -- Create a public Instagram account.

    v_result := public.save_external_platform_account(

        p_identity_id => v_owner,

        p_account_name => 'Creative Studio',

        p_profile_url =>
            'https://www.instagram.com/testcreator/',

        p_platform_code => 'instagram',

        p_handle => '@testcreator',

        p_description => 'Creative and lifestyle content',

        p_visibility => 'public'

    );

    v_account := (v_result->>'account_id')::uuid;

    INSERT INTO test_accounts
    VALUES (

        'instagram',

        v_account,

        (v_result->>'version')::integer

    );

    PERFORM pg_temp.assert_true(

        '03 - Owner creates external account',

        v_account IS NOT NULL

    );

    PERFORM pg_temp.assert_true(

        '04 - Initial account version is 1',

        (v_result->>'version')::integer = 1

    );

    -- Record follower count.

    v_result := public.record_external_audience_metric(

        p_account_id => v_account,

        p_expected_version => 1,

        p_metric_type => 'followers',

        p_metric_value => 24800

    );

    UPDATE test_accounts

    SET version = (v_result->>'version')::integer

    WHERE account_name = 'instagram';

    PERFORM pg_temp.assert_true(

        '05 - Owner records audience measurement',

        (v_result->>'metric_value')::bigint = 24800

    );

    PERFORM pg_temp.assert_true(

        '06 - Metric provenance is self-reported',

        v_result->>'metric_source' = 'self_reported'

    );

    PERFORM pg_temp.assert_true(

        '07 - Metric update increments account version',

        (v_result->>'version')::integer = 2

    );

    -- Add another metric to the same account.

    v_result := public.record_external_audience_metric(

        p_account_id => v_account,

        p_expected_version => 2,

        p_metric_type => 'other',

        p_metric_value => 95000,

        p_custom_metric_label => 'Monthly impressions'

    );

    UPDATE test_accounts

    SET version = (v_result->>'version')::integer

    WHERE account_name = 'instagram';

    PERFORM pg_temp.assert_true(

        '08 - Multiple metrics supported',

        (v_result->>'metric_value')::bigint = 95000

    );

    -- Private account, using the default visibility.

    v_result := public.save_external_platform_account(

        p_identity_id => v_owner,

        p_account_name => 'Private YouTube',

        p_profile_url =>
            'https://www.youtube.com/@privatecreator',

        p_platform_code => 'youtube'

    );

    INSERT INTO test_accounts

    VALUES (

        'youtube',

        (v_result->>'account_id')::uuid,

        (v_result->>'version')::integer

    );

    PERFORM pg_temp.assert_true(

        '09 - Account visibility defaults to private',

        v_result->>'visibility' = 'private'

    );

    -- Custom external platform.

    v_result := public.save_external_platform_account(

        p_identity_id => v_owner,

        p_account_name => 'Independent Creative Network',

        p_profile_url =>
            'https://example.invalid/creative',

        p_custom_platform_name => 'Creative Network',

        p_visibility => 'public'

    );

    INSERT INTO test_accounts

    VALUES (

        'custom',

        (v_result->>'account_id')::uuid,

        (v_result->>'version')::integer

    );

    PERFORM pg_temp.assert_true(

        '10 - Custom platform creation',

        v_result->>'account_id' IS NOT NULL

    );

    -- Second Instagram account.

    v_result := public.save_external_platform_account(

        p_identity_id => v_owner,

        p_account_name => 'Photography Studio',

        p_profile_url =>
            'https://www.instagram.com/testphotography/',

        p_platform_code => 'instagram',

        p_visibility => 'public'

    );

    INSERT INTO test_accounts

    VALUES (

        'instagram_secondary',

        (v_result->>'account_id')::uuid,

        (v_result->>'version')::integer

    );

    PERFORM pg_temp.assert_true(

        '11 - Multiple accounts on the same platform',

        v_result->>'account_id' IS NOT NULL

    );

    v_accounts := public.get_my_external_platforms(
        v_owner
    );

    PERFORM pg_temp.assert_true(

        '12 - Owner can retrieve all four accounts',

        jsonb_array_length(v_accounts) = 4

    );

    PERFORM pg_temp.assert_true(

        '13 - Owner can retrieve private account',

        EXISTS (

            SELECT 1

            FROM jsonb_array_elements(v_accounts) a

            WHERE a->>'visibility' = 'private'

        )

    );

    PERFORM pg_temp.assert_true(

        '14 - Both audience measurements returned',

        EXISTS (

            SELECT 1

            FROM jsonb_array_elements(v_accounts) a

            WHERE a->>'account_id' = v_account::text

              AND jsonb_array_length(a->'metrics') = 2

        )

    );

END;
$test$;

-- =====================================================
-- INVALID INPUT AND CONCURRENCY
-- =====================================================

\echo
\echo === INPUT VALIDATION AND CONCURRENCY ===

DO $test$

DECLARE

    v_owner uuid;

    v_account uuid;

    v_version integer;

BEGIN

    SELECT identity_id
    INTO v_owner
    FROM test_actors
    WHERE actor = 'owner';

    SELECT account_id, version
    INTO v_account, v_version
    FROM test_accounts
    WHERE account_name = 'instagram';

    PERFORM pg_temp.assert_error(

        '15 - Unknown platform rejected',

        format(

            $sql$
            SELECT public.save_external_platform_account(
                %L::uuid,
                'Invalid platform',
                'https://example.invalid/account',
                'unknown_platform'
            )
            $sql$,

            v_owner

        ),

        '22023'

    );

    PERFORM pg_temp.assert_error(

        '16 - Unsafe URL scheme rejected',

        format(

            $sql$
            SELECT public.save_external_platform_account(
                %L::uuid,
                'Unsafe URL',
                'javascript:alert(1)',
                'instagram'
            )
            $sql$,

            v_owner

        ),

        '22023'

    );

    PERFORM pg_temp.assert_error(

        '17 - Duplicate active account URL rejected',

        format(

            $sql$
            SELECT public.save_external_platform_account(
                %L::uuid,
                'Duplicate',
                'https://www.instagram.com/testcreator/',
                'instagram'
            )
            $sql$,

            v_owner

        ),

        '23505'

    );

    PERFORM pg_temp.assert_error(

        '18 - Negative audience figure rejected',

        format(

            $sql$
            SELECT public.record_external_audience_metric(
                %L::uuid,
                %s,
                'followers',
                -100
            )
            $sql$,

            v_account,

            v_version

        ),

        '22023'

    );

    PERFORM pg_temp.assert_error(

        '19 - Excessive audience figure rejected',

        format(

            $sql$
            SELECT public.record_external_audience_metric(
                %L::uuid,
                %s,
                'followers',
                1000000000001
            )
            $sql$,

            v_account,

            v_version

        ),

        '22023'

    );

    PERFORM pg_temp.assert_error(

        '20 - Unknown metric type rejected',

        format(

            $sql$
            SELECT public.record_external_audience_metric(
                %L::uuid,
                %s,
                'invalid_metric',
                1000
            )
            $sql$,

            v_account,

            v_version

        ),

        '22023'

    );

    PERFORM pg_temp.assert_error(

        '21 - Custom metric requires label',

        format(

            $sql$
            SELECT public.record_external_audience_metric(
                %L::uuid,
                %s,
                'other',
                1000
            )
            $sql$,

            v_account,

            v_version

        ),

        '22023'

    );

    PERFORM pg_temp.assert_error(

        '22 - Stale metric version rejected',

        format(

            $sql$
            SELECT public.record_external_audience_metric(
                %L::uuid,
                1,
                'followers',
                50000
            )
            $sql$,

            v_account

        ),

        '40001'

    );

    PERFORM pg_temp.assert_error(

        '23 - Stale archive version rejected',

        format(

            $sql$
            SELECT public.archive_external_platform_account(
                %L::uuid,
                1
            )
            $sql$,

            v_account

        ),

        '40001'

    );

    PERFORM pg_temp.assert_error(

        '24 - Direct metric table access denied',

        'SELECT * FROM public.external_audience_metrics',

        '42501'

    );

    PERFORM pg_temp.assert_error(

        '25 - Direct account modification denied',

        $sql$
        UPDATE public.external_platform_accounts
        SET visibility = 'public'
        $sql$,

        '42501'

    );

    PERFORM pg_temp.assert_error(

        '26 - Existing account URL cannot be reassigned',

        format(

            $sql$
            SELECT public.save_external_platform_account(

                p_identity_id => %L::uuid,

                p_account_name => 'Creative Studio',

                p_profile_url =>
                    'https://www.instagram.com/different/',

                p_platform_code => 'instagram',

                p_account_id => %L::uuid,

                p_expected_version => %s

            )
            $sql$,

            v_owner,

            v_account,

            v_version

        ),

        '22023'

    );

    PERFORM pg_temp.assert_error(

        '27 - Client cannot supply verified provenance',

        format(

            $sql$
            SELECT public.record_external_audience_metric(

                p_account_id => %L::uuid,

                p_expected_version => %s,

                p_metric_type => 'followers',

                p_metric_value => 100000,

                p_metric_source => 'independently_confirmed'

            )
            $sql$,

            v_account,

            v_version

        ),

        '42883'

    );

END;
$test$;

RESET ROLE;

-- =====================================================
-- ANONYMOUS PUBLIC RETRIEVAL
-- =====================================================

\echo
\echo === PUBLIC PROFILE PRIVACY ===

SELECT set_config(
    'request.jwt.claim.sub',
    '',
    true
);

SELECT set_config(
    'request.jwt.claims',
    '{"role":"anon"}',
    true
);

SET LOCAL ROLE anon;

DO $test$

DECLARE

    v_accounts jsonb;

    v_handle text;

    v_private_id uuid;

BEGIN

    SELECT handle
    INTO v_handle
    FROM test_actors
    WHERE actor = 'owner';

    SELECT account_id
    INTO v_private_id
    FROM test_accounts
    WHERE account_name = 'youtube';

    v_accounts :=
        public.get_public_external_platforms(v_handle);

    PERFORM pg_temp.assert_true(

        '28 - Anonymous visitor sees three public accounts',

        jsonb_array_length(v_accounts) = 3

    );

    PERFORM pg_temp.assert_true(

        '29 - Private external account is excluded',

        NOT EXISTS (

            SELECT 1

            FROM jsonb_array_elements(v_accounts) a

            WHERE a->>'account_id' = v_private_id::text

        )

    );

    PERFORM pg_temp.assert_true(

        '30 - Public audience count is available',

        EXISTS (

            SELECT 1

            FROM jsonb_array_elements(v_accounts) a

            CROSS JOIN LATERAL

                jsonb_array_elements(a->'metrics') m

            WHERE m->>'metric_type' = 'followers'

              AND (m->>'metric_value')::bigint = 24800

        )

    );

    PERFORM pg_temp.assert_true(

        '31 - Public metrics retain provenance',

        NOT EXISTS (

            SELECT 1

            FROM jsonb_array_elements(v_accounts) a

            CROSS JOIN LATERAL

                jsonb_array_elements(a->'metrics') m

            WHERE m->>'metric_source'

                IS DISTINCT FROM 'self_reported'

        )

    );

    PERFORM pg_temp.assert_true(

        '32 - Internal account metadata excluded',

        NOT EXISTS (

            SELECT 1

            FROM jsonb_array_elements(v_accounts) a

            WHERE a ?| ARRAY[

                'identity_id',

                'version',

                'visibility',

                'status',

                'created_at',

                'updated_at'

            ]

        )

    );

    PERFORM pg_temp.assert_error(

        '33 - Anonymous owner RPC denied',

        format(

            'SELECT public.get_my_external_platforms(%L::uuid)',

            (
                SELECT identity_id

                FROM test_actors

                WHERE actor = 'owner'
            )

        ),

        '42501'

    );

END;
$test$;

RESET ROLE;

-- =====================================================
-- UNAUTHORIZED AUTHENTICATED USER
-- =====================================================

\echo
\echo === CROSS-ACCOUNT AUTHORIZATION ===

SELECT set_config(

    'request.jwt.claim.sub',

    (
        SELECT auth_id::text

        FROM test_actors

        WHERE actor = 'visitor'
    ),

    true

);

SELECT set_config(

    'request.jwt.claims',

    (
        SELECT jsonb_build_object(

            'sub', auth_id,

            'role', 'authenticated',

            'aal', 'aal1'

        )::text

        FROM test_actors

        WHERE actor = 'visitor'
    ),

    true

);

SET LOCAL ROLE authenticated;

DO $test$

DECLARE

    v_owner uuid;

    v_account uuid;

    v_version integer;

    v_handle text;

BEGIN

    SELECT identity_id, handle

    INTO v_owner, v_handle

    FROM test_actors

    WHERE actor = 'owner';

    SELECT account_id, version

    INTO v_account, v_version

    FROM test_accounts

    WHERE account_name = 'instagram';

    PERFORM pg_temp.assert_error(

        '34 - Visitor cannot retrieve owner workspace',

        format(

            'SELECT public.get_my_external_platforms(%L::uuid)',

            v_owner

        ),

        '42501'

    );

    PERFORM pg_temp.assert_error(

        '35 - Visitor cannot create account for another creator',

        format(

            $sql$
            SELECT public.save_external_platform_account(

                %L::uuid,

                'Unauthorized account',

                'https://example.invalid/unauthorized',

                'instagram'

            )
            $sql$,

            v_owner

        ),

        '42501'

    );

    PERFORM pg_temp.assert_error(

        '36 - Visitor cannot modify another account',

        format(

            $sql$
            SELECT public.save_external_platform_account(

                p_identity_id => %L::uuid,

                p_account_name => 'Unauthorized update',

                p_profile_url =>
                    'https://www.instagram.com/testcreator/',

                p_platform_code => 'instagram',

                p_account_id => %L::uuid,

                p_expected_version => %s

            )
            $sql$,

            v_owner,

            v_account,

            v_version

        ),

        '42501'

    );

    PERFORM pg_temp.assert_error(

        '37 - Visitor cannot change audience figures',

        format(

            $sql$
            SELECT public.record_external_audience_metric(

                %L::uuid,

                %s,

                'followers',

                999999

            )
            $sql$,

            v_account,

            v_version

        ),

        '42501'

    );

    PERFORM pg_temp.assert_error(

        '38 - Visitor cannot archive another account',

        format(

            $sql$
            SELECT public.archive_external_platform_account(

                %L::uuid,

                %s

            )
            $sql$,

            v_account,

            v_version

        ),

        '42501'

    );

    PERFORM pg_temp.assert_true(

        '39 - Visitor can retrieve eligible public accounts',

        jsonb_array_length(

            public.get_public_external_platforms(v_handle)

        ) = 3

    );

END;
$test$;

RESET ROLE;

-- =====================================================
-- OWNER VISIBILITY AND ARCHIVAL
-- =====================================================

\echo
\echo === VISIBILITY CHANGES AND ARCHIVAL ===

SELECT set_config(

    'request.jwt.claim.sub',

    (
        SELECT auth_id::text

        FROM test_actors

        WHERE actor = 'owner'
    ),

    true

);

SELECT set_config(

    'request.jwt.claims',

    (
        SELECT jsonb_build_object(

            'sub', auth_id,

            'role', 'authenticated',

            'aal', 'aal1'

        )::text

        FROM test_actors

        WHERE actor = 'owner'
    ),

    true

);

SET LOCAL ROLE authenticated;

DO $test$

DECLARE

    v_owner uuid;

    v_handle text;

    v_account uuid;

    v_version integer;

    v_result jsonb;

BEGIN

    SELECT identity_id, handle

    INTO v_owner, v_handle

    FROM test_actors

    WHERE actor = 'owner';

    SELECT account_id, version

    INTO v_account, v_version

    FROM test_accounts

    WHERE account_name = 'instagram';

    -- Change Instagram account from public to private.

    v_result := public.save_external_platform_account(

        p_identity_id => v_owner,

        p_account_name => 'Creative Studio Updated',

        p_profile_url =>
            'https://www.instagram.com/testcreator/',

        p_platform_code => 'instagram',

        p_visibility => 'private',

        p_account_id => v_account,

        p_expected_version => v_version

    );

    UPDATE test_accounts

    SET version = (v_result->>'version')::integer

    WHERE account_name = 'instagram';

    PERFORM pg_temp.assert_true(

        '40 - Owner can update account visibility',

        v_result->>'visibility' = 'private'

    );

    PERFORM pg_temp.assert_true(

        '41 - Visibility change removes account from public results',

        jsonb_array_length(

            public.get_public_external_platforms(v_handle)

        ) = 2

    );

    PERFORM pg_temp.assert_true(

        '42 - Account update increments version',

        (v_result->>'version')::integer = v_version + 1

    );

    -- Archive the custom account.

    SELECT account_id, version

    INTO v_account, v_version

    FROM test_accounts

    WHERE account_name = 'custom';

    v_result := public.archive_external_platform_account(

        v_account,

        v_version

    );

    UPDATE test_accounts

    SET version = (v_result->>'version')::integer

    WHERE account_name = 'custom';

    PERFORM pg_temp.assert_true(

        '43 - Owner can archive external account',

        v_result->>'status' = 'archived'

    );

    PERFORM pg_temp.assert_true(

        '44 - Archived account excluded from public results',

        jsonb_array_length(

            public.get_public_external_platforms(v_handle)

        ) = 1

    );

    PERFORM pg_temp.assert_true(

        '45 - Archived account retained in owner workspace',

        EXISTS (

            SELECT 1

            FROM jsonb_array_elements(

                public.get_my_external_platforms(v_owner)

            ) a

            WHERE a->>'account_id' = v_account::text

              AND a->>'status' = 'archived'

              AND a->>'visibility' = 'private'

        )

    );

    PERFORM pg_temp.assert_error(

        '46 - Archived account cannot receive metrics',

        format(

            $sql$
            SELECT public.record_external_audience_metric(

                %L::uuid,

                %s,

                'followers',

                1000

            )
            $sql$,

            v_account,

            (v_result->>'version')::integer

        ),

        'P0002'

    );

END;
$test$;

RESET ROLE;

-- =====================================================
-- PARENT PROFILE PRIVACY
-- =====================================================

\echo
\echo === PARENT PROFILE PRIVACY ===

UPDATE public.identities

SET audience = 'private'

WHERE id = (

    SELECT identity_id

    FROM test_actors

    WHERE actor = 'owner'

);

SELECT pg_temp.assert_true(

    '47 - Private parent profile hides all external accounts',

    public.get_public_external_platforms(

        (
            SELECT handle

            FROM test_actors

            WHERE actor = 'owner'
        )

    ) = '[]'::jsonb

);

UPDATE public.identities

SET audience = 'public'

WHERE id = (

    SELECT identity_id

    FROM test_actors

    WHERE actor = 'owner'

);

UPDATE public.identities

SET status = 'draft'

WHERE id = (

    SELECT identity_id

    FROM test_actors

    WHERE actor = 'owner'

);

SELECT pg_temp.assert_true(

    '48 - Draft parent profile hides external accounts',

    public.get_public_external_platforms(

        (
            SELECT handle

            FROM test_actors

            WHERE actor = 'owner'
        )

    ) = '[]'::jsonb

);

UPDATE public.identities

SET status = 'published'

WHERE id = (

    SELECT identity_id

    FROM test_actors

    WHERE actor = 'owner'

);

SELECT pg_temp.assert_true(

    '49 - Eligible published profile restores public accounts',

    jsonb_array_length(

        public.get_public_external_platforms(

            (
                SELECT handle

                FROM test_actors

                WHERE actor = 'owner'
            )

        )

    ) = 1

);

-- =====================================================
-- SUSPENDED ACCOUNT AUTHORIZATION
-- =====================================================

\echo
\echo === SUSPENDED ACCOUNT ENFORCEMENT ===

UPDATE public.users

SET status = 'suspended'

WHERE id = (

    SELECT user_id

    FROM test_actors

    WHERE actor = 'owner'

);

SELECT pg_temp.assert_true(

    '50 - Suspended creator hidden from public retrieval',

    public.get_public_external_platforms(

        (
            SELECT handle

            FROM test_actors

            WHERE actor = 'owner'
        )

    ) = '[]'::jsonb

);

SET LOCAL ROLE authenticated;

DO $test$

DECLARE

    v_owner uuid;

    v_account uuid;

    v_version integer;

BEGIN

    SELECT identity_id

    INTO v_owner

    FROM test_actors

    WHERE actor = 'owner';

    SELECT account_id, version

    INTO v_account, v_version

    FROM test_accounts

    WHERE account_name = 'instagram_secondary';

    PERFORM pg_temp.assert_error(

        '51 - Suspended creator cannot access owner workspace',

        format(

            'SELECT public.get_my_external_platforms(%L::uuid)',

            v_owner

        ),

        '42501'

    );

    PERFORM pg_temp.assert_error(

        '52 - Suspended creator cannot create external accounts',

        format(

            $sql$
            SELECT public.save_external_platform_account(

                %L::uuid,

                'Suspended account',

                'https://example.invalid/suspended',

                'instagram'

            )
            $sql$,

            v_owner

        ),

        '42501'

    );

    PERFORM pg_temp.assert_error(

        '53 - Suspended creator cannot record metrics',

        format(

            $sql$
            SELECT public.record_external_audience_metric(

                %L::uuid,

                %s,

                'followers',

                100000

            )
            $sql$,

            v_account,

            v_version

        ),

        '42501'

    );

    PERFORM pg_temp.assert_error(

        '54 - Suspended creator cannot archive accounts',

        format(

            $sql$
            SELECT public.archive_external_platform_account(

                %L::uuid,

                %s

            )
            $sql$,

            v_account,

            v_version

        ),

        '42501'

    );

END;
$test$;

RESET ROLE;

-- =====================================================
-- FINAL SECURITY VALIDATION
-- =====================================================

\echo
\echo === FINAL SECURITY VALIDATION ===

SELECT pg_temp.assert_true(

    '55 - Internal serializer inaccessible to clients',

    NOT has_function_privilege(

        'anon',

        'admin.serialize_external_platform_account(uuid,boolean)',

        'EXECUTE'

    )

    AND NOT has_function_privilege(

        'authenticated',

        'admin.serialize_external_platform_account(uuid,boolean)',

        'EXECUTE'

    )

    AND NOT has_function_privilege(

        'service_role',

        'admin.serialize_external_platform_account(uuid,boolean)',

        'EXECUTE'

    )

);

SELECT pg_temp.assert_true(

    '56 - All test metrics retain self-reported provenance',

    NOT EXISTS (

        SELECT 1

        FROM public.external_audience_metrics m

        JOIN test_accounts a

          ON a.account_id = m.external_account_id

        WHERE m.metric_source <> 'self_reported'

    )

);

SELECT pg_temp.assert_true(

    '57 - Archived and private accounts retain their history',

    (
        SELECT count(*)

        FROM public.external_audience_metrics m

        JOIN test_accounts a

          ON a.account_id = m.external_account_id

        WHERE a.account_name = 'instagram'
    ) = 2

);

-- =====================================================
-- FINAL RESULTS
-- =====================================================

\echo
\echo === EXTERNAL PLATFORM INTEGRATION RESULTS ===

SELECT

    count(*) AS total_tests,

    count(*) FILTER (WHERE passed) AS passed,

    count(*) FILTER (WHERE NOT passed) AS failed

FROM test_results;

DO $test$
BEGIN

    IF (

        SELECT count(*)

        FROM test_results

        WHERE passed

    ) <> 57 THEN

        RAISE EXCEPTION
            'Expected 57 successful integration tests.';

    END IF;

END;
$test$;

ROLLBACK;

\echo
\echo ALL 57 EXTERNAL PLATFORM INTEGRATION TESTS PASSED
\echo TEST FIXTURES ROLLED BACK
