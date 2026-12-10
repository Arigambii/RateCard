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


\echo === STUDIO CONTENT CREATION ===

SELECT pg_temp.use_actor('alice');

SET LOCAL ROLE authenticated;

-- Reject empty and oversized content.

SELECT pg_temp.expect_error(
    'Empty Studio publication rejected',
    'SELECT public.publish_studio_post('''')',
    '22023'
);

SELECT pg_temp.expect_error(
    'Oversized Studio post rejected',
    'SELECT public.save_studio_post(repeat(''x'',5001))',
    '22023'
);

-- Create the different audience configurations.

DO $test$
DECLARE
    v_post jsonb;
    v_kind text;
    v_audience public.studio_post_audience;
BEGIN

    FOREACH v_kind IN ARRAY ARRAY[
        'public',
        'connections',
        'private',
        'draft',
        'archived',
        'restricted'
    ]
    LOOP

        v_audience := CASE
            WHEN v_kind = 'connections'
                THEN 'connections'
            WHEN v_kind = 'private'
                THEN 'private'
            ELSE 'public'
        END;

        v_post := public.save_studio_post(
            p_body => 'Studio integration post: ' || v_kind,
            p_post_type => 'experiment',
            p_audience => v_audience
        );

        INSERT INTO sg_state
        VALUES (
            'studio_' || v_kind,
            v_post->>'id'
        );

        PERFORM pg_temp.ok(
            v_kind || ' created as draft',
            v_post->>'status' = 'draft'
            AND
            (v_post->>'version')::integer = 1
        );

        IF v_kind <> 'draft' THEN

            v_post := public.set_studio_post_status(
                (v_post->>'id')::uuid,
                (v_post->>'version')::integer,
                'published'
            );

            PERFORM pg_temp.ok(
                v_kind || ' publication successful',
                v_post->>'status' = 'published'
                AND
                v_post->>'published_at' IS NOT NULL
            );

        END IF;

        IF v_kind = 'archived' THEN

            v_post := public.set_studio_post_status(
                (v_post->>'id')::uuid,
                (v_post->>'version')::integer,
                'archived'
            );

            PERFORM pg_temp.ok(
                'Post archived successfully',
                v_post->>'status' = 'archived'
                AND
                v_post->>'archived_at' IS NOT NULL
            );

        END IF;

    END LOOP;

END;
$test$;

-- Verify owner workspace and filtering.

SELECT pg_temp.ok(
    'Owner workspace retrieves all six posts',
    jsonb_array_length(
        public.get_my_studio_posts()
    ) = 6
);

SELECT pg_temp.ok(
    'Owner draft filter works',
    jsonb_array_length(
        public.get_my_studio_posts('draft')
    ) = 1
);

SELECT pg_temp.ok(
    'Owner archive filter works',
    jsonb_array_length(
        public.get_my_studio_posts('archived')
    ) = 1
);

RESET ROLE;

-- Simulate a moderator restriction.
-- Administrative UI and moderation RPC are not yet implemented.

UPDATE public.studio_posts
SET
    restricted_at = clock_timestamp(),
    restriction_reason = 'Studio integration test restriction'
WHERE id = (
    SELECT value::uuid
    FROM sg_state
    WHERE key = 'studio_restricted'
);

-- =====================================================
-- ANONYMOUS CONTENT VISIBILITY
-- =====================================================

\echo
\echo === ANONYMOUS CONTENT VISIBILITY ===

SELECT pg_temp.use_actor('anon');

SET LOCAL ROLE anon;

SELECT pg_temp.ok(
    'Anonymous visitor sees public post',
    public.get_studio_post(
        (SELECT value::uuid FROM sg_state
         WHERE key = 'studio_public')
    ) IS NOT NULL
);

SELECT pg_temp.ok(
    'Anonymous visitor cannot see connections post',
    public.get_studio_post(
        (SELECT value::uuid FROM sg_state
         WHERE key = 'studio_connections')
    ) IS NULL
);

SELECT pg_temp.ok(
    'Anonymous visitor cannot see private post',
    public.get_studio_post(
        (SELECT value::uuid FROM sg_state
         WHERE key = 'studio_private')
    ) IS NULL
);

SELECT pg_temp.ok(
    'Anonymous visitor cannot see draft',
    public.get_studio_post(
        (SELECT value::uuid FROM sg_state
         WHERE key = 'studio_draft')
    ) IS NULL
);

SELECT pg_temp.ok(
    'Anonymous visitor cannot see archived post',
    public.get_studio_post(
        (SELECT value::uuid FROM sg_state
         WHERE key = 'studio_archived')
    ) IS NULL
);

SELECT pg_temp.ok(
    'Anonymous visitor cannot see restricted post',
    public.get_studio_post(
        (SELECT value::uuid FROM sg_state
         WHERE key = 'studio_restricted')
    ) IS NULL
);

SELECT pg_temp.ok(
    'Anonymous profile Studio returns public content only',
    jsonb_array_length(
        public.get_profile_studio(
            (SELECT handle FROM sg_actors
             WHERE actor = 'alice')
        )
    ) = 1
);

SELECT pg_temp.expect_error(
    'Anonymous post creation prohibited',
    'SELECT public.save_studio_post(''Anonymous post'')',
    '42501'
);

RESET ROLE;

-- =====================================================
-- UNRELATED PROFESSIONAL
-- =====================================================

\echo
\echo === UNRELATED PROFESSIONAL ACCESS ===

SELECT pg_temp.use_actor('charlie');

SET LOCAL ROLE authenticated;

SELECT pg_temp.ok(
    'Unrelated professional sees public content',
    public.get_studio_post(
        (SELECT value::uuid FROM sg_state
         WHERE key = 'studio_public')
    ) IS NOT NULL
);

SELECT pg_temp.ok(
    'Unrelated professional cannot see connections content',
    public.get_studio_post(
        (SELECT value::uuid FROM sg_state
         WHERE key = 'studio_connections')
    ) IS NULL
);

SELECT pg_temp.ok(
    'Unrelated professional cannot see private content',
    public.get_studio_post(
        (SELECT value::uuid FROM sg_state
         WHERE key = 'studio_private')
    ) IS NULL
);

SELECT pg_temp.expect_error(
    'Outsider cannot edit another identity post',
    format(
        'SELECT public.save_studio_post(
            p_body => %L,
            p_post_id => %L::uuid,
            p_expected_version => 2
        )',
        'Unauthorized modification',
        (SELECT value FROM sg_state
         WHERE key = 'studio_public')
    ),
    '42501'
);

SELECT pg_temp.expect_error(
    'Outsider cannot archive another identity post',
    format(
        'SELECT public.set_studio_post_status(
            %L::uuid,2,%L
        )',
        (SELECT value FROM sg_state
         WHERE key = 'studio_public'),
        'archived'
    ),
    '42501'
);

RESET ROLE;

-- =====================================================
-- FOLLOWER ACCESS
-- =====================================================

\echo
\echo === FOLLOWER ACCESS ===

SELECT pg_temp.use_actor('bob');

SET LOCAL ROLE authenticated;

SELECT public.set_identity_follow(
    (SELECT identity_id FROM sg_actors
     WHERE actor = 'alice'),
    true
);

SELECT pg_temp.ok(
    'Follower sees public Studio content',
    public.get_studio_post(
        (SELECT value::uuid FROM sg_state
         WHERE key = 'studio_public')
    ) IS NOT NULL
);

SELECT pg_temp.ok(
    'Following does not grant connections-only access',
    public.get_studio_post(
        (SELECT value::uuid FROM sg_state
         WHERE key = 'studio_connections')
    ) IS NULL
);

INSERT INTO sg_state
VALUES (
    'studio_connection',
    public.request_identity_connection(
        (SELECT identity_id FROM sg_actors
         WHERE actor = 'alice')
    )->>'connection_id'
);

SELECT pg_temp.ok(
    'Pending connection does not grant content access',
    public.get_studio_post(
        (SELECT value::uuid FROM sg_state
         WHERE key = 'studio_connections')
    ) IS NULL
);

RESET ROLE;

-- =====================================================
-- ACCEPTED CONNECTION
-- =====================================================

\echo
\echo === CONNECTION-BASED CONTENT ACCESS ===

SELECT pg_temp.use_actor('alice');

SET LOCAL ROLE authenticated;

SELECT public.manage_identity_connection(
    (SELECT value::uuid FROM sg_state
     WHERE key = 'studio_connection'),
    1,
    'accept'
);

RESET ROLE;

SELECT pg_temp.use_actor('bob');

SET LOCAL ROLE authenticated;

SELECT pg_temp.ok(
    'Accepted connection grants connections-only access',
    public.get_studio_post(
        (SELECT value::uuid FROM sg_state
         WHERE key = 'studio_connections')
    ) IS NOT NULL
);

SELECT pg_temp.ok(
    'Accepted connection cannot see private posts',
    public.get_studio_post(
        (SELECT value::uuid FROM sg_state
         WHERE key = 'studio_private')
    ) IS NULL
);

SELECT pg_temp.ok(
    'Connection sees exactly two published posts',
    jsonb_array_length(
        public.get_profile_studio(
            (SELECT handle FROM sg_actors
             WHERE actor = 'alice')
        )
    ) = 2
);

SELECT pg_temp.ok(
    'Studio pagination limits results',
    jsonb_array_length(
        public.get_profile_studio(
            (SELECT handle FROM sg_actors
             WHERE actor = 'alice'),
            1,
            0
        )
    ) = 1
);

SELECT pg_temp.expect_error(
    'Invalid Studio pagination rejected',
    format(
        'SELECT public.get_profile_studio(%L,51,0)',
        (SELECT handle FROM sg_actors
         WHERE actor = 'alice')
    ),
    '22023'
);

RESET ROLE;

-- =====================================================
-- OWNER EDITING AND VERSION CONTROL
-- =====================================================

\echo
\echo === EDITING AND VERSION CONTROL ===

SELECT pg_temp.use_actor('alice');

SET LOCAL ROLE authenticated;

SELECT pg_temp.ok(
    'Owner can retrieve private published post',
    public.get_studio_post(
        (SELECT value::uuid FROM sg_state
         WHERE key = 'studio_private')
    ) IS NOT NULL
);

SELECT pg_temp.ok(
    'Owner profile Studio excludes restricted and archived posts',
    jsonb_array_length(
        public.get_profile_studio(
            (SELECT handle FROM sg_actors
             WHERE actor = 'alice')
        )
    ) = 3
);

SELECT pg_temp.expect_error(
    'Stale post version rejected',
    format(
        'SELECT public.save_studio_post(
            p_body => %L,
            p_post_id => %L::uuid,
            p_expected_version => 1
        )',
        'Stale modification',
        (SELECT value FROM sg_state
         WHERE key = 'studio_public')
    ),
    '40001'
);

DO $test$
DECLARE
    v_post jsonb;
    v_id uuid;
    v_original_publication timestamptz;
BEGIN

    SELECT value::uuid
    INTO v_id
    FROM sg_state
    WHERE key = 'studio_public';

    v_original_publication := (
        public.get_studio_post(v_id)->>'published_at'
    )::timestamptz;

    v_post := public.save_studio_post(
        p_body => 'Updated creative experiment.',
        p_post_type => 'work_in_progress',
        p_audience => 'public',
        p_post_id => v_id,
        p_expected_version => 2
    );

    PERFORM pg_temp.ok(
        'Published post edited successfully',
        v_post->>'body' = 'Updated creative experiment.'
        AND
        (v_post->>'version')::integer = 3
    );

    PERFORM pg_temp.ok(
        'Published edit records edited timestamp',
        v_post->>'edited_at' IS NOT NULL
    );

    PERFORM pg_temp.ok(
        'Editing preserves publication timestamp',
        (v_post->>'published_at')::timestamptz =
            v_original_publication
    );

    v_post := public.set_studio_post_status(
        v_id,
        3,
        'archived'
    );

    PERFORM pg_temp.ok(
        'Archived post disappears from visitor retrieval',
        public.get_studio_post(v_id) IS NULL
    );

    PERFORM pg_temp.expect_error(
        'Archived post cannot publish directly',
        format(
            'SELECT public.set_studio_post_status(%L::uuid,4,%L)',
            v_id,
            'published'
        ),
        '22023'
    );

    v_post := public.set_studio_post_status(
        v_id,
        4,
        'draft'
    );

    PERFORM pg_temp.ok(
        'Archived post restored as draft',
        v_post->>'status' = 'draft'
    );

    PERFORM pg_temp.ok(
        'Restored draft remains hidden',
        public.get_studio_post(v_id) IS NULL
    );

    v_post := public.set_studio_post_status(
        v_id,
        5,
        'published'
    );

    PERFORM pg_temp.ok(
        'Restored post can be republished',
        v_post->>'status' = 'published'
    );

    PERFORM pg_temp.ok(
        'Republishing preserves original timestamp',
        (v_post->>'published_at')::timestamptz =
            v_original_publication
    );

END;
$test$;

SELECT pg_temp.expect_error(
    'Restricted post cannot be edited',
    format(
        'SELECT public.save_studio_post(
            p_body => %L,
            p_post_id => %L::uuid,
            p_expected_version => 2
        )',
        'Attempt to bypass moderation',
        (SELECT value FROM sg_state
         WHERE key = 'studio_restricted')
    ),
    '22023'
);

RESET ROLE;

-- =====================================================
-- DISCONNECTION AND BLOCKING
-- =====================================================

\echo
\echo === RELATIONSHIP REVOCATION ===

SELECT pg_temp.use_actor('bob');

SET LOCAL ROLE authenticated;

SELECT public.manage_identity_connection(
    (SELECT value::uuid FROM sg_state
     WHERE key = 'studio_connection'),
    2,
    'disconnect'
);

SELECT pg_temp.ok(
    'Disconnect removes connections-only content access',
    public.get_studio_post(
        (SELECT value::uuid FROM sg_state
         WHERE key = 'studio_connections')
    ) IS NULL
);

SELECT pg_temp.ok(
    'Disconnected follower retains public access',
    public.get_studio_post(
        (SELECT value::uuid FROM sg_state
         WHERE key = 'studio_public')
    ) IS NOT NULL
);

RESET ROLE;

SELECT pg_temp.use_actor('alice');

SET LOCAL ROLE authenticated;

SELECT public.set_identity_block(
    (SELECT identity_id FROM sg_actors
     WHERE actor = 'bob'),
    true
);

RESET ROLE;

SELECT pg_temp.use_actor('bob');

SET LOCAL ROLE authenticated;

SELECT pg_temp.ok(
    'Blocked account cannot retrieve public post',
    public.get_studio_post(
        (SELECT value::uuid FROM sg_state
         WHERE key = 'studio_public')
    ) IS NULL
);

SELECT pg_temp.ok(
    'Blocked account cannot retrieve profile Studio',
    public.get_profile_studio(
        (SELECT handle FROM sg_actors
         WHERE actor = 'alice')
    ) = '[]'::jsonb
);

RESET ROLE;

SELECT pg_temp.use_actor('alice');

SET LOCAL ROLE authenticated;

SELECT public.set_identity_block(
    (SELECT identity_id FROM sg_actors
     WHERE actor = 'bob'),
    false
);

RESET ROLE;

SELECT pg_temp.use_actor('bob');

SET LOCAL ROLE authenticated;

SELECT pg_temp.ok(
    'Unblock restores eligible public content',
    public.get_studio_post(
        (SELECT value::uuid FROM sg_state
         WHERE key = 'studio_public')
    ) IS NOT NULL
);

SELECT pg_temp.ok(
    'Unblock does not restore connections-only access',
    public.get_studio_post(
        (SELECT value::uuid FROM sg_state
         WHERE key = 'studio_connections')
    ) IS NULL
);

RESET ROLE;

-- =====================================================
-- PARENT IDENTITY PRIVACY
-- =====================================================

\echo
\echo === PROFESSIONAL IDENTITY PRIVACY ===

UPDATE public.identities
SET audience = 'private'
WHERE id = (
    SELECT identity_id FROM sg_actors
    WHERE actor = 'alice'
);

SELECT pg_temp.use_actor('bob');

SET LOCAL ROLE authenticated;

SELECT pg_temp.ok(
    'Private parent identity hides published posts',
    public.get_studio_post(
        (SELECT value::uuid FROM sg_state
         WHERE key = 'studio_public')
    ) IS NULL
);

RESET ROLE;

SELECT pg_temp.use_actor('alice');

SET LOCAL ROLE authenticated;

SELECT pg_temp.ok(
    'Owner retains access through Studio workspace',
    jsonb_array_length(
        public.get_my_studio_posts()
    ) = 6
);

SELECT pg_temp.expect_error(
    'Private identity cannot publish Studio content',
    format(
        'SELECT public.set_studio_post_status(
            %L::uuid,1,%L
        )',
        (SELECT value FROM sg_state
         WHERE key = 'studio_draft'),
        'published'
    ),
    '42501'
);

RESET ROLE;

UPDATE public.identities
SET audience = 'public'
WHERE id = (
    SELECT identity_id FROM sg_actors
    WHERE actor = 'alice'
);

-- =====================================================
-- ACCOUNT ELIGIBILITY
-- =====================================================

\echo
\echo === ACCOUNT ELIGIBILITY ===

UPDATE public.users
SET status = 'suspended'
WHERE id = (
    SELECT user_id FROM sg_actors
    WHERE actor = 'bob'
);

SELECT pg_temp.use_actor('bob');

SET LOCAL ROLE authenticated;

SELECT pg_temp.ok(
    'Suspended viewer cannot consume Studio posts',
    public.get_studio_post(
        (SELECT value::uuid FROM sg_state
         WHERE key = 'studio_public')
    ) IS NULL
);

SELECT pg_temp.expect_error(
    'Suspended account cannot create posts',
    'SELECT public.save_studio_post(''Suspended actor'')',
    '42501'
);

SELECT pg_temp.expect_error(
    'Suspended account cannot retrieve owner workspace',
    'SELECT public.get_my_studio_posts()',
    '42501'
);

RESET ROLE;

UPDATE public.users
SET status = 'suspended'
WHERE id = (
    SELECT user_id FROM sg_actors
    WHERE actor = 'alice'
);

SELECT pg_temp.use_actor('charlie');

SET LOCAL ROLE authenticated;

SELECT pg_temp.ok(
    'Suspended author content is unavailable',
    public.get_studio_post(
        (SELECT value::uuid FROM sg_state
         WHERE key = 'studio_public')
    ) IS NULL
);

SELECT pg_temp.ok(
    'Suspended author Studio is unavailable',
    public.get_profile_studio(
        (SELECT handle FROM sg_actors
         WHERE actor = 'alice')
    ) = '[]'::jsonb
);

RESET ROLE;

-- =====================================================
-- DIRECT TABLE ACCESS
-- =====================================================

\echo
\echo === DIRECT TABLE SECURITY ===

SELECT pg_temp.use_actor('charlie');

SET LOCAL ROLE authenticated;

SELECT pg_temp.expect_error(
    'Direct Studio table reads prohibited',
    'SELECT * FROM public.studio_posts',
    '42501'
);

SELECT pg_temp.expect_error(
    'Direct Studio table updates prohibited',
    'UPDATE public.studio_posts SET body = ''Unauthorized''',
    '42501'
);

RESET ROLE;

-- =====================================================
-- FINAL RESULTS
-- =====================================================

\echo
\echo === STUDIO FUNCTIONAL INTEGRATION RESULTS ===

SELECT
    count(*) AS total_tests,
    count(*) FILTER (WHERE passed) AS passed,
    count(*) FILTER (WHERE NOT passed) AS failed
FROM sg_results;

ROLLBACK;

\echo STUDIO FUNCTIONAL INTEGRATION TESTS PASSED
\echo TEST FIXTURES ROLLED BACK
