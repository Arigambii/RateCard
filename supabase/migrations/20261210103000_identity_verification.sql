BEGIN;

-- =====================================================
-- RATECARD: TIERED IDENTITY VERIFICATION
-- =====================================================

CREATE TYPE public.verification_tier AS ENUM (
    'none',
    'blue',
    'gold',
    'platinum'
);

-- =====================================================
-- 1. PROTECTED VERIFICATION RECORDS
-- =====================================================

CREATE TABLE admin.identity_verifications (
    identity_id uuid PRIMARY KEY
        REFERENCES public.identities(id)
        ON DELETE CASCADE,

    tier public.verification_tier NOT NULL,

    version integer NOT NULL DEFAULT 1
        CHECK (version >= 1),

    changed_by uuid NOT NULL,

    changed_at timestamptz NOT NULL
        DEFAULT clock_timestamp(),

    reason text NOT NULL,

    CONSTRAINT valid_verification_reason
        CHECK (
            char_length(btrim(reason))
            BETWEEN 10 AND 1000
        )
);

CREATE INDEX identity_verifications_tier_idx
ON admin.identity_verifications(tier, identity_id);

ALTER TABLE admin.identity_verifications
ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE admin.identity_verifications
FROM PUBLIC, anon, authenticated, service_role;

-- =====================================================
-- 2. VERIFICATION PERMISSIONS
-- =====================================================

INSERT INTO admin.permissions (code, description)
VALUES
    (
        'verification.read',
        'Inspect identity verification status and history'
    ),
    (
        'verification.blue',
        'Grant and revoke standard verification'
    ),
    (
        'verification.gold',
        'Grant and revoke distinguished verification'
    ),
    (
        'verification.platinum',
        'Grant and revoke elite verification'
    );

INSERT INTO admin.role_permissions (
    role_id,
    permission_id
)
SELECT r.id, p.id
FROM admin.roles r
CROSS JOIN admin.permissions p
WHERE
    (
        r.code = 'super_admin'
        AND p.code IN (
            'verification.read',
            'verification.blue',
            'verification.gold',
            'verification.platinum'
        )
    )
    OR
    (
        r.code = 'platform_admin'
        AND p.code IN (
            'verification.read',
            'verification.blue',
            'verification.gold'
        )
    )
    OR
    (
        r.code = 'moderator'
        AND p.code IN (
            'verification.read',
            'verification.blue'
        )
    )
    OR
    (
        r.code IN ('support_admin', 'auditor')
        AND p.code = 'verification.read'
    );

-- =====================================================
-- 3. INTERNAL TIER AUTHORIZATION
-- =====================================================

CREATE FUNCTION admin.can_manage_verification_tier(
    p_tier public.verification_tier
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

    SELECT CASE p_tier

        WHEN 'none' THEN
            admin.has_permission('verification.blue')
            OR admin.has_permission('verification.gold')
            OR admin.has_permission('verification.platinum')

        WHEN 'blue' THEN
            admin.has_permission('verification.blue')

        WHEN 'gold' THEN
            admin.has_permission('verification.gold')

        WHEN 'platinum' THEN
            admin.has_permission('verification.platinum')

        ELSE false

    END;

$function$;

REVOKE ALL ON FUNCTION
    admin.can_manage_verification_tier(
        public.verification_tier
    )
FROM PUBLIC, anon, authenticated, service_role;

-- =====================================================
-- 4. ADMINISTRATIVE VERIFICATION INSPECTION
-- =====================================================

CREATE FUNCTION public.admin_get_identity_verification(
    p_identity_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE
    v_identity public.identities%ROWTYPE;
    v_record admin.identity_verifications%ROWTYPE;
    v_history jsonb;
    v_tier public.verification_tier;

BEGIN

    PERFORM admin.require_permission('verification.read');

    SELECT *
    INTO v_identity
    FROM public.identities
    WHERE id = p_identity_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Identity not found.'
            USING ERRCODE = 'P0002';
    END IF;

    IF NOT admin.has_permission('audit.read') THEN

        IF v_identity.kind = 'individual' THEN
            PERFORM admin.require_permission('profiles.read');
        ELSE
            PERFORM admin.require_permission('organisations.read');
        END IF;

    END IF;

    SELECT *
    INTO v_record
    FROM admin.identity_verifications
    WHERE identity_id = p_identity_id;

    v_tier := coalesce(v_record.tier, 'none');

    SELECT coalesce(
        jsonb_agg(
            to_jsonb(history)
            ORDER BY created_at DESC, id DESC
        ),
        '[]'::jsonb
    )
    INTO v_history
    FROM (
        SELECT
            id,
            actor_user_id,
            action,
            reason,
            previous_values,
            new_values,
            created_at
        FROM admin.audit_logs
        WHERE resource_type = 'identity'
          AND resource_id = p_identity_id::text
          AND action = 'verification.change'
        ORDER BY created_at DESC, id DESC
        LIMIT 100
    ) history;

    RETURN jsonb_build_object(
        'identity_id', p_identity_id,
        'identity_kind', v_identity.kind,
        'display_name', v_identity.display_name,
        'tier', v_tier,
        'is_verified', v_tier <> 'none',
        'version', coalesce(v_record.version, 0),
        'changed_at', v_record.changed_at,
        'changed_by', v_record.changed_by,
        'reason', v_record.reason,
        'can_manage_current_tier',
            admin.can_manage_verification_tier(v_tier),
        'allowed_tiers',
            jsonb_build_object(
                'none',
                    admin.can_manage_verification_tier(v_tier)
                    AND admin.can_manage_verification_tier('none'),
                'blue',
                    admin.can_manage_verification_tier(v_tier)
                    AND admin.can_manage_verification_tier('blue'),
                'gold',
                    admin.can_manage_verification_tier(v_tier)
                    AND admin.can_manage_verification_tier('gold'),
                'platinum',
                    admin.can_manage_verification_tier(v_tier)
                    AND admin.can_manage_verification_tier('platinum')
            ),
        'history', v_history
    );

END;

$function$;

-- =====================================================
-- 5. SECURE VERIFICATION MUTATION
-- =====================================================

CREATE FUNCTION public.admin_set_identity_verification(
    p_identity_id uuid,
    p_expected_version integer,
    p_tier public.verification_tier,
    p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE

    v_actor_id uuid;
    v_identity public.identities%ROWTYPE;
    v_previous admin.identity_verifications%ROWTYPE;
    v_current admin.identity_verifications%ROWTYPE;
    v_previous_tier public.verification_tier;
    v_previous_version integer;
    v_reason text;
    v_audit_id uuid;

BEGIN

    PERFORM admin.require_permission('verification.read');

    IF NOT admin.can_manage_verification_tier('none') THEN
        RAISE EXCEPTION 'Verification permission denied.'
            USING ERRCODE = '42501';
    END IF;

    IF p_identity_id IS NULL
       OR p_tier IS NULL
       OR p_expected_version IS NULL
       OR p_expected_version < 0 THEN

        RAISE EXCEPTION 'Invalid verification request.'
            USING ERRCODE = '22023';

    END IF;

    v_reason := btrim(coalesce(p_reason, ''));

    IF char_length(v_reason) NOT BETWEEN 10 AND 1000 THEN

        RAISE EXCEPTION
            'A reason between 10 and 1000 characters is required.'
            USING ERRCODE = '22023';

    END IF;

    -- Coordinate with administrative role changes.

    PERFORM pg_catalog.pg_advisory_xact_lock(827341, 1);

    SELECT *
    INTO v_identity
    FROM public.identities
    WHERE id = p_identity_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Identity not found.'
            USING ERRCODE = 'P0002';
    END IF;

    -- Recheck authorization after acquiring locks.

    PERFORM admin.require_permission('verification.read');

    IF v_identity.kind = 'individual' THEN
        PERFORM admin.require_permission('profiles.read');
    ELSE
        PERFORM admin.require_permission('organisations.read');
    END IF;

    v_actor_id := public.current_application_user_id();

    SELECT *
    INTO v_previous
    FROM admin.identity_verifications
    WHERE identity_id = p_identity_id
    FOR UPDATE;

    v_previous_tier := coalesce(v_previous.tier, 'none');
    v_previous_version := coalesce(v_previous.version, 0);

    -- Both the source and destination tier must be permitted.
    -- This protects Gold and Platinum against lower-tier admins.

    IF NOT admin.can_manage_verification_tier(v_previous_tier)
       OR NOT admin.can_manage_verification_tier(p_tier) THEN

        RAISE EXCEPTION
            'Permission denied for this verification tier.'
            USING ERRCODE = '42501';

    END IF;

    -- Prevent stale administrative updates.

    IF p_expected_version <> v_previous_version THEN

        RAISE EXCEPTION
            'Verification status changed. Refresh and retry.'
            USING ERRCODE = '40001';

    END IF;

    IF p_tier = v_previous_tier THEN

        RAISE EXCEPTION
            'Identity already has the requested verification tier.'
            USING ERRCODE = '22023';

    END IF;

    -- Non-Super Administrators may not verify identities
    -- that they personally own or manage.

    IF NOT admin.has_permission('verification.platinum')
       AND (
           EXISTS (
               SELECT 1
               FROM public.individual_profiles ip
               WHERE ip.identity_id = p_identity_id
                 AND ip.user_id = v_actor_id
           )
           OR EXISTS (
               SELECT 1
               FROM public.organisation_members om
               WHERE om.organisation_id = p_identity_id
                 AND om.user_id = v_actor_id
                 AND om.status = 'active'
           )
       ) THEN

        RAISE EXCEPTION
            'Administrators cannot verify their own identities.'
            USING ERRCODE = '42501';

    END IF;

    -- Granting verification requires an eligible identity.
    -- Revocation remains possible for restricted identities.

    IF p_tier <> 'none' THEN

        IF v_identity.status = 'archived' THEN

            RAISE EXCEPTION
                'Archived identities cannot receive verification.'
                USING ERRCODE = '22023';

        END IF;

        IF admin.is_content_restricted(
            'identity',
            p_identity_id
        ) THEN

            RAISE EXCEPTION
                'Restricted identities cannot receive verification.'
                USING ERRCODE = '22023';

        END IF;

        IF v_identity.kind = 'individual' THEN

            PERFORM u.id
            FROM public.individual_profiles ip
            JOIN public.users u ON u.id = ip.user_id
            WHERE ip.identity_id = p_identity_id
              AND u.status = 'active'
            FOR UPDATE OF u;

            IF NOT FOUND THEN
                RAISE EXCEPTION
                    'Creator account must be active.'
                    USING ERRCODE = '22023';
            END IF;

        ELSE

            PERFORM u.id
            FROM public.organisation_members om
            JOIN public.users u ON u.id = om.user_id
            WHERE om.organisation_id = p_identity_id
              AND om.role = 'owner'
              AND om.status = 'active'
              AND u.status = 'active'
            FOR UPDATE OF u, om;

            IF NOT FOUND THEN
                RAISE EXCEPTION
                    'Organisation must have an active owner.'
                    USING ERRCODE = '22023';
            END IF;

        END IF;

    END IF;

    -- Final authorization check.

    IF NOT admin.can_manage_verification_tier(v_previous_tier)
       OR NOT admin.can_manage_verification_tier(p_tier) THEN

        RAISE EXCEPTION
            'Verification permission denied.'
            USING ERRCODE = '42501';

    END IF;

    INSERT INTO admin.identity_verifications (
        identity_id,
        tier,
        version,
        changed_by,
        changed_at,
        reason
    )
    VALUES (
        p_identity_id,
        p_tier,
        v_previous_version + 1,
        v_actor_id,
        clock_timestamp(),
        v_reason
    )
    ON CONFLICT (identity_id)
    DO UPDATE SET
        tier = EXCLUDED.tier,
        version = EXCLUDED.version,
        changed_by = EXCLUDED.changed_by,
        changed_at = EXCLUDED.changed_at,
        reason = EXCLUDED.reason

    RETURNING *
    INTO v_current;

    -- Verification and audit logging are atomic.

    INSERT INTO admin.audit_logs (
        actor_user_id,
        actor_auth_subject,
        action,
        resource_type,
        resource_id,
        reason,
        previous_values,
        new_values,
        metadata
    )
    VALUES (
        v_actor_id,
        auth.uid(),
        'verification.change',
        'identity',
        p_identity_id::text,
        v_reason,
        jsonb_build_object(
            'tier', v_previous_tier,
            'version', v_previous_version
        ),
        jsonb_build_object(
            'tier', v_current.tier,
            'version', v_current.version
        ),
        jsonb_build_object(
            'identity_kind', v_identity.kind,
            'source', 'administration_portal'
        )
    )
    RETURNING id INTO v_audit_id;

    RETURN jsonb_build_object(
        'identity_id', p_identity_id,
        'previous_tier', v_previous_tier,
        'tier', v_current.tier,
        'is_verified', v_current.tier <> 'none',
        'version', v_current.version,
        'changed_at', v_current.changed_at,
        'audit_id', v_audit_id
    );

END;

$function$;

-- =====================================================
-- 6. PUBLIC BADGE RETRIEVAL
-- =====================================================

CREATE FUNCTION public.get_public_identity_verification(
    p_identity_id uuid
)
RETURNS TABLE (
    identity_id uuid,
    tier public.verification_tier,
    is_verified boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

    SELECT
        i.id,
        coalesce(v.tier, 'none'),
        coalesce(v.tier, 'none') <> 'none'

    FROM public.identities i

    LEFT JOIN admin.identity_verifications v
        ON v.identity_id = i.id

    WHERE i.id = p_identity_id
      AND public.is_identity_public(i.id);

$function$;

-- =====================================================
-- 7. EXPLICIT RPC PRIVILEGES
-- =====================================================

REVOKE ALL ON FUNCTION
    public.admin_get_identity_verification(uuid)
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION
    public.admin_set_identity_verification(
        uuid,
        integer,
        public.verification_tier,
        text
    )
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION
    public.get_public_identity_verification(uuid)
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION
    public.admin_get_identity_verification(uuid)
TO authenticated;

GRANT EXECUTE ON FUNCTION
    public.admin_set_identity_verification(
        uuid,
        integer,
        public.verification_tier,
        text
    )
TO authenticated;

GRANT EXECUTE ON FUNCTION
    public.get_public_identity_verification(uuid)
TO anon, authenticated;

COMMIT;
