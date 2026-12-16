BEGIN;

-- Organisation trust eligibility.
-- Independent of commercial subscription status.
-- Used later when evaluating historical accreditation.

CREATE FUNCTION admin.is_trusted_campaign_organisation(
    p_organisation_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

    SELECT EXISTS (
        SELECT 1
        FROM public.organisations o
        JOIN public.identities i
          ON i.id = o.identity_id
        JOIN admin.identity_verifications v
          ON v.identity_id = i.id
        WHERE o.identity_id = p_organisation_id
          AND i.kind = 'organisation'
          AND i.status = 'published'
          AND v.tier IN ('blue', 'gold', 'platinum')
          AND NOT admin.is_content_restricted(
              'identity',
              i.id
          )
          AND EXISTS (
              SELECT 1
              FROM public.organisation_members m
              JOIN public.users u
                ON u.id = m.user_id
              WHERE m.organisation_id = o.identity_id
                AND m.role = 'owner'
                AND m.status = 'active'
                AND u.status = 'active'
          )
    );

$function$;

-- Commercial and trust eligibility must both pass.

CREATE FUNCTION admin.is_campaign_organisation_eligible(
    p_organisation_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

    SELECT
        admin.is_trusted_campaign_organisation(
            p_organisation_id
        )
        AND admin.has_active_organisation_entitlement(
            p_organisation_id
        );

$function$;

-- Authorize the current authenticated organisation manager.
-- Never accept an actor ID supplied by the client.

CREATE FUNCTION admin.can_manage_organisation_campaigns(
    p_organisation_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

    SELECT
        public.current_application_user_id() IS NOT NULL

        AND admin.is_campaign_organisation_eligible(
            p_organisation_id
        )

        AND EXISTS (
            SELECT 1
            FROM public.organisation_members m
            WHERE m.organisation_id = p_organisation_id
              AND m.user_id =
                  public.current_application_user_id()
              AND m.role IN ('owner', 'admin')
              AND m.status = 'active'
        );

$function$;

-- Mandatory guard for future campaign mutation functions.
-- Lock the organisation identity before evaluating eligibility.

CREATE FUNCTION admin.require_campaign_manager(
    p_organisation_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE
    v_actor uuid;

BEGIN

    v_actor := public.current_application_user_id();

    IF v_actor IS NULL THEN
        RAISE EXCEPTION 'Campaign management denied.'
            USING ERRCODE = '42501';
    END IF;

    IF NOT admin.can_manage_organisation_campaigns(
        p_organisation_id
    ) THEN
        RAISE EXCEPTION 'Campaign management denied.'
            USING ERRCODE = '42501';
    END IF;

    PERFORM i.id
    FROM public.identities i
    WHERE i.id = p_organisation_id
      AND i.kind = 'organisation'
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Campaign management denied.'
            USING ERRCODE = '42501';
    END IF;

    -- Lock the relevant membership and account rows.

    PERFORM u.id
    FROM public.organisation_members m
    JOIN public.users u
      ON u.id = m.user_id
    WHERE m.organisation_id = p_organisation_id
      AND (
          m.user_id = v_actor
          OR m.role = 'owner'
      )
    ORDER BY u.id
    FOR UPDATE OF m, u;

    -- Revalidate after acquiring locks.

    IF public.current_application_user_id()
       IS DISTINCT FROM v_actor
       OR NOT admin.can_manage_organisation_campaigns(
           p_organisation_id
       )
    THEN
        RAISE EXCEPTION 'Campaign management denied.'
            USING ERRCODE = '42501';
    END IF;

    RETURN v_actor;

END;

$function$;

-- Defence in depth:
-- Even future campaign creation functions must satisfy
-- organisation trust and commercial eligibility.

CREATE FUNCTION admin.enforce_campaign_creation_eligibility()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE
    v_actor uuid;

BEGIN

    v_actor := admin.require_campaign_manager(
        NEW.organisation_id
    );

    IF NEW.created_by IS DISTINCT FROM v_actor THEN
        RAISE EXCEPTION 'Invalid campaign creator.'
            USING ERRCODE = '42501';
    END IF;

    RETURN NEW;

END;

$function$;

CREATE TRIGGER campaigns_require_eligible_organisation
BEFORE INSERT ON public.campaigns
FOR EACH ROW
EXECUTE FUNCTION
    admin.enforce_campaign_creation_eligibility();

-- Internal security functions are not client RPCs.

REVOKE ALL ON FUNCTION
    admin.is_trusted_campaign_organisation(uuid)
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION
    admin.is_campaign_organisation_eligible(uuid)
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION
    admin.can_manage_organisation_campaigns(uuid)
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION
    admin.require_campaign_manager(uuid)
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION
    admin.enforce_campaign_creation_eligibility()
FROM PUBLIC, anon, authenticated, service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;