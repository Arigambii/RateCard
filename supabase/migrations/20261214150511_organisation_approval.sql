BEGIN;

-- Dedicated registration review and publication permissions.

INSERT INTO admin.permissions (code, description)
VALUES
    (
        'organisation_review.read',
        'Review confidential organisation registration information'
    ),
    (
        'organisation_review.manage',
        'Approve verified organisations for publication'
    );

INSERT INTO admin.role_permissions (
    role_id,
    permission_id
)
SELECT r.id, p.id
FROM admin.roles r
CROSS JOIN admin.permissions p
WHERE p.code IN (
    'organisation_review.read',
    'organisation_review.manage'
)
AND r.code IN (
    'super_admin',
    'platform_admin'
);

-- Confidential registration review.
-- Billing information remains governed by billing permissions.

CREATE FUNCTION public.admin_get_organisation_registration(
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
        'organisations.read'
    );

    PERFORM admin.require_permission(
        'organisation_review.read'
    );

    IF public.current_application_user_id() IS NULL
       OR (auth.jwt() ->> 'aal') IS DISTINCT FROM 'aal2'
    THEN
        RAISE EXCEPTION 'Administrative access denied.'
            USING ERRCODE = '42501';
    END IF;

    SELECT jsonb_build_object(
        'organisation_id', i.id,
        'handle', i.handle,
        'display_name', i.display_name,
        'legal_name', o.legal_name,
        'country_code', o.country_code,
        'website', o.website,
        'description', o.description,
        'status', i.status,
        'audience', i.audience,
        'version', i.version,
        'registration_submitted',
            d.organisation_id IS NOT NULL,
        'business_email', d.business_email,
        'registration_number', d.registration_number,
        'submitted_at', d.created_at,
        'verification_tier',
            coalesce(v.tier::text, 'none'),
        'restricted',
            admin.is_content_restricted(
                'identity',
                i.id
            ),
        'eligible_owner',
            EXISTS (
                SELECT 1
                FROM public.organisation_members m
                JOIN public.users u
                  ON u.id = m.user_id
                WHERE m.organisation_id = i.id
                  AND m.role = 'owner'
                  AND m.status = 'active'
                  AND u.status = 'active'
            ),
        'can_approve',
            admin.has_permission(
                'organisation_review.manage'
            )
            AND NOT EXISTS (
                SELECT 1
                FROM public.organisation_members m
                WHERE m.organisation_id = i.id
                  AND m.user_id =
                      public.current_application_user_id()
            )
    )
    INTO v_result

    FROM public.organisations o
    JOIN public.identities i
      ON i.id = o.identity_id
    LEFT JOIN admin.organisation_registration_details d
      ON d.organisation_id = i.id
    LEFT JOIN admin.identity_verifications v
      ON v.identity_id = i.id

    WHERE i.id = p_organisation_id
      AND i.kind = 'organisation';

    IF v_result IS NULL THEN
        RAISE EXCEPTION 'Organisation not found.'
            USING ERRCODE = 'P0002';
    END IF;

    RETURN v_result;

END;

$function$;

-- Approve publication without changing verification,
-- commercial entitlement or audience settings.

CREATE FUNCTION public.admin_approve_organisation_publication(
    p_organisation_id uuid,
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
    v_identity public.identities%ROWTYPE;
    v_updated public.identities%ROWTYPE;
    v_reason text;

BEGIN

    PERFORM admin.require_permission(
        'organisations.read'
    );

    PERFORM admin.require_permission(
        'organisation_review.read'
    );

    PERFORM admin.require_permission(
        'organisation_review.manage'
    );

    v_actor := public.current_application_user_id();

    IF v_actor IS NULL
       OR (auth.jwt() ->> 'aal') IS DISTINCT FROM 'aal2'
    THEN
        RAISE EXCEPTION 'Administrative access denied.'
            USING ERRCODE = '42501';
    END IF;

    v_reason := nullif(btrim(p_reason), '');

    IF v_reason IS NULL
       OR char_length(v_reason) NOT BETWEEN 10 AND 1000
       OR p_expected_version IS NULL
       OR p_expected_version < 1
    THEN
        RAISE EXCEPTION 'Invalid approval request.'
            USING ERRCODE = '22023';
    END IF;

    -- Serialize approval against verification,
    -- billing and campaign management operations.

    SELECT i.*
    INTO v_identity
    FROM public.identities i
    JOIN public.organisations o
      ON o.identity_id = i.id
    WHERE i.id = p_organisation_id
      AND i.kind = 'organisation'
    FOR UPDATE OF i;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Organisation not found.'
            USING ERRCODE = 'P0002';
    END IF;

    -- Lock existing memberships and associated accounts.

    PERFORM u.id
    FROM public.organisation_members m
    JOIN public.users u
      ON u.id = m.user_id
    WHERE m.organisation_id = p_organisation_id
    ORDER BY u.id
    FOR UPDATE OF m, u;

    -- Revalidate administrative authorization after locking.

    PERFORM admin.require_permission(
        'organisations.read'
    );

    PERFORM admin.require_permission(
        'organisation_review.read'
    );

    PERFORM admin.require_permission(
        'organisation_review.manage'
    );

    IF public.current_application_user_id()
       IS DISTINCT FROM v_actor
    THEN
        RAISE EXCEPTION 'Administrative access denied.'
            USING ERRCODE = '42501';
    END IF;

    -- Prevent conflicts of interest.

    IF EXISTS (
        SELECT 1
        FROM public.organisation_members m
        WHERE m.organisation_id = p_organisation_id
          AND m.user_id = v_actor
    ) THEN
        RAISE EXCEPTION
            'Administrators cannot approve their own organisations.'
            USING ERRCODE = '42501';
    END IF;

    IF v_identity.version <> p_expected_version THEN
        RAISE EXCEPTION
            'Organisation changed. Refresh before retrying.'
            USING ERRCODE = '40001';
    END IF;

    IF v_identity.status <> 'draft' THEN
        RAISE EXCEPTION
            'Only draft organisations can be approved.'
            USING ERRCODE = '22023';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM admin.organisation_registration_details d
        WHERE d.organisation_id = p_organisation_id
    ) THEN
        RAISE EXCEPTION
            'Organisation registration details are required.'
            USING ERRCODE = '22023';
    END IF;

    IF admin.is_content_restricted(
        'identity',
        p_organisation_id
    ) THEN
        RAISE EXCEPTION
            'Restricted organisations cannot be approved.'
            USING ERRCODE = '42501';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM admin.identity_verifications v
        WHERE v.identity_id = p_organisation_id
          AND v.tier IN ('blue', 'gold', 'platinum')
    ) THEN
        RAISE EXCEPTION
            'Administrator verification is required.'
            USING ERRCODE = '42501';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.organisation_members m
        JOIN public.users u
          ON u.id = m.user_id
        WHERE m.organisation_id = p_organisation_id
          AND m.role = 'owner'
          AND m.status = 'active'
          AND u.status = 'active'
    ) THEN
        RAISE EXCEPTION
            'An active organisation owner is required.'
            USING ERRCODE = '42501';
    END IF;

    -- Publish operational identity.
    -- Do not change the organisation's audience.

    UPDATE public.identities
    SET status = 'published',
        version = version + 1,
        updated_at = now()
    WHERE id = p_organisation_id
    RETURNING * INTO v_updated;

    -- Audit the approval without duplicating confidential
    -- business registration information into audit logs.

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
        'organisation.publication.approve',
        'organisation',
        p_organisation_id::text,
        v_reason,
        jsonb_build_object(
            'status', v_identity.status,
            'audience', v_identity.audience,
            'version', v_identity.version
        ),
        jsonb_build_object(
            'status', v_updated.status,
            'audience', v_updated.audience,
            'version', v_updated.version
        ),
        jsonb_build_object(
            'verification_required', true,
            'commercial_entitlement_changed', false
        )
    );

    RETURN jsonb_build_object(
        'organisation_id', v_updated.id,
        'status', v_updated.status,
        'audience', v_updated.audience,
        'version', v_updated.version
    );

END;

$function$;

REVOKE ALL ON FUNCTION
    public.admin_get_organisation_registration(uuid)
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION
    public.admin_approve_organisation_publication(
        uuid, integer, text
    )
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION
    public.admin_get_organisation_registration(uuid)
TO authenticated;

GRANT EXECUTE ON FUNCTION
    public.admin_approve_organisation_publication(
        uuid, integer, text
    )
TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;