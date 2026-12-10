BEGIN;

-- =====================================================
-- BLOCK RELATIONSHIPS
-- =====================================================

CREATE TABLE public.identity_blocks (

    blocker_identity_id uuid NOT NULL
        REFERENCES public.identities(id)
        ON DELETE CASCADE,

    blocked_identity_id uuid NOT NULL
        REFERENCES public.identities(id)
        ON DELETE CASCADE,

    blocked_display_name text,

    created_at timestamptz NOT NULL
        DEFAULT clock_timestamp(),

    PRIMARY KEY (
        blocker_identity_id,
        blocked_identity_id
    ),

    CHECK (
        blocker_identity_id <> blocked_identity_id
    )
);

CREATE INDEX identity_blocks_reverse_idx

ON public.identity_blocks (
    blocked_identity_id,
    blocker_identity_id
);

ALTER TABLE public.identity_blocks
ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.identity_blocks
FROM PUBLIC, anon, authenticated, service_role;

-- =====================================================
-- INTERNAL PAIR BLOCK EVALUATION
-- =====================================================

CREATE FUNCTION admin.is_social_pair_blocked(
    p_first_identity_id uuid,
    p_second_identity_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

    SELECT EXISTS (

        SELECT 1

        FROM public.identity_blocks b

        WHERE (

            b.blocker_identity_id =
                p_first_identity_id

            AND b.blocked_identity_id =
                p_second_identity_id

        )

        OR (

            b.blocker_identity_id =
                p_second_identity_id

            AND b.blocked_identity_id =
                p_first_identity_id

        )

    );

$function$;

-- =====================================================
-- VIEWER-SPECIFIC BLOCK EVALUATION
-- =====================================================

CREATE FUNCTION admin.is_identity_blocked_for_viewer(
    p_identity_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

    SELECT EXISTS (

        SELECT 1

        FROM public.users u

        JOIN public.individual_profiles p
            ON p.user_id = u.id

        WHERE u.auth_subject = auth.uid()

          AND admin.is_social_pair_blocked(
              p.identity_id,
              p_identity_id
          )

    );

$function$;

-- =====================================================
-- EXTEND EXISTING PUBLIC VISIBILITY
-- =====================================================
-- Preserve publication, eligibility and moderation
-- requirements while adding viewer-specific blocking.

CREATE OR REPLACE FUNCTION public.is_identity_public(
    p_identity_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

    SELECT EXISTS (

        SELECT 1

        FROM public.identities i

        JOIN public.individual_profiles ip
            ON ip.identity_id = i.id

        JOIN public.users u
            ON u.id = ip.user_id

        WHERE i.id = p_identity_id

          AND i.kind = 'individual'

          AND i.status = 'published'

          AND i.audience = 'public'

          AND u.status = 'active'

          AND NOT admin.is_content_restricted(
              'identity',
              i.id
          )

          AND NOT admin.is_identity_blocked_for_viewer(
              i.id
          )

    );

$function$;

-- =====================================================
-- PROTECT COMMERCIAL ACCESS APPROVAL
-- =====================================================

CREATE FUNCTION admin.prevent_blocked_rate_card_grant()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE

    v_owner_identity_id uuid;

    v_requester_identity_id uuid;

BEGIN

    SELECT
        c.identity_id,
        p.identity_id

    INTO
        v_owner_identity_id,
        v_requester_identity_id

    FROM public.rate_card_access_requests r

    JOIN public.rate_cards c
        ON c.id = r.rate_card_id

    JOIN public.individual_profiles p
        ON p.user_id = r.requester_user_id

    WHERE r.id = NEW.request_id;

    IF NOT FOUND THEN

        RAISE EXCEPTION 'Request unavailable.'
            USING ERRCODE = '42501';

    END IF;

    IF admin.is_social_pair_blocked(
        v_owner_identity_id,
        v_requester_identity_id
    ) THEN

        RAISE EXCEPTION 'Request unavailable.'
            USING ERRCODE = '42501';

    END IF;

    RETURN NEW;

END;

$function$;

CREATE TRIGGER prevent_blocked_rate_card_grant

BEFORE INSERT

ON public.rate_card_access_grants

FOR EACH ROW

EXECUTE FUNCTION admin.prevent_blocked_rate_card_grant();

-- =====================================================
-- ADDITIONAL COMMERCIAL AUTHORIZATION CHECK
-- =====================================================

CREATE OR REPLACE FUNCTION admin.has_rate_card_access(
    p_rate_card_id uuid,
    p_requester_user_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

    SELECT EXISTS (

        SELECT 1

        FROM public.rate_card_access_requests r

        JOIN public.rate_card_access_grants g
            ON g.request_id = r.id

        JOIN public.users u
            ON u.id = r.requester_user_id

        JOIN public.individual_profiles p
            ON p.user_id = u.id

        JOIN public.rate_cards c
            ON c.id = r.rate_card_id

        WHERE r.rate_card_id = p_rate_card_id

          AND r.requester_user_id =
              p_requester_user_id

          AND r.status = 'approved'

          AND u.status = 'active'

          AND g.revoked_at IS NULL

          AND (

              g.expires_at IS NULL

              OR g.expires_at >
                  statement_timestamp()

          )

          AND NOT admin.is_social_pair_blocked(
              c.identity_id,
              p.identity_id
          )

    );

$function$;

-- =====================================================
-- EXTEND COMMERCIAL REVOCATION REASONS
-- =====================================================

ALTER TABLE public.rate_card_access_grants

DROP CONSTRAINT
    rate_card_access_grants_revocation_reason_check;

ALTER TABLE public.rate_card_access_grants

ADD CONSTRAINT
    rate_card_access_grants_revocation_reason_check

CHECK (

    revocation_reason IS NULL

    OR revocation_reason IN (
        'owner_revoked',
        'publication_changed',
        'social_block'
    )

);

-- =====================================================
-- BLOCK / UNBLOCK
-- =====================================================

CREATE FUNCTION public.set_identity_block(
    p_target_identity_id uuid,
    p_block boolean
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE

    v_actor uuid;

    v_actor_user uuid;

    v_target_user uuid;

    v_display_name text;

    v_now timestamptz;

    v_follow_count integer := 0;

    v_connection_count integer := 0;

    v_grant_count integer := 0;

    v_request_count integer := 0;

BEGIN

    v_actor := admin.get_social_actor();

    IF p_block IS NULL THEN

        RAISE EXCEPTION 'Block action required.'
            USING ERRCODE = '22023';

    END IF;

    -- Shared with Follow and Connect mutations.

    PERFORM admin.lock_social_pair(
        v_actor,
        p_target_identity_id
    );

    -- Serialize against commercial operations.
    -- Acquire identity rows in deterministic order.

    PERFORM i.id

    FROM public.identities i

    WHERE i.id IN (
        v_actor,
        p_target_identity_id
    )

    ORDER BY i.id

    FOR UPDATE;

    IF admin.get_social_actor() <> v_actor THEN

        RAISE EXCEPTION 'Identity has changed.'
            USING ERRCODE = '42501';

    END IF;

    v_actor_user :=
        public.current_application_user_id();

    SELECT p.user_id

    INTO v_target_user

    FROM public.individual_profiles p

    WHERE p.identity_id = p_target_identity_id;

    IF NOT FOUND THEN

        RAISE EXCEPTION 'Profile unavailable.'
            USING ERRCODE = 'P0002';

    END IF;

    IF NOT p_block THEN

        DELETE FROM public.identity_blocks b

        WHERE b.blocker_identity_id = v_actor

          AND b.blocked_identity_id =
              p_target_identity_id;

        RETURN jsonb_build_object(

            'target_identity_id',
                p_target_identity_id,

            'blocked', false

        );

    END IF;

    -- Capture a display name only if the target
    -- was legitimately visible to this viewer.

    IF public.is_identity_public(
        p_target_identity_id
    ) THEN

        SELECT i.display_name

        INTO v_display_name

        FROM public.identities i

        WHERE i.id = p_target_identity_id;

    END IF;

    v_now := clock_timestamp();

    INSERT INTO public.identity_blocks (

        blocker_identity_id,

        blocked_identity_id,

        blocked_display_name,

        created_at

    )

    VALUES (

        v_actor,

        p_target_identity_id,

        v_display_name,

        v_now

    )

    ON CONFLICT DO NOTHING;

    -- Remove follows in both directions.

    DELETE FROM public.identity_follows f

    WHERE (

        f.follower_identity_id = v_actor

        AND f.followed_identity_id =
            p_target_identity_id

    )

    OR (

        f.follower_identity_id =
            p_target_identity_id

        AND f.followed_identity_id = v_actor

    );

    GET DIAGNOSTICS
        v_follow_count = ROW_COUNT;

    -- Terminate pending and accepted connections.

    UPDATE public.identity_connections c

    SET

        status = CASE

            WHEN c.status = 'accepted'

            THEN 'disconnected'

            ELSE 'cancelled'

        END,

        version = c.version + 1,

        responded_at = v_now,

        updated_at = v_now

    WHERE c.identity_a_id = least(
        v_actor,
        p_target_identity_id
    )

      AND c.identity_b_id = greatest(
          v_actor,
          p_target_identity_id
      )

      AND c.status IN (
          'pending',
          'accepted'
      );

    GET DIAGNOSTICS
        v_connection_count = ROW_COUNT;

    -- Revoke commercial grants in both directions.

    UPDATE public.rate_card_access_grants g

    SET

        revoked_at = v_now,

        revoked_by = v_actor_user,

        revocation_reason = 'social_block'

    FROM public.rate_card_access_requests r

    JOIN public.rate_cards c
        ON c.id = r.rate_card_id

    WHERE g.request_id = r.id

      AND g.revoked_at IS NULL

      AND (

          (

              c.identity_id = v_actor

              AND r.requester_user_id =
                  v_target_user

          )

          OR (

              c.identity_id =
                  p_target_identity_id

              AND r.requester_user_id =
                  v_actor_user

          )

      );

    GET DIAGNOSTICS
        v_grant_count = ROW_COUNT;

    -- Cancel pending commercial requests.

    UPDATE public.rate_card_access_requests r

    SET

        status = 'cancelled',

        responded_at = v_now,

        responded_by = v_actor_user,

        version = r.version + 1

    FROM public.rate_cards c

    WHERE c.id = r.rate_card_id

      AND r.status = 'pending'

      AND (

          (

              c.identity_id = v_actor

              AND r.requester_user_id =
                  v_target_user

          )

          OR (

              c.identity_id =
                  p_target_identity_id

              AND r.requester_user_id =
                  v_actor_user

          )

      );

    GET DIAGNOSTICS
        v_request_count = ROW_COUNT;

    -- Do not return relationship cleanup counts
    -- to the client unnecessarily.

    RETURN jsonb_build_object(

        'target_identity_id',
            p_target_identity_id,

        'blocked', true

    );

END;

$function$;

-- =====================================================
-- OWNER BLOCK LIST
-- =====================================================

CREATE FUNCTION public.get_my_blocked_identities(
    p_limit integer DEFAULT 50,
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

BEGIN

    v_actor := admin.get_social_actor();

    IF p_limit IS NULL

       OR p_limit NOT BETWEEN 1 AND 100

       OR p_offset IS NULL

       OR p_offset NOT BETWEEN 0 AND 10000 THEN

        RAISE EXCEPTION 'Invalid pagination.'
            USING ERRCODE = '22023';

    END IF;

    RETURN (

        SELECT coalesce(

            jsonb_agg(

                jsonb_build_object(

                    'identity_id',
                        q.blocked_identity_id,

                    'display_name',

                        coalesce(
                            q.blocked_display_name,
                            'Blocked account'
                        ),

                    'blocked_at',
                        q.created_at

                )

                ORDER BY

                    q.created_at DESC,

                    q.blocked_identity_id

            ),

            '[]'::jsonb

        )

        FROM (

            SELECT b.*

            FROM public.identity_blocks b

            WHERE b.blocker_identity_id = v_actor

            ORDER BY

                b.created_at DESC,

                b.blocked_identity_id

            LIMIT p_limit

            OFFSET p_offset

        ) q

    );

END;

$function$;

-- =====================================================
-- FUNCTION SECURITY
-- =====================================================

REVOKE ALL ON FUNCTION

    admin.is_social_pair_blocked(uuid, uuid),

    admin.is_identity_blocked_for_viewer(uuid),

    admin.prevent_blocked_rate_card_grant(),

    admin.has_rate_card_access(uuid, uuid)

FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION

    public.set_identity_block(uuid, boolean),

    public.get_my_blocked_identities(
        integer, integer
    )

FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION

    public.set_identity_block(uuid, boolean),

    public.get_my_blocked_identities(
        integer, integer
    )

TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
