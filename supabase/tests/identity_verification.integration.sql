\set ON_ERROR_STOP on

BEGIN;

SELECT set_config(
    'ratecard_test.verification_table_oid',
    'admin.identity_verifications'::regclass::oid::text,
    true
);


-- =====================================================
-- ISOLATED VERIFICATION TEST FIXTURES
-- =====================================================

CREATE TEMP TABLE verification_test_actors (
    actor text PRIMARY KEY,
    auth_id uuid NOT NULL DEFAULT gen_random_uuid()
);

INSERT INTO verification_test_actors (actor)
VALUES
    ('creator'),
    ('moderator'),
    ('platform_admin'),
    ('super_admin'),
    ('support_admin');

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
    'verification-test-' || auth_id || '@example.invalid',
    now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{}'::jsonb,
    now(),
    now()
FROM verification_test_actors;

INSERT INTO public.users (
    auth_subject,
    status
)
SELECT auth_id, 'active'
FROM verification_test_actors
ON CONFLICT (auth_subject) DO NOTHING;

INSERT INTO admin.user_roles (
    user_id,
    role_id
)
SELECT u.id, r.id
FROM verification_test_actors t
JOIN public.users u
    ON u.auth_subject = t.auth_id
JOIN admin.roles r
    ON r.code = t.actor
WHERE t.actor <> 'creator';

CREATE TEMP TABLE verification_test_identity (
    identity_id uuid PRIMARY KEY
);

WITH created AS (
    INSERT INTO public.identities (
        kind,
        handle,
        display_name,
        status,
        audience
    )
    VALUES (
        'individual',
        'vt_' || left(
            replace(gen_random_uuid()::text, '-', ''),
            24
        ),
        'Verification Integration Test',
        'published',
        'public'
    )
    RETURNING id
)
INSERT INTO verification_test_identity
SELECT id FROM created;

INSERT INTO public.individual_profiles (
    identity_id,
    user_id
)
SELECT i.identity_id, u.id
FROM verification_test_identity i
CROSS JOIN verification_test_actors t
JOIN public.users u
    ON u.auth_subject = t.auth_id
WHERE t.actor = 'creator';

GRANT SELECT ON verification_test_actors
TO authenticated, anon;

GRANT SELECT ON verification_test_identity
TO authenticated, anon;

CREATE TEMP TABLE verification_test_results (
    test_name text,
    passed boolean,
    details text
);

GRANT INSERT, SELECT ON verification_test_results
TO authenticated, anon;

-- =====================================================
-- TEST HELPER: SIMULATE AUTHENTICATED JWT CONTEXT
-- =====================================================

CREATE FUNCTION pg_temp.set_test_actor(
    p_actor text,
    p_aal text DEFAULT 'aal2'
)
RETURNS void
LANGUAGE plpgsql
AS $test$
DECLARE
    v_subject uuid;
BEGIN

    SELECT auth_id
    INTO STRICT v_subject
    FROM pg_temp.verification_test_actors
    WHERE actor = p_actor;

    PERFORM set_config(
        'request.jwt.claim.sub',
        v_subject::text,
        true
    );

    PERFORM set_config(
        'request.jwt.claims',
        jsonb_build_object(
            'sub', v_subject,
            'role', 'authenticated',
            'aal', p_aal
        )::text,
        true
    );

END;
$test$;

-- =====================================================
-- TEST HELPER: VERIFY MUTATION RESULTS
-- =====================================================

CREATE FUNCTION pg_temp.test_change(
    p_name text,
    p_version integer,
    p_tier public.verification_tier,
    p_reason text,
    p_expected_error text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
AS $test$
DECLARE
    v_result jsonb;
    v_state text;
    v_message text;
BEGIN

    BEGIN

        SELECT public.admin_set_identity_verification(
            (
                SELECT identity_id
                FROM pg_temp.verification_test_identity
            ),
            p_version,
            p_tier,
            p_reason
        )
        INTO v_result;

    EXCEPTION WHEN OTHERS THEN

        GET STACKED DIAGNOSTICS
            v_state = RETURNED_SQLSTATE,
            v_message = MESSAGE_TEXT;

    END;

    IF p_expected_error IS NULL THEN

        INSERT INTO pg_temp.verification_test_results
        VALUES (
            p_name,
            v_state IS NULL
                AND coalesce(v_result->>'tier', '') = p_tier::text,
            coalesce(v_message, v_result::text)
        );

    ELSE

        INSERT INTO pg_temp.verification_test_results
        VALUES (
            p_name,
            coalesce(v_state = p_expected_error, false),
            coalesce(v_state || ': ' || v_message, 'Unexpected success')
        );

    END IF;

END;
$test$;

CREATE FUNCTION pg_temp.assert_result(
    p_name text,
    p_passed boolean,
    p_details text DEFAULT NULL
)
RETURNS void
LANGUAGE sql
AS $test$

    INSERT INTO pg_temp.verification_test_results
    VALUES (
        p_name,
        coalesce(p_passed, false),
        p_details
    );

$test$;

-- =====================================================
-- 1. ANONYMOUS ACCESS
-- =====================================================

SET LOCAL ROLE anon;

SELECT set_config('request.jwt.claim.sub', '', true);

SELECT set_config(
    'request.jwt.claims',
    '{"role":"anon"}',
    true
);

SELECT pg_temp.test_change(
    '01 - Anonymous verification denied',
    0, 'blue', 'Unauthorized test request',
    '42501'
);

SELECT pg_temp.assert_result(
    '02 - Public profile defaults to unverified',
    (
        SELECT tier = 'none' AND NOT is_verified
        FROM public.get_public_identity_verification(
            (
                SELECT identity_id
                FROM pg_temp.verification_test_identity
            )
        )
    )
);

RESET ROLE;

-- =====================================================
-- 2. ORDINARY USER
-- =====================================================

SET LOCAL ROLE authenticated;

SELECT pg_temp.set_test_actor('creator');

SELECT pg_temp.test_change(
    '03 - Creator self-verification denied',
    0, 'blue', 'Unauthorized self-verification',
    '42501'
);

SELECT pg_temp.assert_result(
    '04 - Direct table update permission denied',
    NOT has_table_privilege(
        current_user,
        current_setting('ratecard_test.verification_table_oid')::oid,
        'UPDATE'
    )
);

SELECT pg_temp.assert_result(
    '05 - Direct table insert permission denied',
    NOT has_table_privilege(
        current_user,
        current_setting('ratecard_test.verification_table_oid')::oid,
        'INSERT'
    )
);

SELECT pg_temp.assert_result(
    '06 - Direct table delete permission denied',
    NOT has_table_privilege(
        current_user,
        current_setting('ratecard_test.verification_table_oid')::oid,
        'DELETE'
    )
);

RESET ROLE;

-- =====================================================
-- 3. MFA ENFORCEMENT
-- =====================================================

SET LOCAL ROLE authenticated;

SELECT pg_temp.set_test_actor('super_admin', 'aal1');

SELECT pg_temp.test_change(
    '07 - Super Admin without MFA denied',
    0, 'platinum', 'Missing MFA authorization',
    '42501'
);

RESET ROLE;

-- =====================================================
-- 4. MODERATOR
-- =====================================================

SET LOCAL ROLE authenticated;

SELECT pg_temp.set_test_actor('moderator');

SELECT pg_temp.test_change(
    '08 - Moderator cannot grant Gold',
    0, 'gold', 'Unauthorized Gold assignment',
    '42501'
);

SELECT pg_temp.test_change(
    '09 - Moderator cannot grant Platinum',
    0, 'platinum', 'Unauthorized Platinum assignment',
    '42501'
);

SELECT pg_temp.test_change(
    '10 - Moderator grants Blue',
    0, 'blue', 'Standard creator identity verified'
);

RESET ROLE;

-- =====================================================
-- 5. PUBLIC BLUE BADGE
-- =====================================================

SET LOCAL ROLE anon;

SELECT set_config('request.jwt.claim.sub', '', true);

SELECT set_config(
    'request.jwt.claims',
    '{"role":"anon"}',
    true
);

SELECT pg_temp.assert_result(
    '11 - Anonymous visitor sees Blue badge',
    (
        SELECT tier = 'blue' AND is_verified
        FROM public.get_public_identity_verification(
            (
                SELECT identity_id
                FROM pg_temp.verification_test_identity
            )
        )
    )
);

RESET ROLE;

-- =====================================================
-- 6. PLATFORM ADMINISTRATOR
-- =====================================================

SET LOCAL ROLE authenticated;

SELECT pg_temp.set_test_actor('platform_admin');

SELECT pg_temp.test_change(
    '12 - Platform Admin cannot grant Platinum',
    1, 'platinum', 'Unauthorized Platinum assignment',
    '42501'
);

SELECT pg_temp.test_change(
    '13 - Platform Admin promotes Blue to Gold',
    1, 'gold', 'Distinguished creator approved'
);

RESET ROLE;

-- =====================================================
-- 7. GOLD BADGE PROTECTION
-- =====================================================

SET LOCAL ROLE authenticated;

SELECT pg_temp.set_test_actor('moderator');

SELECT pg_temp.test_change(
    '14 - Moderator cannot downgrade Gold',
    2, 'blue', 'Unauthorized Gold downgrade',
    '42501'
);

SELECT pg_temp.test_change(
    '15 - Moderator cannot revoke Gold',
    2, 'none', 'Unauthorized Gold revocation',
    '42501'
);

RESET ROLE;

-- =====================================================
-- 8. SUPER ADMINISTRATOR
-- =====================================================

SET LOCAL ROLE authenticated;

SELECT pg_temp.set_test_actor('super_admin');

SELECT pg_temp.test_change(
    '16 - Missing administrative reason rejected',
    2, 'platinum', '',
    '22023'
);

SELECT pg_temp.test_change(
    '17 - Stale version rejected',
    1, 'platinum', 'Stale verification update',
    '40001'
);

SELECT pg_temp.test_change(
    '18 - Super Admin promotes Gold to Platinum',
    2, 'platinum', 'Elite creator verification approved'
);

SELECT pg_temp.assert_result(
    '19 - Administrative status reports Platinum',
    (
        SELECT (
            public.admin_get_identity_verification(
                (
                    SELECT identity_id
                    FROM pg_temp.verification_test_identity
                )
            )->>'tier'
        ) = 'platinum'
    )
);

RESET ROLE;

-- =====================================================
-- 9. PLATINUM BADGE PROTECTION
-- =====================================================

SET LOCAL ROLE authenticated;

SELECT pg_temp.set_test_actor('platform_admin');

SELECT pg_temp.test_change(
    '20 - Platform Admin cannot revoke Platinum',
    3, 'none', 'Unauthorized Platinum revocation',
    '42501'
);

SELECT pg_temp.test_change(
    '21 - Platform Admin cannot downgrade Platinum',
    3, 'gold', 'Unauthorized Platinum downgrade',
    '42501'
);

RESET ROLE;

-- =====================================================
-- 10. READ-ONLY ADMINISTRATOR
-- =====================================================

SET LOCAL ROLE authenticated;

SELECT pg_temp.set_test_actor('support_admin');

SELECT pg_temp.assert_result(
    '22 - Support Admin can inspect verification',
    (
        SELECT (
            public.admin_get_identity_verification(
                (
                    SELECT identity_id
                    FROM pg_temp.verification_test_identity
                )
            )->>'tier'
        ) = 'platinum'
    )
);

SELECT pg_temp.test_change(
    '23 - Support Admin cannot modify verification',
    3, 'none', 'Unauthorized support administrator change',
    '42501'
);

RESET ROLE;

-- =====================================================
-- 11. PUBLIC PROFILE VISIBILITY
-- =====================================================

UPDATE public.identities
SET audience = 'private'
WHERE id = (
    SELECT identity_id
    FROM pg_temp.verification_test_identity
);

SET LOCAL ROLE anon;

SELECT set_config('request.jwt.claim.sub', '', true);

SELECT set_config(
    'request.jwt.claims',
    '{"role":"anon"}',
    true
);

SELECT pg_temp.assert_result(
    '24 - Private profile does not expose badge',
    NOT EXISTS (
        SELECT 1
        FROM public.get_public_identity_verification(
            (
                SELECT identity_id
                FROM pg_temp.verification_test_identity
            )
        )
    )
);

RESET ROLE;

UPDATE public.identities
SET audience = 'public'
WHERE id = (
    SELECT identity_id
    FROM pg_temp.verification_test_identity
);

UPDATE public.users
SET status = 'suspended'
WHERE auth_subject = (
    SELECT auth_id
    FROM pg_temp.verification_test_actors
    WHERE actor = 'creator'
);

SET LOCAL ROLE anon;

SELECT pg_temp.assert_result(
    '25 - Suspended creator does not expose badge',
    NOT EXISTS (
        SELECT 1
        FROM public.get_public_identity_verification(
            (
                SELECT identity_id
                FROM pg_temp.verification_test_identity
            )
        )
    )
);

RESET ROLE;

UPDATE public.users
SET status = 'active'
WHERE auth_subject = (
    SELECT auth_id
    FROM pg_temp.verification_test_actors
    WHERE actor = 'creator'
);

-- =====================================================
-- 12. REVOCATION
-- =====================================================

SET LOCAL ROLE authenticated;

SELECT pg_temp.set_test_actor('super_admin');

SELECT pg_temp.test_change(
    '26 - Super Admin revokes Platinum',
    3, 'none', 'Verification revoked during integration test'
);

RESET ROLE;

SET LOCAL ROLE anon;

SELECT set_config('request.jwt.claim.sub', '', true);

SELECT set_config(
    'request.jwt.claims',
    '{"role":"anon"}',
    true
);

SELECT pg_temp.assert_result(
    '27 - Revoked badge no longer verified',
    (
        SELECT tier = 'none' AND NOT is_verified
        FROM public.get_public_identity_verification(
            (
                SELECT identity_id
                FROM pg_temp.verification_test_identity
            )
        )
    )
);

RESET ROLE;

-- =====================================================
-- 13. AUDIT INTEGRITY
-- =====================================================

SELECT pg_temp.assert_result(
    '28 - Exactly four successful changes audited',
    (
        SELECT count(*) = 4
        FROM admin.audit_logs
        WHERE action = 'verification.change'
          AND resource_type = 'identity'
          AND resource_id = (
              SELECT identity_id::text
              FROM pg_temp.verification_test_identity
          )
    )
);

SELECT pg_temp.assert_result(
    '29 - All changes contain actor and reason',
    (
        SELECT
            count(*) = 4
            AND bool_and(actor_user_id IS NOT NULL)
            AND bool_and(actor_auth_subject IS NOT NULL)
            AND bool_and(char_length(reason) >= 10)
        FROM admin.audit_logs
        WHERE action = 'verification.change'
          AND resource_type = 'identity'
          AND resource_id = (
              SELECT identity_id::text
              FROM pg_temp.verification_test_identity
          )
    )
);

SELECT pg_temp.assert_result(
    '30 - Revocation retains verification version',
    (
        SELECT tier = 'none' AND version = 4
        FROM admin.identity_verifications
        WHERE identity_id = (
            SELECT identity_id
            FROM pg_temp.verification_test_identity
        )
    )
);

-- =====================================================
-- 14. FINAL RESULTS
-- =====================================================

SELECT
    CASE WHEN passed THEN 'PASS' ELSE 'FAIL' END AS result,
    test_name
FROM verification_test_results
ORDER BY test_name;

SELECT
    test_name,
    details
FROM verification_test_results
WHERE NOT passed
ORDER BY test_name;

SELECT
    count(*) AS total_tests,
    count(*) FILTER (WHERE passed) AS passed,
    count(*) FILTER (WHERE NOT passed) AS failed
FROM verification_test_results;

DO $test$
BEGIN

    IF (
        SELECT count(*)
        FROM pg_temp.verification_test_results
    ) <> 30 THEN

        RAISE EXCEPTION 'Unexpected test count.';

    END IF;

    IF EXISTS (
        SELECT 1
        FROM pg_temp.verification_test_results
        WHERE NOT passed
    ) THEN

        RAISE EXCEPTION 'Verification integration tests failed.';

    END IF;

END;
$test$;

ROLLBACK;

\echo 'ALL 30 VERIFICATION SECURITY TESTS PASSED'
\echo 'ALL TEST DATA ROLLED BACK'
