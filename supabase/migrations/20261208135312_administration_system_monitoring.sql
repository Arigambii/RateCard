BEGIN;

-- =====================================================
-- DATABASE OPERATIONAL HEALTH
-- =====================================================

CREATE FUNCTION public.admin_get_database_health()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE
    v_connections jsonb;
    v_tables jsonb;
    v_database_stats jsonb;
    v_max_connections integer;

BEGIN

    PERFORM admin.require_permission(
        'diagnostics.read'
    );

    v_max_connections :=
        current_setting('max_connections')::integer;

    SELECT jsonb_build_object(

        'database_client_connections',

            COUNT(*) FILTER (
                WHERE backend_type = 'client backend'
                  AND datname = current_database()
            ),

        'instance_client_connections',

            COUNT(*) FILTER (
                WHERE backend_type = 'client backend'
            ),

        'active',

            COUNT(*) FILTER (
                WHERE backend_type = 'client backend'
                  AND datname = current_database()
                  AND state = 'active'
            ),

        'idle',

            COUNT(*) FILTER (
                WHERE backend_type = 'client backend'
                  AND datname = current_database()
                  AND state = 'idle'
            ),

        'idle_in_transaction',

            COUNT(*) FILTER (
                WHERE backend_type = 'client backend'
                  AND datname = current_database()
                  AND state IN (
                      'idle in transaction',
                      'idle in transaction (aborted)'
                  )
            ),

        'waiting',

            COUNT(*) FILTER (
                WHERE backend_type = 'client backend'
                  AND datname = current_database()
                  AND state = 'active'
                  AND wait_event IS NOT NULL
            ),

        'max_connections', v_max_connections,

        'connection_utilization_percent',

            round(

                100.0 *

                COUNT(*) FILTER (
                    WHERE backend_type = 'client backend'
                )

                / NULLIF(v_max_connections, 0),

                2

            )

    )

    INTO v_connections

    FROM pg_catalog.pg_stat_activity;

    SELECT coalesce(

        jsonb_agg(
            to_jsonb(t)
            ORDER BY total_bytes DESC, table_name
        ),

        '[]'::jsonb

    )

    INTO v_tables

    FROM (

        SELECT

            n.nspname AS schema_name,

            c.relname AS table_name,

            pg_catalog.pg_relation_size(
                c.oid::regclass
            ) AS relation_bytes,

            pg_catalog.pg_indexes_size(
                c.oid::regclass
            ) AS index_bytes,

            pg_catalog.pg_total_relation_size(
                c.oid::regclass
            ) AS total_bytes,

            greatest(
                0,
                coalesce(s.n_live_tup, 0)
            ) AS estimated_live_rows,

            greatest(
                0,
                coalesce(s.n_dead_tup, 0)
            ) AS estimated_dead_rows,

            s.last_autovacuum,

            s.last_autoanalyze

        FROM pg_catalog.pg_class c

        JOIN pg_catalog.pg_namespace n
            ON n.oid = c.relnamespace

        LEFT JOIN pg_catalog.pg_stat_user_tables s
            ON s.relid = c.oid

        WHERE n.nspname IN ('public', 'admin')
          AND c.relkind = 'r'

        ORDER BY total_bytes DESC, table_name

        LIMIT 50

    ) t;

    SELECT jsonb_build_object(

        'committed_transactions', xact_commit,

        'rolled_back_transactions', xact_rollback,

        'blocks_read', blks_read,

        'blocks_hit', blks_hit,

        'cache_hit_percent',

            round(
                100.0 * blks_hit /
                NULLIF(blks_hit + blks_read, 0),
                2
            ),

        'temporary_files', temp_files,

        'temporary_bytes', temp_bytes,

        'deadlocks', deadlocks,

        'statistics_reset_at', stats_reset

    )

    INTO v_database_stats

    FROM pg_catalog.pg_stat_database

    WHERE datname = current_database();

    RETURN jsonb_build_object(

        'generated_at', clock_timestamp(),

        'status', 'reachable',

        'database_name', current_database(),

        'server_version',
            current_setting('server_version'),

        'server_started_at',
            pg_catalog.pg_postmaster_start_time(),

        'uptime_seconds',

            floor(
                extract(
                    epoch FROM (
                        clock_timestamp() -
                        pg_catalog.pg_postmaster_start_time()
                    )
                )
            ),

        'database_size_bytes',

            pg_catalog.pg_database_size(
                current_database()
            ),

        'connections', v_connections,

        'statistics', v_database_stats,

        'tables', v_tables

    );

END;

$function$;

-- =====================================================
-- MIGRATION INVENTORY
-- =====================================================

CREATE FUNCTION public.admin_get_migration_health()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE
    v_count bigint;
    v_latest text;
    v_versions jsonb;

BEGIN

    PERFORM admin.require_permission(
        'diagnostics.read'
    );

    IF to_regclass(
        'supabase_migrations.schema_migrations'
    ) IS NULL THEN

        RETURN jsonb_build_object(

            'generated_at', now(),

            'status', 'unknown',

            'applied_count', NULL,

            'latest_version', NULL,

            'versions', '[]'::jsonb

        );

    END IF;

    SELECT
        COUNT(*),
        MAX(version)

    INTO
        v_count,
        v_latest

    FROM supabase_migrations.schema_migrations;

    SELECT coalesce(

        jsonb_agg(
            version
            ORDER BY version DESC
        ),

        '[]'::jsonb

    )

    INTO v_versions

    FROM (

        SELECT version

        FROM supabase_migrations.schema_migrations

        ORDER BY version DESC

        LIMIT 100

    ) recent;

    RETURN jsonb_build_object(

        'generated_at', now(),

        'status', 'readable',

        'applied_count', v_count,

        'latest_version', v_latest,

        'versions', v_versions,

        'returned_version_limit', 100

    );

END;

$function$;

-- =====================================================
-- SECURITY CONFIGURATION HEALTH
-- =====================================================

CREATE FUNCTION public.admin_get_security_health()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE
    v_rls jsonb;
    v_buckets jsonb;
    v_admin_integrity jsonb;
    v_direct_grants jsonb;

BEGIN

    PERFORM admin.require_permission(
        'diagnostics.read'
    );

    SELECT jsonb_build_object(

        'total_tables', COUNT(*),

        'rls_enabled',

            COUNT(*) FILTER (
                WHERE c.relrowsecurity
            ),

        'rls_disabled',

            COUNT(*) FILTER (
                WHERE NOT c.relrowsecurity
            ),

        'unprotected_tables',

            coalesce(

                jsonb_agg(

                    jsonb_build_object(
                        'schema', n.nspname,
                        'table', c.relname
                    )

                    ORDER BY n.nspname, c.relname

                ) FILTER (
                    WHERE NOT c.relrowsecurity
                ),

                '[]'::jsonb

            )

    )

    INTO v_rls

    FROM pg_catalog.pg_class c

    JOIN pg_catalog.pg_namespace n
        ON n.oid = c.relnamespace

    WHERE n.nspname IN ('public', 'admin')
      AND c.relkind IN ('r', 'p');

    SELECT coalesce(

        jsonb_agg(

            jsonb_build_object(

                'bucket', catalogue.bucket,

                'exists', b.id IS NOT NULL,

                'private', NOT b.public,

                'file_size_limit',
                    b.file_size_limit,

                'allowed_mime_types',
                    b.allowed_mime_types

            )

            ORDER BY catalogue.bucket

        ),

        '[]'::jsonb

    )

    INTO v_buckets

    FROM (

        VALUES
            ('identity-media'::text),
            ('portfolio-media'::text)

    ) catalogue(bucket)

    LEFT JOIN storage.buckets b
        ON b.id = catalogue.bucket;

    SELECT jsonb_build_object(

        'system_roles',

            (
                SELECT COUNT(*)
                FROM admin.roles
                WHERE is_system
            ),

        'defined_permissions',

            (
                SELECT COUNT(*)
                FROM admin.permissions
            ),

        'eligible_permanent_super_admins',

            COUNT(*) FILTER (

                WHERE r.code = 'super_admin'
                  AND u.status = 'active'
                  AND ur.expires_at IS NULL

            ),

        'expired_assignments',

            COUNT(*) FILTER (

                WHERE ur.expires_at IS NOT NULL
                  AND ur.expires_at <= now()

            ),

        'restricted_accounts_with_assignments',

            COUNT(DISTINCT u.id) FILTER (

                WHERE u.status <> 'active'

            )

    )

    INTO v_admin_integrity

    FROM admin.user_roles ur

    JOIN admin.roles r
        ON r.id = ur.role_id

    JOIN public.users u
        ON u.id = ur.user_id;

    -- Detect effective client privileges on protected
    -- administrative tables and views, including
    -- privileges inherited through PUBLIC or roles.

    SELECT coalesce(

        jsonb_agg(
            to_jsonb(g)
            ORDER BY role_name, object_name, privilege
        ),

        '[]'::jsonb

    )

    INTO v_direct_grants

    FROM (

        SELECT

            c.relname AS object_name,

            roles.role_name,

            privileges.privilege

        FROM pg_catalog.pg_class c

        JOIN pg_catalog.pg_namespace n
            ON n.oid = c.relnamespace

        CROSS JOIN (

            VALUES
                ('anon'::text),
                ('authenticated'::text)

        ) roles(role_name)

        CROSS JOIN (

            VALUES
                ('SELECT'::text),
                ('INSERT'::text),
                ('UPDATE'::text),
                ('DELETE'::text),
                ('TRUNCATE'::text),
                ('REFERENCES'::text),
                ('TRIGGER'::text)

        ) privileges(privilege)

        WHERE n.nspname = 'admin'

          AND c.relkind IN ('r', 'p', 'v', 'm', 'f')

          AND pg_catalog.has_table_privilege(

              roles.role_name,

              c.oid,

              privileges.privilege

          )

    ) g;

    RETURN jsonb_build_object(

        'generated_at', now(),

        'rls', v_rls,

        'storage_buckets', v_buckets,

        'administration', v_admin_integrity,

        'administrative_client_table_privileges',
            v_direct_grants,

        'administrative_schema_access',

            jsonb_build_object(

                'anonymous',

                    pg_catalog.has_schema_privilege(
                        'anon',
                        'admin',
                        'USAGE'
                    ),

                'authenticated',

                    pg_catalog.has_schema_privilege(
                        'authenticated',
                        'admin',
                        'USAGE'
                    )

            )

    );

END;

$function$;

-- =====================================================
-- RPC EXECUTION PRIVILEGES
-- =====================================================

REVOKE ALL ON FUNCTION
    public.admin_get_database_health()
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION
    public.admin_get_migration_health()
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION
    public.admin_get_security_health()
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION
    public.admin_get_database_health()
TO authenticated;

GRANT EXECUTE ON FUNCTION
    public.admin_get_migration_health()
TO authenticated;

GRANT EXECUTE ON FUNCTION
    public.admin_get_security_health()
TO authenticated;

COMMIT;