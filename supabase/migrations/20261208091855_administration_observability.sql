BEGIN;

-- =====================================================
-- ADMINISTRATIVE PLATFORM OVERVIEW
-- =====================================================

CREATE FUNCTION public.admin_get_overview()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

BEGIN

    PERFORM admin.require_permission('dashboard.read');

    RETURN jsonb_build_object(

        'generated_at', now(),

        'accounts', jsonb_build_object(
            'total', (
                SELECT COUNT(*) FROM public.users
            ),
            'active', (
                SELECT COUNT(*) FROM public.users
                WHERE status = 'active'
            ),
            'suspended', (
                SELECT COUNT(*) FROM public.users
                WHERE status = 'suspended'
            ),
            'deactivated', (
                SELECT COUNT(*) FROM public.users
                WHERE status = 'deactivated'
            ),
            'registered_today', (
                SELECT COUNT(*) FROM public.users
                WHERE created_at >=
                    date_trunc('day', now() AT TIME ZONE 'UTC')
                    AT TIME ZONE 'UTC'
            ),
            'registered_last_7_days', (
                SELECT COUNT(*) FROM public.users
                WHERE created_at >= now() - interval '7 days'
            ),
            'registered_last_30_days', (
                SELECT COUNT(*) FROM public.users
                WHERE created_at >= now() - interval '30 days'
            )
        ),

        'identities', jsonb_build_object(
            'total', (
                SELECT COUNT(*) FROM public.identities
            ),
            'individual_profiles', (
                SELECT COUNT(*) FROM public.individual_profiles
            ),
            'organisations', (
                SELECT COUNT(*) FROM public.organisations
            ),
            'published', (
                SELECT COUNT(*) FROM public.identities
                WHERE status = 'published'
            ),
            'draft', (
                SELECT COUNT(*) FROM public.identities
                WHERE status = 'draft'
            ),
            'archived', (
                SELECT COUNT(*) FROM public.identities
                WHERE status = 'archived'
            )
        ),

        'portfolio', jsonb_build_object(
            'total', (
                SELECT COUNT(*) FROM public.portfolio_projects
            ),
            'published', (
                SELECT COUNT(*) FROM public.portfolio_projects
                WHERE status = 'published'
            ),
            'draft', (
                SELECT COUNT(*) FROM public.portfolio_projects
                WHERE status = 'draft'
            ),
            'archived', (
                SELECT COUNT(*) FROM public.portfolio_projects
                WHERE status = 'archived'
            )
        ),

        'media', jsonb_build_object(
            'portfolio_media', (
                SELECT COUNT(*) FROM public.portfolio_media
            ),
            'identity_media', (
                SELECT COUNT(*) FROM public.identity_media
            ),
            'storage_objects', (
                SELECT COUNT(*) FROM storage.objects
                WHERE bucket_id IN (
                    'portfolio-media',
                    'identity-media'
                )
            )
        ),

        'registrations', (
            SELECT COALESCE(
                jsonb_agg(
                    jsonb_build_object(
                        'date', daily.day,
                        'count', daily.total
                    )
                    ORDER BY daily.day
                ),
                '[]'::jsonb
            )
            FROM (
                SELECT
                    days.day::date AS day,
                    COUNT(u.id) AS total
                FROM generate_series(
                    date_trunc('day', now() AT TIME ZONE 'UTC')
                        - interval '29 days',
                    date_trunc('day', now() AT TIME ZONE 'UTC'),
                    interval '1 day'
                ) AS days(day)
                LEFT JOIN public.users u
                    ON u.created_at >=
                        days.day AT TIME ZONE 'UTC'
                    AND u.created_at <
                        (days.day + interval '1 day')
                        AT TIME ZONE 'UTC'
                GROUP BY days.day
            ) AS daily
        )

    );

END;

$function$;

-- =====================================================
-- DATABASE INTEGRITY DIAGNOSTICS
-- =====================================================

CREATE FUNCTION public.admin_get_diagnostics()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE

    v_checks jsonb;

BEGIN

    PERFORM admin.require_permission('diagnostics.read');

    SELECT jsonb_agg(
        jsonb_build_object(
            'code', checks.code,
            'name', checks.name,
            'severity', checks.severity,
            'count', checks.issue_count,
            'status',
                CASE
                    WHEN checks.severity = 'info'
                        THEN 'informational'
                    WHEN checks.issue_count = 0
                        THEN 'passed'
                    WHEN checks.severity = 'critical'
                        THEN 'critical'
                    ELSE 'warning'
                END,
            'description', checks.description
        )
        ORDER BY checks.position
    )
    INTO v_checks

    FROM (

        SELECT
            1 AS position,
            'missing_application_users' AS code,
            'Missing application accounts' AS name,
            'critical' AS severity,
            COUNT(*) AS issue_count,
            'Authentication accounts without an application user record.'
                AS description
        FROM auth.users a
        LEFT JOIN public.users u
            ON u.auth_subject = a.id
        WHERE u.id IS NULL

        UNION ALL

        SELECT
            2,
            'orphaned_application_users',
            'Orphaned application accounts',
            'critical',
            COUNT(*),
            'Application accounts without a corresponding authentication identity.'
        FROM public.users u
        LEFT JOIN auth.users a
            ON a.id = u.auth_subject
        WHERE a.id IS NULL

        UNION ALL

        SELECT
            3,
            'accounts_without_profiles',
            'Accounts without creator profiles',
            'info',
            COUNT(*),
            'Accounts that have not created an individual profile. This may be normal during onboarding.'
        FROM public.users u
        LEFT JOIN public.individual_profiles p
            ON p.user_id = u.id
        WHERE p.identity_id IS NULL

        UNION ALL

        SELECT
            4,
            'individual_identities_without_profiles',
            'Individual identities without profiles',
            'critical',
            COUNT(*),
            'Individual identities without a corresponding profile record.'
        FROM public.identities i
        LEFT JOIN public.individual_profiles p
            ON p.identity_id = i.id
        WHERE i.kind = 'individual'
          AND p.identity_id IS NULL

        UNION ALL

        SELECT
            5,
            'organisation_identities_without_records',
            'Organisation identities without records',
            'critical',
            COUNT(*),
            'Organisation identities without a corresponding organisation record.'
        FROM public.identities i
        LEFT JOIN public.organisations o
            ON o.identity_id = i.id
        WHERE i.kind = 'organisation'
          AND o.identity_id IS NULL

        UNION ALL

        SELECT
            6,
            'incorrect_profile_identity_kind',
            'Incorrect profile identity types',
            'critical',
            COUNT(*),
            'Individual profiles linked to non-individual identities.'
        FROM public.individual_profiles p
        JOIN public.identities i
            ON i.id = p.identity_id
        WHERE i.kind <> 'individual'

        UNION ALL

        SELECT
            7,
            'incorrect_organisation_identity_kind',
            'Incorrect organisation identity types',
            'critical',
            COUNT(*),
            'Organisation records linked to non-organisation identities.'
        FROM public.organisations o
        JOIN public.identities i
            ON i.id = o.identity_id
        WHERE i.kind <> 'organisation'

        UNION ALL

        SELECT
            8,
            'missing_portfolio_storage_objects',
            'Missing portfolio storage objects',
            'critical',
            COUNT(*),
            'Portfolio media references without a matching storage object metadata record.'
        FROM public.portfolio_media m
        LEFT JOIN storage.objects s
            ON s.bucket_id = 'portfolio-media'
           AND s.name = m.storage_path
        WHERE s.id IS NULL

        UNION ALL

        SELECT
            9,
            'missing_identity_storage_objects',
            'Missing profile storage objects',
            'critical',
            COUNT(*),
            'Avatar or cover references without a matching storage object metadata record.'
        FROM public.identity_media m
        LEFT JOIN storage.objects s
            ON s.bucket_id = 'identity-media'
           AND s.name = m.storage_path
        WHERE s.id IS NULL

        UNION ALL

        SELECT
            10,
            'unreferenced_portfolio_storage_objects',
            'Unreferenced portfolio storage objects',
            'warning',
            COUNT(*),
            'Portfolio storage metadata older than 24 hours without a corresponding media record.'
        FROM storage.objects s
        LEFT JOIN public.portfolio_media m
            ON m.storage_path = s.name
        WHERE s.bucket_id = 'portfolio-media'
          AND m.id IS NULL
          AND s.created_at < now() - interval '24 hours'

        UNION ALL

        SELECT
            11,
            'unreferenced_identity_storage_objects',
            'Unreferenced profile storage objects',
            'warning',
            COUNT(*),
            'Profile storage metadata older than 24 hours without a corresponding media record.'
        FROM storage.objects s
        LEFT JOIN public.identity_media m
            ON m.storage_path = s.name
        WHERE s.bucket_id = 'identity-media'
          AND m.id IS NULL
          AND s.created_at < now() - interval '24 hours'

        UNION ALL

        SELECT
            12,
            'restricted_accounts_with_admin_roles',
            'Restricted administrator accounts',
            'info',
            COUNT(DISTINCT u.id),
            'Restricted accounts with retained role assignments. Eligibility enforcement should prevent administrative access.'
        FROM admin.user_roles ur
        JOIN public.users u
            ON u.id = ur.user_id
        WHERE u.status <> 'active'
          AND (
              ur.expires_at IS NULL
              OR ur.expires_at > now()
          )

        UNION ALL

        SELECT
            13,
            'expired_admin_assignments',
            'Expired administrative assignments',
            'info',
            COUNT(*),
            'Administrative assignments that have expired and no longer grant permissions.'
        FROM admin.user_roles
        WHERE expires_at <= now()

        UNION ALL

        SELECT
            14,
            'published_profiles_of_restricted_users',
            'Published profiles of restricted accounts',
            'warning',
            COUNT(*),
            'Published creator profiles belonging to restricted accounts. Public visibility policy requires review.'
        FROM public.individual_profiles p
        JOIN public.users u
            ON u.id = p.user_id
        JOIN public.identities i
            ON i.id = p.identity_id
        WHERE u.status <> 'active'
          AND i.status = 'published'

    ) AS checks;

    RETURN jsonb_build_object(
        'generated_at', now(),
        'checks', v_checks
    );

END;

$function$;

-- =====================================================
-- DATABASE HEALTH
-- =====================================================

CREATE FUNCTION public.admin_get_health()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

BEGIN

    PERFORM admin.require_permission('dashboard.read');

    RETURN jsonb_build_object(

        'generated_at', now(),

        'database', jsonb_build_object(
            'status', 'reachable',
            'name', current_database(),
            'server_version', current_setting('server_version')
        ),

        'authentication_metadata', jsonb_build_object(
            'status', 'readable',
            'accounts', (
                SELECT COUNT(*) FROM auth.users
            )
        ),

        'storage_metadata', jsonb_build_object(
            'status', 'readable',
            'configured_buckets', (
                SELECT COUNT(*) FROM storage.buckets
                WHERE id IN (
                    'identity-media',
                    'portfolio-media'
                )
            )
        ),

        'row_level_security', jsonb_build_object(
            'public_tables', (
                SELECT COUNT(*)
                FROM pg_catalog.pg_tables
                WHERE schemaname = 'public'
            ),
            'public_tables_protected', (
                SELECT COUNT(*)
                FROM pg_catalog.pg_tables
                WHERE schemaname = 'public'
                  AND rowsecurity
            ),
            'admin_tables', (
                SELECT COUNT(*)
                FROM pg_catalog.pg_tables
                WHERE schemaname = 'admin'
            ),
            'admin_tables_protected', (
                SELECT COUNT(*)
                FROM pg_catalog.pg_tables
                WHERE schemaname = 'admin'
                  AND rowsecurity
            )
        )

    );

END;

$function$;

-- =====================================================
-- RPC EXECUTION PERMISSIONS
-- =====================================================

REVOKE ALL ON FUNCTION public.admin_get_overview()
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_get_diagnostics()
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_get_health()
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.admin_get_overview()
TO authenticated;

GRANT EXECUTE ON FUNCTION public.admin_get_diagnostics()
TO authenticated;

GRANT EXECUTE ON FUNCTION public.admin_get_health()
TO authenticated;

COMMIT;