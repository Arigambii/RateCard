BEGIN;

-- Organisation commercial entitlement lifecycle.

CREATE TYPE public.organisation_entitlement_status AS ENUM (
    'active',
    'suspended',
    'revoked'
);

CREATE TYPE public.organisation_entitlement_source AS ENUM (
    'beta',
    'complimentary',
    'subscription'
);

CREATE TABLE admin.organisation_entitlements (
    organisation_id uuid PRIMARY KEY
        REFERENCES public.organisations(identity_id)
        ON DELETE RESTRICT,

    status public.organisation_entitlement_status
        NOT NULL DEFAULT 'active',

    source public.organisation_entitlement_source
        NOT NULL,

    starts_at timestamptz NOT NULL DEFAULT now(),

    expires_at timestamptz,

    granted_by uuid NOT NULL,

    reason text NOT NULL
        CHECK (
            char_length(btrim(reason))
            BETWEEN 10 AND 1000
        ),

    version integer NOT NULL DEFAULT 1
        CHECK (version >= 1),

    created_at timestamptz NOT NULL DEFAULT now(),

    updated_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT valid_entitlement_period
        CHECK (
            expires_at IS NULL
            OR expires_at > starts_at
        ),

    CONSTRAINT subscription_requires_expiry
        CHECK (
            source <> 'subscription'
            OR expires_at IS NOT NULL
        )
);

CREATE INDEX organisation_entitlement_expiry_idx
ON admin.organisation_entitlements (
    status,
    expires_at
);

CREATE TRIGGER organisation_entitlements_updated_at
BEFORE UPDATE ON admin.organisation_entitlements
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE admin.organisation_entitlements
ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE admin.organisation_entitlements
FROM PUBLIC, anon, authenticated, service_role;

-- Internal commercial eligibility check.
-- This does not replace identity verification,
-- account eligibility or membership authorization.

CREATE FUNCTION admin.has_active_organisation_entitlement(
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
        FROM admin.organisation_entitlements e
        WHERE e.organisation_id = p_organisation_id
          AND e.status = 'active'
          AND e.starts_at <= now()
          AND (
              e.expires_at IS NULL
              OR e.expires_at > now()
          )
    );

$function$;

REVOKE ALL ON FUNCTION
    admin.has_active_organisation_entitlement(uuid)
FROM PUBLIC, anon, authenticated, service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;