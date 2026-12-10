BEGIN;

-- =====================================================
-- ONE-WAY FOLLOWING RELATIONSHIPS
-- =====================================================

CREATE TABLE public.identity_follows (
    follower_identity_id uuid NOT NULL
        REFERENCES public.identities(id)
        ON DELETE CASCADE,

    followed_identity_id uuid NOT NULL
        REFERENCES public.identities(id)
        ON DELETE CASCADE,

    created_at timestamptz NOT NULL
        DEFAULT clock_timestamp(),

    PRIMARY KEY (
        follower_identity_id,
        followed_identity_id
    ),

    CHECK (
        follower_identity_id <> followed_identity_id
    )
);

CREATE INDEX identity_follows_incoming_idx
ON public.identity_follows (
    followed_identity_id,
    created_at DESC,
    follower_identity_id
);

-- =====================================================
-- MUTUAL PROFESSIONAL CONNECTIONS
-- =====================================================

CREATE TABLE public.identity_connections (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    identity_a_id uuid NOT NULL
        REFERENCES public.identities(id)
        ON DELETE CASCADE,

    identity_b_id uuid NOT NULL
        REFERENCES public.identities(id)
        ON DELETE CASCADE,

    requester_identity_id uuid NOT NULL
        REFERENCES public.identities(id)
        ON DELETE CASCADE,

    status text NOT NULL DEFAULT 'pending',

    version integer NOT NULL DEFAULT 1,

    requested_at timestamptz NOT NULL
        DEFAULT clock_timestamp(),

    responded_at timestamptz,

    updated_at timestamptz NOT NULL
        DEFAULT clock_timestamp(),

    UNIQUE (identity_a_id, identity_b_id),

    CHECK (identity_a_id < identity_b_id),

    CHECK (
        requester_identity_id IN (
            identity_a_id,
            identity_b_id
        )
    ),

    CHECK (
        status IN (
            'pending',
            'accepted',
            'declined',
            'cancelled',
            'disconnected'
        )
    ),

    CHECK (version >= 1),

    CHECK (
        (
            status = 'pending'
            AND responded_at IS NULL
        )
        OR
        (
            status <> 'pending'
            AND responded_at IS NOT NULL
        )
    )
);

CREATE INDEX identity_connections_a_idx
ON public.identity_connections (
    identity_a_id,
    status,
    updated_at DESC
);

CREATE INDEX identity_connections_b_idx
ON public.identity_connections (
    identity_b_id,
    status,
    updated_at DESC
);

-- =====================================================
-- DATABASE SECURITY
-- =====================================================

ALTER TABLE public.identity_follows
ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.identity_connections
ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
    public.identity_follows,
    public.identity_connections
FROM PUBLIC, anon, authenticated, service_role;

-- =====================================================
-- INTERNAL ACTOR AUTHORIZATION
-- =====================================================

CREATE FUNCTION admin.get_social_actor()
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE

    v_user_id uuid;

    v_identity_id uuid;

BEGIN

    v_user_id :=
        public.current_application_user_id();

    IF v_user_id IS NULL THEN

        RAISE EXCEPTION 'Active account required.'
            USING ERRCODE = '42501';

    END IF;

    SELECT i.id
    INTO v_identity_id

    FROM public.individual_profiles p

    JOIN public.identities i
        ON i.id = p.identity_id

    WHERE p.user_id = v_user_id

      AND i.kind = 'individual'

      AND i.status <> 'archived';

    IF NOT FOUND THEN

        RAISE EXCEPTION
            'A professional identity is required.'
            USING ERRCODE = '42501';

    END IF;

    RETURN v_identity_id;

END;

$function$;

-- =====================================================
-- INTERNAL PAIR-LEVEL SERIALIZATION
-- =====================================================

CREATE FUNCTION admin.lock_social_pair(
    p_first_identity_id uuid,
    p_second_identity_id uuid
)
RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$

BEGIN

    IF p_first_identity_id IS NULL

       OR p_second_identity_id IS NULL

       OR p_first_identity_id =
           p_second_identity_id THEN

        RAISE EXCEPTION 'Invalid relationship.'
            USING ERRCODE = '22023';

    END IF;

    PERFORM pg_catalog.pg_advisory_xact_lock(

        pg_catalog.hashtextextended(

            'ratecard-social:' ||

            least(
                p_first_identity_id,
                p_second_identity_id
            )::text ||

            ':' ||

            greatest(
                p_first_identity_id,
                p_second_identity_id
            )::text,

            0::bigint

        )

    );

END;

$function$;

-- =====================================================
-- FOLLOW / UNFOLLOW
-- =====================================================

CREATE FUNCTION public.set_identity_follow(
    p_target_identity_id uuid,
    p_follow boolean
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE

    v_actor uuid;

BEGIN

    v_actor := admin.get_social_actor();

    PERFORM admin.lock_social_pair(
        v_actor,
        p_target_identity_id
    );

    IF admin.get_social_actor() <> v_actor THEN

        RAISE EXCEPTION 'Identity has changed.'
            USING ERRCODE = '42501';

    END IF;

    IF p_follow IS NULL THEN

        RAISE EXCEPTION 'Follow action required.'
            USING ERRCODE = '22023';

    END IF;

    IF p_follow THEN

        IF public.is_identity_public(v_actor)
            IS NOT TRUE THEN

            RAISE EXCEPTION
                'Publish your public professional profile first.'
                USING ERRCODE = '42501';

        END IF;

        IF public.is_identity_public(
            p_target_identity_id
        ) IS NOT TRUE THEN

            RAISE EXCEPTION 'Profile unavailable.'
                USING ERRCODE = 'P0002';

        END IF;

        INSERT INTO public.identity_follows (
            follower_identity_id,
            followed_identity_id
        )
        VALUES (
            v_actor,
            p_target_identity_id
        )
        ON CONFLICT DO NOTHING;

    ELSE

        DELETE FROM public.identity_follows f

        WHERE f.follower_identity_id = v_actor

          AND f.followed_identity_id =
              p_target_identity_id;

    END IF;

    RETURN jsonb_build_object(

        'target_identity_id',
            p_target_identity_id,

        'following',
            p_follow

    );

END;

$function$;

-- =====================================================
-- SEND CONNECTION REQUEST
-- =====================================================

CREATE FUNCTION public.request_identity_connection(
    p_target_identity_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE

    v_actor uuid;

    v_a uuid;

    v_b uuid;

    v_connection public.identity_connections%ROWTYPE;

BEGIN

    v_actor := admin.get_social_actor();

    PERFORM admin.lock_social_pair(
        v_actor,
        p_target_identity_id
    );

    IF admin.get_social_actor() <> v_actor THEN

        RAISE EXCEPTION 'Identity has changed.'
            USING ERRCODE = '42501';

    END IF;

    IF public.is_identity_public(v_actor)
        IS NOT TRUE THEN

        RAISE EXCEPTION
            'Publish your public professional profile first.'
            USING ERRCODE = '42501';

    END IF;

    IF public.is_identity_public(
        p_target_identity_id
    ) IS NOT TRUE THEN

        RAISE EXCEPTION 'Profile unavailable.'
            USING ERRCODE = 'P0002';

    END IF;

    v_a := least(
        v_actor,
        p_target_identity_id
    );

    v_b := greatest(
        v_actor,
        p_target_identity_id
    );

    SELECT c.*
    INTO v_connection

    FROM public.identity_connections c

    WHERE c.identity_a_id = v_a

      AND c.identity_b_id = v_b

    FOR UPDATE;

    IF NOT FOUND THEN

        INSERT INTO public.identity_connections (
            identity_a_id,
            identity_b_id,
            requester_identity_id
        )
        VALUES (
            v_a,
            v_b,
            v_actor
        )
        RETURNING * INTO v_connection;

    ELSE

        IF v_connection.status = 'accepted' THEN

            RAISE EXCEPTION
                'You are already connected.'
                USING ERRCODE = '22023';

        END IF;

        IF v_connection.status = 'pending' THEN

            RAISE EXCEPTION
                'A connection request is already pending.'
                USING ERRCODE = '23505';

        END IF;

        -- Prevent repeated requests immediately
        -- following rejection or cancellation.

        IF v_connection.updated_at >
            clock_timestamp() - interval '24 hours' THEN

            RAISE EXCEPTION
                'Please wait before requesting this connection again.'
                USING ERRCODE = '22023';

        END IF;

        UPDATE public.identity_connections c

        SET
            requester_identity_id = v_actor,

            status = 'pending',

            requested_at = clock_timestamp(),

            responded_at = NULL,

            updated_at = clock_timestamp(),

            version = c.version + 1

        WHERE c.id = v_connection.id

        RETURNING * INTO v_connection;

    END IF;

    RETURN jsonb_build_object(

        'connection_id', v_connection.id,

        'status', v_connection.status,

        'version', v_connection.version

    );

END;

$function$;

-- =====================================================
-- CONNECTION STATE TRANSITIONS
-- =====================================================

CREATE FUNCTION public.manage_identity_connection(
    p_connection_id uuid,
    p_expected_version integer,
    p_action text
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE

    v_actor uuid;

    v_target uuid;

    v_connection public.identity_connections%ROWTYPE;

    v_status text;

BEGIN

    v_actor := admin.get_social_actor();

    SELECT c.*
    INTO v_connection

    FROM public.identity_connections c

    WHERE c.id = p_connection_id

      AND v_actor IN (
          c.identity_a_id,
          c.identity_b_id
      );

    IF NOT FOUND THEN

        RAISE EXCEPTION 'Relationship access denied.'
            USING ERRCODE = '42501';

    END IF;

    v_target := CASE

        WHEN v_connection.identity_a_id = v_actor

        THEN v_connection.identity_b_id

        ELSE v_connection.identity_a_id

    END;

    PERFORM admin.lock_social_pair(
        v_actor,
        v_target
    );

    IF admin.get_social_actor() <> v_actor THEN

        RAISE EXCEPTION 'Identity has changed.'
            USING ERRCODE = '42501';

    END IF;

    SELECT c.*
    INTO v_connection

    FROM public.identity_connections c

    WHERE c.id = p_connection_id

      AND v_actor IN (
          c.identity_a_id,
          c.identity_b_id
      )

    FOR UPDATE;

    IF NOT FOUND THEN

        RAISE EXCEPTION 'Relationship unavailable.'
            USING ERRCODE = 'P0002';

    END IF;

    IF p_expected_version IS NULL

       OR v_connection.version <>
           p_expected_version THEN

        RAISE EXCEPTION
            'Relationship has changed. Refresh and try again.'
            USING ERRCODE = '40001';

    END IF;

    CASE p_action

        WHEN 'accept' THEN

            IF v_connection.status <> 'pending'

               OR v_connection.requester_identity_id =
                   v_actor THEN

                RAISE EXCEPTION
                    'Only the recipient can accept this request.'
                    USING ERRCODE = '42501';

            END IF;

            IF public.is_identity_public(v_actor)
                IS NOT TRUE

               OR public.is_identity_public(v_target)
                  IS NOT TRUE THEN

                RAISE EXCEPTION
                    'A professional profile is unavailable.'
                    USING ERRCODE = '22023';

            END IF;

            v_status := 'accepted';

        WHEN 'decline' THEN

            IF v_connection.status <> 'pending'

               OR v_connection.requester_identity_id =
                   v_actor THEN

                RAISE EXCEPTION
                    'Only the recipient can decline this request.'
                    USING ERRCODE = '42501';

            END IF;

            v_status := 'declined';

        WHEN 'cancel' THEN

            IF v_connection.status <> 'pending'

               OR v_connection.requester_identity_id <>
                   v_actor THEN

                RAISE EXCEPTION
                    'Only the requester can cancel this request.'
                    USING ERRCODE = '42501';

            END IF;

            v_status := 'cancelled';

        WHEN 'disconnect' THEN

            IF v_connection.status <> 'accepted' THEN

                RAISE EXCEPTION
                    'An accepted connection is required.'
                    USING ERRCODE = '22023';

            END IF;

            v_status := 'disconnected';

        ELSE

            RAISE EXCEPTION
                'Invalid relationship action.'
                USING ERRCODE = '22023';

    END CASE;

    UPDATE public.identity_connections c

    SET
        status = v_status,

        version = c.version + 1,

        responded_at = clock_timestamp(),

        updated_at = clock_timestamp()

    WHERE c.id = v_connection.id

    RETURNING * INTO v_connection;

    RETURN jsonb_build_object(

        'connection_id', v_connection.id,

        'status', v_connection.status,

        'version', v_connection.version

    );

END;

$function$;

-- =====================================================
-- VIEW PROFESSIONAL RELATIONSHIP STATE
-- =====================================================

CREATE FUNCTION public.get_identity_relationship(
    p_target_identity_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE

    v_actor uuid;

    v_connection public.identity_connections%ROWTYPE;

    v_followers bigint;

    v_following bigint;

    v_connections bigint;

BEGIN

    v_actor := admin.get_social_actor();

    IF public.is_identity_public(
        p_target_identity_id
    ) IS NOT TRUE THEN

        RETURN NULL;

    END IF;

    SELECT count(*)
    INTO v_followers

    FROM public.identity_follows f

    WHERE f.followed_identity_id =
        p_target_identity_id

      AND public.is_identity_public(
          f.follower_identity_id
      );

    SELECT count(*)
    INTO v_following

    FROM public.identity_follows f

    WHERE f.follower_identity_id =
        p_target_identity_id

      AND public.is_identity_public(
          f.followed_identity_id
      );

    SELECT count(*)
    INTO v_connections

    FROM public.identity_connections c

    WHERE c.status = 'accepted'

      AND p_target_identity_id IN (
          c.identity_a_id,
          c.identity_b_id
      )

      AND public.is_identity_public(

          CASE

              WHEN c.identity_a_id =
                  p_target_identity_id

              THEN c.identity_b_id

              ELSE c.identity_a_id

          END

      );

    SELECT c.*
    INTO v_connection

    FROM public.identity_connections c

    WHERE c.identity_a_id = least(
        v_actor,
        p_target_identity_id
    )

      AND c.identity_b_id = greatest(
          v_actor,
          p_target_identity_id
      );

    RETURN jsonb_build_object(

        'identity_id', p_target_identity_id,

        'is_self',
            v_actor = p_target_identity_id,

        'followers_count', v_followers,

        'following_count', v_following,

        'connections_count', v_connections,

        'viewer_follows',

            EXISTS (

                SELECT 1
                FROM public.identity_follows f

                WHERE f.follower_identity_id =
                    v_actor

                  AND f.followed_identity_id =
                      p_target_identity_id

            ),

        'connection_status',

            CASE

                WHEN v_connection.status = 'pending'

                THEN CASE

                    WHEN v_connection.requester_identity_id =
                        v_actor

                    THEN 'outgoing_pending'

                    ELSE 'incoming_pending'

                END

                WHEN v_connection.status = 'accepted'

                THEN 'connected'

                ELSE 'none'

            END,

        'connection_id',

            CASE

                WHEN v_connection.status IN (
                    'pending',
                    'accepted'
                )

                THEN v_connection.id

                ELSE NULL

            END,

        'connection_version',

            CASE

                WHEN v_connection.status IN (
                    'pending',
                    'accepted'
                )

                THEN v_connection.version

                ELSE NULL

            END

    );

END;

$function$;

-- =====================================================
-- OWNER NETWORK RETRIEVAL
-- =====================================================

CREATE FUNCTION public.get_my_network(
    p_view text DEFAULT 'connections',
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

    IF p_view IS NULL

       OR p_view NOT IN (
           'followers',
           'following',
           'connections',
           'incoming',
           'outgoing'
       ) THEN

        RAISE EXCEPTION 'Invalid network view.'
            USING ERRCODE = '22023';

    END IF;

    IF p_limit IS NULL

       OR p_limit NOT BETWEEN 1 AND 100

       OR p_offset IS NULL

       OR p_offset NOT BETWEEN 0 AND 10000 THEN

        RAISE EXCEPTION 'Invalid pagination.'
            USING ERRCODE = '22023';

    END IF;

    RETURN (

        WITH relationships AS (

            SELECT

                f.follower_identity_id AS other_id,

                NULL::uuid AS connection_id,

                NULL::integer AS version,

                f.created_at AS relationship_at

            FROM public.identity_follows f

            WHERE p_view = 'followers'

              AND f.followed_identity_id = v_actor

            UNION ALL

            SELECT

                f.followed_identity_id,

                NULL::uuid,

                NULL::integer,

                f.created_at

            FROM public.identity_follows f

            WHERE p_view = 'following'

              AND f.follower_identity_id = v_actor

            UNION ALL

            SELECT

                CASE

                    WHEN c.identity_a_id = v_actor

                    THEN c.identity_b_id

                    ELSE c.identity_a_id

                END,

                c.id,

                c.version,

                c.updated_at

            FROM public.identity_connections c

            WHERE v_actor IN (
                c.identity_a_id,
                c.identity_b_id
            )

              AND (

                  (
                      p_view = 'connections'

                      AND c.status = 'accepted'
                  )

                  OR

                  (
                      p_view = 'incoming'

                      AND c.status = 'pending'

                      AND c.requester_identity_id <>
                          v_actor
                  )

                  OR

                  (
                      p_view = 'outgoing'

                      AND c.status = 'pending'

                      AND c.requester_identity_id =
                          v_actor
                  )

              )

        )

        SELECT coalesce(

            jsonb_agg(

                q.record

                ORDER BY
                    q.relationship_at DESC,
                    q.other_id

            ),

            '[]'::jsonb

        )

        FROM (

            SELECT

                r.other_id,

                r.relationship_at,

                jsonb_build_object(

                    'identity_id', i.id,

                    'handle', i.handle::text,

                    'display_name', i.display_name,

                    'headline', p.headline,

                    'connection_id', r.connection_id,

                    'version', r.version,

                    'relationship_at', r.relationship_at

                ) AS record

            FROM relationships r

            JOIN public.identities i

                ON i.id = r.other_id

            JOIN public.individual_profiles p

                ON p.identity_id = i.id

            WHERE public.is_identity_public(i.id)

            ORDER BY

                r.relationship_at DESC,

                r.other_id

            LIMIT p_limit

            OFFSET p_offset

        ) q

    );

END;

$function$;

-- =====================================================
-- INTERNAL FUNCTION PERMISSIONS
-- =====================================================

REVOKE ALL ON FUNCTION

    admin.get_social_actor(),

    admin.lock_social_pair(uuid, uuid)

FROM PUBLIC, anon, authenticated, service_role;

-- =====================================================
-- SOCIAL RPC PERMISSIONS
-- =====================================================

REVOKE ALL ON FUNCTION

    public.set_identity_follow(uuid, boolean),

    public.request_identity_connection(uuid),

    public.manage_identity_connection(
        uuid, integer, text
    ),

    public.get_identity_relationship(uuid),

    public.get_my_network(
        text, integer, integer
    )

FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION

    public.set_identity_follow(uuid, boolean),

    public.request_identity_connection(uuid),

    public.manage_identity_connection(
        uuid, integer, text
    ),

    public.get_identity_relationship(uuid),

    public.get_my_network(
        text, integer, integer
    )

TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
