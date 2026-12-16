BEGIN;

-- Dedicated commercial administration permissions.

INSERT INTO admin.permissions (code, description)
VALUES
    (
        'organisation_billing.read',
        'Inspect organisation commercial entitlements'
    ),
    (
        'organisation_billing.manage',
        'Grant and modify organisation commercial entitlements'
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
        r.code IN ('super_admin', 'platform_admin')
        AND p.code IN (
            'organisation_billing.read',
            'organisation_billing.manage'
        )
    )
    OR
    (
        r.code = 'auditor'
        AND p.code = 'organisation_billing.read'
    );

-- Administrative entitlement inspection.

CREATE FUNCTION public.admin_get_organisation_entitlement(
    p_organisation_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE
    v_result jsonb;

BEGIN

    PERFORM admin.require_permission(
        'organisation_billing.read'
    );

    IF public.current_application_user_id() IS NULL
       OR (auth.jwt() ->> 'aal') IS DISTINCT FROM 'aal2'
    THEN
        RAISE EXCEPTION 'Active administrator MFA required.'
            USING ERRCODE = '42501';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.organisations
        WHERE identity_id = p_organisation_id
    ) THEN
        RAISE EXCEPTION 'Organisation not found.'
            USING ERRCODE = 'P0002';
    END IF;

    SELECT to_jsonb(e)
    INTO v_result
    FROM admin.organisation_entitlements e
    WHERE e.organisation_id = p_organisation_id;

    RETURN jsonb_build_object(
        'organisation_id', p_organisation_id,
        'entitlement', v_result,
        'commercially_eligible',
            admin.has_active_organisation_entitlement(
                p_organisation_id
            )
    );

END;

$function$;

-- Grant, renew, suspend or revoke an entitlement.
-- Expected version 0 means no existing entitlement.

CREATE FUNCTION public.admin_set_organisation_entitlement(
    p_organisation_id uuid,
    p_status public.organisation_entitlement_status,
    p_source public.organisation_entitlement_source,
    p_starts_at timestamptz,
    p_expires_at timestamptz,
    p_expected_version integer,
    p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE
    v_actor uuid;
    v_previous jsonb;
    v_current jsonb;
    v_version integer;
    v_reason text;

BEGIN

    PERFORM admin.require_permission(
        'organisation_billing.manage'
    );

    v_actor := public.current_application_user_id();

    IF v_actor IS NULL
       OR (auth.jwt() ->> 'aal') IS DISTINCT FROM 'aal2'
    THEN
        RAISE EXCEPTION 'Active administrator MFA required.'
            USING ERRCODE = '42501';
    END IF;

    v_reason := btrim(p_reason);

    IF v_reason IS NULL
       OR char_length(v_reason) NOT BETWEEN 10 AND 1000
    THEN
        RAISE EXCEPTION 'A valid administrative reason is required.'
            USING ERRCODE = '22023';
    END IF;

    IF p_organisation_id IS NULL
       OR p_status IS NULL
       OR p_source IS NULL
       OR p_starts_at IS NULL
       OR p_expected_version IS NULL
       OR p_expected_version < 0
    THEN
        RAISE EXCEPTION 'Invalid entitlement parameters.'
            USING ERRCODE = '22023';
    END IF;

    IF p_expires_at IS NOT NULL
       AND p_expires_at <= p_starts_at
    THEN
        RAISE EXCEPTION 'Invalid entitlement period.'
            USING ERRCODE = '22023';
    END IF;

    IF p_source = 'subscription'
       AND p_expires_at IS NULL
    THEN
        RAISE EXCEPTION 'Subscriptions require an expiry date.'
            USING ERRCODE = '22023';
    END IF;

    -- Serialize administrative changes for this identity.

    PERFORM i.id
    FROM public.identities i
    JOIN public.organisations o
        ON o.identity_id = i.id
    WHERE i.id = p_organisation_id
    FOR UPDATE OF i;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Organisation not found.'
            USING ERRCODE = 'P0002';
    END IF;

    -- Prevent administrators granting commercial
    -- privileges to organisations they belong to.

    IF EXISTS (
        SELECT 1
        FROM public.organisation_members m
        WHERE m.organisation_id = p_organisation_id
          AND m.user_id = v_actor
    ) THEN
        RAISE EXCEPTION
            'Administrators cannot manage their own organisation entitlement.'
            USING ERRCODE = '42501';
    END IF;

    SELECT to_jsonb(e), e.version
    INTO v_previous, v_version
    FROM admin.organisation_entitlements e
    WHERE e.organisation_id = p_organisation_id
    FOR UPDATE;

    IF coalesce(v_version, 0) <> p_expected_version THEN
        RAISE EXCEPTION
            'Entitlement changed. Refresh and try again.'
            USING ERRCODE = '40001';
    END IF;

    IF v_version IS NULL THEN

        INSERT INTO admin.organisation_entitlements (
            organisation_id,
            status,
            source,
            starts_at,
            expires_at,
            granted_by,
            reason
        )
        VALUES (
            p_organisation_id,
            p_status,
            p_source,
            p_starts_at,
            p_expires_at,
            v_actor,
            v_reason
        );

    ELSE

        UPDATE admin.organisation_entitlements
        SET
            status = p_status,
            source = p_source,
            starts_at = p_starts_at,
            expires_at = p_expires_at,
            granted_by = v_actor,
            reason = v_reason,
            version = version + 1
        WHERE organisation_id = p_organisation_id;

    END IF;

    SELECT to_jsonb(e)
    INTO v_current
    FROM admin.organisation_entitlements e
    WHERE e.organisation_id = p_organisation_id;

    -- Audit logging is part of the same transaction.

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
        v_actor,
        auth.uid(),
        'organisation.entitlement.change',
        'organisation',
        p_organisation_id::text,
        v_reason,
        v_previous,
        v_current,
        jsonb_build_object(
            'source', p_source,
            'status', p_status
        )
    );

    RETURN jsonb_build_object(
        'organisation_id', p_organisation_id,
        'entitlement', v_current,
        'commercially_eligible',
            admin.has_active_organisation_entitlement(
                p_organisation_id
            )
    );

END;

$function$;

-- No anonymous or direct service-role execution.

REVOKE ALL ON FUNCTION
    public.admin_get_organisation_entitlement(uuid)
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION
    public.admin_get_organisation_entitlement(uuid)
TO authenticated;

REVOKE ALL ON FUNCTION
    public.admin_set_organisation_entitlement(
        uuid,
        public.organisation_entitlement_status,
        public.organisation_entitlement_source,
        timestamptz,
        timestamptz,
        integer,
        text
    )
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION
    public.admin_set_organisation_entitlement(
        uuid,
        public.organisation_entitlement_status,
        public.organisation_entitlement_source,
        timestamptz,
        timestamptz,
        integer,
        text
    )
TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;