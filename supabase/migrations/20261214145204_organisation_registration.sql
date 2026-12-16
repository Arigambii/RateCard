BEGIN;

-- Confidential organisation registration information.
-- Never expose these fields through public profiles.

CREATE TABLE admin.organisation_registration_details (
    organisation_id uuid PRIMARY KEY
        REFERENCES public.organisations(identity_id)
        ON DELETE RESTRICT,

    business_email text NOT NULL,

    registration_number text,

    submitted_by uuid NOT NULL,

    created_at timestamptz NOT NULL DEFAULT now(),

    updated_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT valid_organisation_business_email
        CHECK (
            char_length(business_email) BETWEEN 3 AND 254
            AND business_email ~
                '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
        ),

    CONSTRAINT valid_organisation_registration_number
        CHECK (
            registration_number IS NULL
            OR char_length(registration_number)
                BETWEEN 1 AND 100
        )
);

CREATE TRIGGER organisation_registration_details_updated_at
BEFORE UPDATE ON admin.organisation_registration_details
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE admin.organisation_registration_details
ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
    admin.organisation_registration_details
FROM PUBLIC, anon, authenticated, service_role;

-- Register an organisation without granting verification
-- or commercial access.

CREATE FUNCTION public.create_organisation(
    p_handle text,
    p_display_name text,
    p_legal_name text,
    p_business_email text,
    p_country_code text,
    p_registration_number text DEFAULT NULL,
    p_website text DEFAULT NULL,
    p_description text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE
    v_actor uuid;
    v_identity_id uuid;
    v_handle text;
    v_display_name text;
    v_legal_name text;
    v_email text;
    v_country text;
    v_registration text;
    v_website text;
    v_description text;

BEGIN

    v_actor := public.current_application_user_id();

    IF v_actor IS NULL THEN
        RAISE EXCEPTION 'Active authentication required.'
            USING ERRCODE = '42501';
    END IF;

    -- Serialize organisation registrations per account.

    PERFORM u.id
    FROM public.users u
    WHERE u.id = v_actor
      AND u.status = 'active'
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Account is not active.'
            USING ERRCODE = '42501';
    END IF;

    IF public.current_application_user_id()
       IS DISTINCT FROM v_actor THEN
        RAISE EXCEPTION 'Account is not active.'
            USING ERRCODE = '42501';
    END IF;

    -- Initial anti-abuse quota.
    -- Includes archived organisations.

    IF (
        SELECT count(*)
        FROM public.organisation_members m
        WHERE m.user_id = v_actor
          AND m.role = 'owner'
    ) >= 3 THEN
        RAISE EXCEPTION
            'Organisation registration limit reached.'
            USING ERRCODE = '22023';
    END IF;

    v_handle := public.validate_handle(p_handle);

    v_display_name := nullif(btrim(p_display_name), '');
    v_legal_name := nullif(btrim(p_legal_name), '');
    v_email := lower(nullif(btrim(p_business_email), ''));
    v_country := upper(nullif(btrim(p_country_code), ''));
    v_registration := nullif(btrim(p_registration_number), '');
    v_website := nullif(btrim(p_website), '');
    v_description := nullif(btrim(p_description), '');

    IF v_display_name IS NULL
       OR char_length(v_display_name) > 150 THEN
        RAISE EXCEPTION 'Invalid organisation display name.'
            USING ERRCODE = '22023';
    END IF;

    IF v_legal_name IS NULL
       OR char_length(v_legal_name) > 250 THEN
        RAISE EXCEPTION 'Invalid registered legal name.'
            USING ERRCODE = '22023';
    END IF;

    IF v_email IS NULL
       OR char_length(v_email) > 254
       OR v_email !~
          '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    THEN
        RAISE EXCEPTION 'Invalid business email address.'
            USING ERRCODE = '22023';
    END IF;

    IF v_country IS NULL
       OR v_country !~ '^[A-Z]{2}$' THEN
        RAISE EXCEPTION 'Invalid country code.'
            USING ERRCODE = '22023';
    END IF;

    IF char_length(v_registration) > 100 THEN
        RAISE EXCEPTION 'Invalid registration number.'
            USING ERRCODE = '22023';
    END IF;

    IF v_website IS NOT NULL
       AND (
           char_length(v_website) > 2048
           OR v_website !~*
               '^https?://[^[:space:]/?#]+[^[:space:]]*$'
       ) THEN
        RAISE EXCEPTION 'Invalid organisation website.'
            USING ERRCODE = '22023';
    END IF;

    IF char_length(v_description) > 5000 THEN
        RAISE EXCEPTION 'Organisation description too long.'
            USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.identities (
        kind,
        handle,
        display_name,
        status,
        audience
    )
    VALUES (
        'organisation',
        v_handle,
        v_display_name,
        'draft',
        'private'
    )
    RETURNING id INTO v_identity_id;

    INSERT INTO public.organisations (
        identity_id,
        legal_name,
        website,
        country_code,
        description
    )
    VALUES (
        v_identity_id,
        v_legal_name,
        v_website,
        v_country,
        v_description
    );

    INSERT INTO public.organisation_members (
        organisation_id,
        user_id,
        role,
        status
    )
    VALUES (
        v_identity_id,
        v_actor,
        'owner',
        'active'
    );

    INSERT INTO admin.organisation_registration_details (
        organisation_id,
        business_email,
        registration_number,
        submitted_by
    )
    VALUES (
        v_identity_id,
        v_email,
        v_registration,
        v_actor
    );

    INSERT INTO public.organisation_campaign_settings (
        organisation_id,
        show_campaign_count
    )
    VALUES (
        v_identity_id,
        false
    );

    -- Registration deliberately does not create:
    -- 1. A verification badge.
    -- 2. A commercial entitlement.
    -- 3. A published organisation identity.
    -- 4. Campaign creation privileges.

    RETURN v_identity_id;

END;

$function$;

-- List organisations associated with the current account.

CREATE FUNCTION public.get_my_organisations()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE
    v_actor uuid;
    v_result jsonb;

BEGIN

    v_actor := public.current_application_user_id();

    IF v_actor IS NULL THEN
        RAISE EXCEPTION 'Active authentication required.'
            USING ERRCODE = '42501';
    END IF;

    SELECT coalesce(
        jsonb_agg(
            jsonb_build_object(
                'identity_id', i.id,
                'handle', i.handle,
                'display_name', i.display_name,
                'status', i.status,
                'membership_role', m.role,
                'verification_tier',
                    coalesce(v.tier::text, 'none'),
                'commercially_eligible',
                    admin.has_active_organisation_entitlement(i.id),
                'campaign_management_allowed',
                    admin.can_manage_organisation_campaigns(i.id)
            )
            ORDER BY i.display_name, i.id
        ),
        '[]'::jsonb
    )
    INTO v_result

    FROM public.organisation_members m
    JOIN public.organisations o
      ON o.identity_id = m.organisation_id
    JOIN public.identities i
      ON i.id = o.identity_id
    LEFT JOIN admin.identity_verifications v
      ON v.identity_id = i.id

    WHERE m.user_id = v_actor
      AND m.status = 'active'
      AND i.kind = 'organisation';

    RETURN v_result;

END;

$function$;

-- Retrieve an organisation's management information.
-- Confidential registration fields are owner-only.

CREATE FUNCTION public.get_my_organisation(
    p_organisation_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE
    v_actor uuid;
    v_result jsonb;

BEGIN

    v_actor := public.current_application_user_id();

    IF v_actor IS NULL THEN
        RAISE EXCEPTION 'Active authentication required.'
            USING ERRCODE = '42501';
    END IF;

    SELECT jsonb_build_object(
        'identity_id', i.id,
        'handle', i.handle,
        'display_name', i.display_name,
        'legal_name', o.legal_name,
        'website', o.website,
        'country_code', o.country_code,
        'description', o.description,
        'status', i.status,
        'audience', i.audience,
        'version', i.version,
        'membership_role', m.role,

        'business_email',
            CASE WHEN m.role = 'owner'
                THEN d.business_email
                ELSE NULL
            END,

        'registration_number',
            CASE WHEN m.role = 'owner'
                THEN d.registration_number
                ELSE NULL
            END,

        'verification_tier',
            coalesce(v.tier::text, 'none'),

        'restricted',
            admin.is_content_restricted('identity', i.id),

        'commercially_eligible',
            admin.has_active_organisation_entitlement(i.id),

        'campaign_management_allowed',
            admin.can_manage_organisation_campaigns(i.id),

        'show_campaign_count',
            coalesce(s.show_campaign_count, false)
    )
    INTO v_result

    FROM public.organisation_members m
    JOIN public.organisations o
      ON o.identity_id = m.organisation_id
    JOIN public.identities i
      ON i.id = o.identity_id
    LEFT JOIN admin.organisation_registration_details d
      ON d.organisation_id = i.id
    LEFT JOIN admin.identity_verifications v
      ON v.identity_id = i.id
    LEFT JOIN public.organisation_campaign_settings s
      ON s.organisation_id = i.id

    WHERE m.user_id = v_actor
      AND m.status = 'active'
      AND i.kind = 'organisation'
      AND i.id = p_organisation_id;

    IF v_result IS NULL THEN
        RAISE EXCEPTION 'Organisation access denied.'
            USING ERRCODE = '42501';
    END IF;

    RETURN v_result;

END;

$function$;

REVOKE ALL ON FUNCTION
    public.create_organisation(
        text, text, text, text,
        text, text, text, text
    )
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION
    public.get_my_organisations()
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION
    public.get_my_organisation(uuid)
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION
    public.create_organisation(
        text, text, text, text,
        text, text, text, text
    )
TO authenticated;

GRANT EXECUTE ON FUNCTION
    public.get_my_organisations()
TO authenticated;

GRANT EXECUTE ON FUNCTION
    public.get_my_organisation(uuid)
TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;