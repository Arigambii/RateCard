BEGIN;

-- =====================================================
-- CREATOR-FACING PARTICIPATION PROJECTION
-- Never expose organisation IDs, internal notes,
-- campaign references or reviewer identities.
-- =====================================================

CREATE FUNCTION admin.creator_campaign_claim_record(
    p_participation_id uuid
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

    SELECT jsonb_build_object(
        'id', p.id,
        'campaign_id', c.id,
        'campaign_name', c.name,
        'description', c.description,
        'hashtag', c.hashtag,
        'brand_name', CASE
            WHEN c.show_brand AND NOT c.conceal_provider
            THEN c.brand_name
            ELSE NULL
        END,
        'start_date', CASE
            WHEN c.show_dates THEN c.start_date
            ELSE NULL
        END,
        'end_date', CASE
            WHEN c.show_dates THEN c.end_date
            ELSE NULL
        END,
        'provider_name', CASE
            WHEN c.conceal_provider
            THEN 'Confidential organisation'
            WHEN i.audience = 'public'
                 AND admin.is_trusted_campaign_organisation(
                     c.organisation_id
                 )
            THEN i.display_name
            ELSE NULL
        END,
        'conceal_provider', c.conceal_provider,
        'campaign_visibility', c.visibility,
        'campaign_status', c.status,
        'status', p.status,
        'accreditation_valid',
            p.status = 'accredited'
            AND admin.is_trusted_campaign_organisation(
                c.organisation_id
            ),
        'creator_role', p.creator_role,
        'contribution_description',
            p.contribution_description,
        'visibility', p.visibility,
        'claimed_at', p.claimed_at,
        'reviewed_at', p.reviewed_at,
        'version', p.version,
        'platforms', coalesce(
            (
                SELECT jsonb_agg(
                    cp.platform_code
                    ORDER BY cp.platform_code
                )
                FROM public.campaign_platforms cp
                WHERE cp.campaign_id = c.id
            ),
            '[]'::jsonb
        )
    )
    FROM public.campaign_participations p
    JOIN public.campaigns c
      ON c.id = p.campaign_id
    JOIN public.identities i
      ON i.id = c.organisation_id
    WHERE p.id = p_participation_id;

$function$;

-- =====================================================
-- CLAIM CAMPAIGN
-- =====================================================

CREATE FUNCTION public.claim_campaign(
    p_campaign_reference text,
    p_creator_role text DEFAULT NULL,
    p_contribution_description text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
    v_actor uuid;
    v_creator uuid;
    v_campaign public.campaigns%ROWTYPE;
    v_campaign_id uuid;
    v_organisation_id uuid;
    v_participation_id uuid;
    v_reference text;
BEGIN
    v_actor := public.current_application_user_id();

    IF v_actor IS NULL THEN
        RAISE EXCEPTION 'Campaign claim denied.'
            USING ERRCODE = '42501';
    END IF;

    v_reference := upper(btrim(p_campaign_reference));

    IF v_reference IS NULL
       OR v_reference !~ '^RC-[A-F0-9]{32}$'
    THEN
        RAISE EXCEPTION 'Invalid or unavailable campaign reference.'
            USING ERRCODE = '22023';
    END IF;

    IF char_length(p_creator_role) > 150
       OR char_length(p_contribution_description) > 3000
    THEN
        RAISE EXCEPTION 'Invalid participation details.'
            USING ERRCODE = '22023';
    END IF;

    SELECT c.id, c.organisation_id
    INTO v_campaign_id, v_organisation_id
    FROM public.campaigns c
    WHERE c.campaign_reference = v_reference;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Invalid or unavailable campaign reference.'
            USING ERRCODE = '22023';
    END IF;

    -- Coordinate with organisation eligibility changes.

    PERFORM i.id
    FROM public.identities i
    WHERE i.id = v_organisation_id
    FOR UPDATE;

    -- Lock the claimant and organisation owner accounts
    -- in a deterministic order.

    PERFORM u.id
    FROM public.users u
    WHERE u.id = v_actor
       OR EXISTS (
           SELECT 1
           FROM public.organisation_members m
           WHERE m.organisation_id = v_organisation_id
             AND m.user_id = u.id
             AND m.role = 'owner'
       )
    ORDER BY u.id
    FOR UPDATE;

    IF public.current_application_user_id()
       IS DISTINCT FROM v_actor
    THEN
        RAISE EXCEPTION 'Campaign claim denied.'
            USING ERRCODE = '42501';
    END IF;

    SELECT ip.identity_id
    INTO v_creator
    FROM public.individual_profiles ip
    JOIN public.identities i
      ON i.id = ip.identity_id
    WHERE ip.user_id = v_actor
      AND i.kind = 'individual'
      AND i.status = 'published'
      AND NOT admin.is_content_restricted(
          'identity', i.id
      );

    IF NOT FOUND THEN
        RAISE EXCEPTION 'An eligible creator profile is required.'
            USING ERRCODE = '42501';
    END IF;

    SELECT *
    INTO v_campaign
    FROM public.campaigns
    WHERE id = v_campaign_id
      AND organisation_id = v_organisation_id
      AND campaign_reference = v_reference
    FOR UPDATE;

    IF NOT FOUND
       OR v_campaign.status <> 'published'
       OR NOT v_campaign.accepting_claims
       OR NOT admin.is_campaign_organisation_eligible(
           v_organisation_id
       )
    THEN
        RAISE EXCEPTION 'Invalid or unavailable campaign reference.'
            USING ERRCODE = '22023';
    END IF;

    -- Prevent managers claiming their own campaigns.

    IF EXISTS (
        SELECT 1
        FROM public.organisation_members m
        WHERE m.organisation_id = v_organisation_id
          AND m.user_id = v_actor
          AND m.role IN ('owner', 'admin')
          AND m.status = 'active'
    ) THEN
        RAISE EXCEPTION 'Campaign claim denied.'
            USING ERRCODE = '42501';
    END IF;

    -- Provisional anti-abuse limit.
    -- Account locking serialises concurrent claims.

    IF (
        SELECT count(*)
        FROM public.campaign_participations p
        WHERE p.creator_identity_id = v_creator
          AND p.claimed_at > now() - interval '24 hours'
    ) >= 20 THEN
        RAISE EXCEPTION 'Daily campaign claim limit reached.'
            USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.campaign_participations (
        campaign_id,
        creator_identity_id,
        status,
        creator_role,
        contribution_description,
        visibility
    )
    VALUES (
        v_campaign.id,
        v_creator,
        'pending',
        nullif(btrim(p_creator_role), ''),
        nullif(btrim(p_contribution_description), ''),
        'private'
    )
    ON CONFLICT (
        campaign_id, creator_identity_id
    ) DO NOTHING
    RETURNING id INTO v_participation_id;

    IF v_participation_id IS NULL THEN
        RAISE EXCEPTION 'A participation record already exists.'
            USING ERRCODE = '23505';
    END IF;

    INSERT INTO public.campaign_accreditation_history (
        participation_id,
        previous_status,
        new_status,
        actor_user_id
    )
    VALUES (
        v_participation_id,
        NULL,
        'pending',
        v_actor
    );

    RETURN admin.creator_campaign_claim_record(
        v_participation_id
    );
END;
$function$;

-- =====================================================
-- CREATOR PARTICIPATION DIRECTORY
-- =====================================================

CREATE FUNCTION public.get_my_campaign_claims(
    p_limit integer DEFAULT 20,
    p_offset integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
    v_actor uuid;
    v_creator uuid;
    v_items jsonb;
BEGIN
    v_actor := public.current_application_user_id();

    IF v_actor IS NULL THEN
        RAISE EXCEPTION 'Campaign access denied.'
            USING ERRCODE = '42501';
    END IF;

    IF p_limit IS NULL
       OR p_limit NOT BETWEEN 1 AND 50
       OR p_offset IS NULL
       OR p_offset NOT BETWEEN 0 AND 10000
    THEN
        RAISE EXCEPTION 'Invalid pagination.'
            USING ERRCODE = '22023';
    END IF;

    SELECT identity_id
    INTO v_creator
    FROM public.individual_profiles
    WHERE user_id = v_actor;

    SELECT coalesce(
        jsonb_agg(
            admin.creator_campaign_claim_record(p.id)
            ORDER BY p.claimed_at DESC, p.id DESC
        ),
        '[]'::jsonb
    )
    INTO v_items
    FROM (
        SELECT id, claimed_at
        FROM public.campaign_participations
        WHERE creator_identity_id = v_creator
        ORDER BY claimed_at DESC, id DESC
        LIMIT p_limit OFFSET p_offset
    ) p;

    RETURN jsonb_build_object(
        'items', v_items,
        'limit', p_limit,
        'offset', p_offset,
        'total', (
            SELECT count(*)
            FROM public.campaign_participations
            WHERE creator_identity_id = v_creator
        )
    );
END;
$function$;

-- =====================================================
-- WITHDRAW PENDING CLAIM
-- =====================================================

CREATE FUNCTION public.withdraw_campaign_claim(
    p_participation_id uuid,
    p_expected_version integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
    v_actor uuid;
    v_current public.campaign_participations%ROWTYPE;
BEGIN
    v_actor := public.current_application_user_id();

    IF v_actor IS NULL THEN
        RAISE EXCEPTION 'Participation access denied.'
            USING ERRCODE = '42501';
    END IF;

    PERFORM id
    FROM public.users
    WHERE id = v_actor
    FOR UPDATE;

    IF public.current_application_user_id()
       IS DISTINCT FROM v_actor
    THEN
        RAISE EXCEPTION 'Participation access denied.'
            USING ERRCODE = '42501';
    END IF;

    SELECT p.*
    INTO v_current
    FROM public.campaign_participations p
    JOIN public.individual_profiles ip
      ON ip.identity_id = p.creator_identity_id
    WHERE p.id = p_participation_id
      AND ip.user_id = v_actor
    FOR UPDATE OF p;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Participation access denied.'
            USING ERRCODE = '42501';
    END IF;

    IF v_current.version
       IS DISTINCT FROM p_expected_version
    THEN
        RAISE EXCEPTION 'Participation changed. Refresh before retrying.'
            USING ERRCODE = '40001';
    END IF;

    IF v_current.status <> 'pending' THEN
        RAISE EXCEPTION 'Only pending claims can be withdrawn.'
            USING ERRCODE = '22023';
    END IF;

    UPDATE public.campaign_participations
    SET status = 'withdrawn',
        version = version + 1
    WHERE id = v_current.id;

    INSERT INTO public.campaign_accreditation_history (
        participation_id,
        previous_status,
        new_status,
        actor_user_id
    )
    VALUES (
        v_current.id,
        'pending',
        'withdrawn',
        v_actor
    );

    RETURN admin.creator_campaign_claim_record(
        v_current.id
    );
END;
$function$;

-- =====================================================
-- ORGANISATION PARTICIPATION DIRECTORY
-- =====================================================

CREATE FUNCTION public.get_campaign_participants(
    p_organisation_id uuid,
    p_campaign_id uuid,
    p_status public.campaign_participation_status DEFAULT NULL,
    p_limit integer DEFAULT 20,
    p_offset integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
    v_items jsonb;
BEGIN
    IF NOT admin.can_manage_organisation_campaigns(
        p_organisation_id
    ) THEN
        RAISE EXCEPTION 'Campaign management denied.'
            USING ERRCODE = '42501';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.campaigns
        WHERE id = p_campaign_id
          AND organisation_id = p_organisation_id
    ) THEN
        RAISE EXCEPTION 'Campaign access denied.'
            USING ERRCODE = '42501';
    END IF;

    IF p_limit IS NULL
       OR p_limit NOT BETWEEN 1 AND 50
       OR p_offset IS NULL
       OR p_offset NOT BETWEEN 0 AND 10000
    THEN
        RAISE EXCEPTION 'Invalid pagination.'
            USING ERRCODE = '22023';
    END IF;

    SELECT coalesce(
        jsonb_agg(
            to_jsonb(x)
            ORDER BY x.claimed_at DESC, x.id DESC
        ),
        '[]'::jsonb
    )
    INTO v_items
    FROM (
        SELECT
            p.id,
            p.campaign_id,
            p.creator_identity_id,
            CASE
                WHEN u.status = 'active'
                 AND NOT admin.is_content_restricted(
                     'identity', i.id
                 )
                THEN i.display_name
                ELSE NULL
            END AS creator_name,
            CASE
                WHEN u.status = 'active'
                 AND i.status = 'published'
                 AND i.audience = 'public'
                 AND NOT admin.is_content_restricted(
                     'identity', i.id
                 )
                THEN i.handle::text
                ELSE NULL
            END AS creator_handle,
            p.status,
            p.creator_role,
            p.contribution_description,
            p.claimed_at,
            p.reviewed_at,
            p.review_reason,
            p.version
        FROM public.campaign_participations p
        JOIN public.individual_profiles ip
          ON ip.identity_id = p.creator_identity_id
        JOIN public.identities i
          ON i.id = ip.identity_id
        JOIN public.users u
          ON u.id = ip.user_id
        WHERE p.campaign_id = p_campaign_id
          AND (
              p_status IS NULL
              OR p.status = p_status
          )
        ORDER BY p.claimed_at DESC, p.id DESC
        LIMIT p_limit OFFSET p_offset
    ) x;

    RETURN jsonb_build_object(
        'items', v_items,
        'limit', p_limit,
        'offset', p_offset,
        'total', (
            SELECT count(*)
            FROM public.campaign_participations p
            WHERE p.campaign_id = p_campaign_id
              AND (
                  p_status IS NULL
                  OR p.status = p_status
              )
        )
    );
END;
$function$;

-- =====================================================
-- APPROVE / DECLINE / REVOKE
-- =====================================================

CREATE FUNCTION public.review_campaign_claim(
    p_organisation_id uuid,
    p_campaign_id uuid,
    p_participation_id uuid,
    p_expected_version integer,
    p_status public.campaign_participation_status,
    p_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
    v_actor uuid;
    v_creator_user uuid;
    v_current public.campaign_participations%ROWTYPE;
    v_campaign public.campaigns%ROWTYPE;
    v_reason text;
    v_next_version integer;
BEGIN
    v_actor := admin.require_campaign_manager(
        p_organisation_id
    );

    v_reason := nullif(btrim(p_reason), '');

    IF p_status IS NULL
       OR p_status NOT IN (
           'accredited', 'declined', 'revoked'
       )
       OR char_length(v_reason) > 1000
    THEN
        RAISE EXCEPTION 'Invalid accreditation decision.'
            USING ERRCODE = '22023';
    END IF;

    IF p_status IN ('declined', 'revoked')
       AND coalesce(char_length(v_reason), 0) < 10
    THEN
        RAISE EXCEPTION 'Provide a reason of at least 10 characters.'
            USING ERRCODE = '22023';
    END IF;

    SELECT *
    INTO v_campaign
    FROM public.campaigns
    WHERE id = p_campaign_id
      AND organisation_id = p_organisation_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Campaign access denied.'
            USING ERRCODE = '42501';
    END IF;

    SELECT p.*
    INTO v_current
    FROM public.campaign_participations p
    WHERE p.id = p_participation_id
      AND p.campaign_id = p_campaign_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Participation access denied.'
            USING ERRCODE = '42501';
    END IF;

    IF v_current.version
       IS DISTINCT FROM p_expected_version
    THEN
        RAISE EXCEPTION 'Participation changed. Refresh before retrying.'
            USING ERRCODE = '40001';
    END IF;

    IF NOT (
        (
            v_current.status = 'pending'
            AND p_status IN ('accredited', 'declined')
        )
        OR (
            v_current.status = 'accredited'
            AND p_status = 'revoked'
        )
    ) THEN
        RAISE EXCEPTION 'Invalid accreditation transition.'
            USING ERRCODE = '22023';
    END IF;

    SELECT user_id
    INTO v_creator_user
    FROM public.individual_profiles
    WHERE identity_id = v_current.creator_identity_id;

    IF v_creator_user IS NULL
       OR v_creator_user = v_actor
    THEN
        RAISE EXCEPTION 'Self-review is prohibited.'
            USING ERRCODE = '42501';
    END IF;

    IF p_status = 'accredited' THEN

        IF v_campaign.status <> 'published' THEN
            RAISE EXCEPTION 'Campaign is unavailable for accreditation.'
                USING ERRCODE = '22023';
        END IF;

        IF EXISTS (
            SELECT 1
            FROM public.organisation_members m
            WHERE m.organisation_id = p_organisation_id
              AND m.user_id = v_creator_user
              AND m.role IN ('owner', 'admin')
              AND m.status = 'active'
        ) THEN
            RAISE EXCEPTION 'Manager accreditation is prohibited.'
                USING ERRCODE = '42501';
        END IF;

        IF NOT EXISTS (
            SELECT 1
            FROM public.individual_profiles ip
            JOIN public.identities i
              ON i.id = ip.identity_id
            JOIN public.users u
              ON u.id = ip.user_id
            WHERE ip.identity_id =
                  v_current.creator_identity_id
              AND u.status = 'active'
              AND i.status = 'published'
              AND NOT admin.is_content_restricted(
                  'identity', i.id
              )
        ) THEN
            RAISE EXCEPTION 'Creator is not eligible for accreditation.'
                USING ERRCODE = '42501';
        END IF;
    END IF;

    UPDATE public.campaign_participations
    SET status = p_status,
        reviewed_by = v_actor,
        reviewed_at = now(),
        review_reason = v_reason,
        version = version + 1
    WHERE id = v_current.id
    RETURNING version INTO v_next_version;

    INSERT INTO public.campaign_accreditation_history (
        participation_id,
        previous_status,
        new_status,
        actor_user_id,
        reason
    )
    VALUES (
        v_current.id,
        v_current.status,
        p_status,
        v_actor,
        v_reason
    );

    RETURN jsonb_build_object(
        'id', v_current.id,
        'campaign_id', p_campaign_id,
        'status', p_status,
        'version', v_next_version
    );
END;
$function$;

-- =====================================================
-- FUNCTION PRIVILEGES
-- =====================================================

REVOKE ALL ON FUNCTION
    admin.creator_campaign_claim_record(uuid)
FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION
    public.claim_campaign(text,text,text),
    public.get_my_campaign_claims(integer,integer),
    public.withdraw_campaign_claim(uuid,integer),
    public.get_campaign_participants(
        uuid,uuid,public.campaign_participation_status,
        integer,integer
    ),
    public.review_campaign_claim(
        uuid,uuid,uuid,integer,
        public.campaign_participation_status,text
    )
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION
    public.claim_campaign(text,text,text),
    public.get_my_campaign_claims(integer,integer),
    public.withdraw_campaign_claim(uuid,integer),
    public.get_campaign_participants(
        uuid,uuid,public.campaign_participation_status,
        integer,integer
    ),
    public.review_campaign_claim(
        uuid,uuid,uuid,integer,
        public.campaign_participation_status,text
    )
TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
