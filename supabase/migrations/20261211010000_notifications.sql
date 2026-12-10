BEGIN;

CREATE TYPE public.notification_kind AS ENUM (
    'follow',
    'connection_requested',
    'connection_accepted',
    'post_reaction',
    'post_comment',
    'comment_reply',
    'rate_card_requested',
    'rate_card_approved',
    'rate_card_declined'
);

CREATE TABLE public.notifications (

    id uuid PRIMARY KEY
        DEFAULT gen_random_uuid(),

    recipient_identity_id uuid NOT NULL
        REFERENCES public.identities(id)
        ON DELETE CASCADE,

    actor_identity_id uuid NOT NULL
        REFERENCES public.identities(id)
        ON DELETE CASCADE,

    kind public.notification_kind NOT NULL,

    target_id uuid NOT NULL,

    event_key text NOT NULL,

    reaction public.studio_reaction_type,

    created_at timestamptz NOT NULL
        DEFAULT clock_timestamp(),

    read_at timestamptz,

    UNIQUE (
        recipient_identity_id,
        event_key
    ),

    CHECK (
        recipient_identity_id <>
        actor_identity_id
    ),

    CHECK (
        char_length(event_key)
        BETWEEN 1 AND 250
    ),

    CHECK (
        (kind = 'post_reaction')
        = (reaction IS NOT NULL)
    )

);

CREATE INDEX notifications_recipient_idx

ON public.notifications (
    recipient_identity_id,
    created_at DESC,
    id DESC
);

CREATE INDEX notifications_unread_idx

ON public.notifications (
    recipient_identity_id,
    created_at DESC
)

WHERE read_at IS NULL;

CREATE INDEX notifications_actor_idx

ON public.notifications (
    actor_identity_id
);

ALTER TABLE public.notifications
ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.notifications

FROM PUBLIC, anon, authenticated, service_role;

-- =====================================================
-- INTERNAL EVENT DISPATCH
-- =====================================================

CREATE FUNCTION admin.emit_notification(

    p_recipient uuid,

    p_actor uuid,

    p_kind public.notification_kind,

    p_target uuid,

    p_event_key text,

    p_reaction public.studio_reaction_type
        DEFAULT NULL

)
RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$

BEGIN

    IF p_recipient IS NULL

       OR p_actor IS NULL

       OR p_recipient = p_actor

       OR p_target IS NULL THEN

        RETURN;

    END IF;

    IF admin.is_social_pair_blocked(
        p_recipient,
        p_actor
    ) THEN

        RETURN;

    END IF;

    INSERT INTO public.notifications (

        recipient_identity_id,
        actor_identity_id,
        kind,
        target_id,
        event_key,
        reaction

    )

    VALUES (

        p_recipient,
        p_actor,
        p_kind,
        p_target,
        p_event_key,
        p_reaction

    )

    ON CONFLICT (
        recipient_identity_id,
        event_key
    )

    DO NOTHING;

END;

$function$;

-- =====================================================
-- FOLLOW NOTIFICATIONS
-- =====================================================

CREATE FUNCTION admin.notify_studio_follow()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$

BEGIN

    PERFORM admin.emit_notification(

        NEW.followed_identity_id,

        NEW.follower_identity_id,

        'follow',

        NEW.follower_identity_id,

        'follow:' ||
        NEW.follower_identity_id::text

    );

    RETURN NEW;

END;

$function$;

CREATE TRIGGER notify_studio_follow

AFTER INSERT

ON public.identity_follows

FOR EACH ROW

EXECUTE FUNCTION admin.notify_studio_follow();

-- =====================================================
-- CONNECTION NOTIFICATIONS
-- =====================================================

CREATE FUNCTION admin.notify_studio_connection()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE

    v_other uuid;

BEGIN

    v_other := CASE

        WHEN NEW.requester_identity_id =
             NEW.identity_a_id

        THEN NEW.identity_b_id

        ELSE NEW.identity_a_id

    END;

    IF TG_OP = 'UPDATE' THEN

        IF OLD.status = NEW.status THEN
            RETURN NEW;
        END IF;

    END IF;

    IF NEW.status = 'pending' THEN

        PERFORM admin.emit_notification(

            v_other,

            NEW.requester_identity_id,

            'connection_requested',

            NEW.id,

            'connection-request:' ||
            NEW.id::text || ':' ||
            NEW.version::text

        );

    ELSIF NEW.status = 'accepted' THEN

        PERFORM admin.emit_notification(

            NEW.requester_identity_id,

            v_other,

            'connection_accepted',

            NEW.id,

            'connection-accepted:' ||
            NEW.id::text || ':' ||
            NEW.version::text

        );

    END IF;

    RETURN NEW;

END;

$function$;

CREATE TRIGGER notify_studio_connection

AFTER INSERT OR UPDATE OF status

ON public.identity_connections

FOR EACH ROW

EXECUTE FUNCTION admin.notify_studio_connection();

-- =====================================================
-- REACTION NOTIFICATIONS
-- =====================================================

CREATE FUNCTION admin.notify_studio_reaction()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE

    v_owner uuid;

    v_key text;

BEGIN

    IF TG_OP = 'DELETE' THEN

        DELETE FROM public.notifications n

        WHERE n.kind = 'post_reaction'

          AND n.target_id = OLD.post_id

          AND n.actor_identity_id =
              OLD.identity_id;

        RETURN OLD;

    END IF;

    SELECT p.identity_id

    INTO v_owner

    FROM public.studio_posts p

    WHERE p.id = NEW.post_id;

    v_key := 'reaction:' ||
        NEW.post_id::text || ':' ||
        NEW.identity_id::text;

    PERFORM admin.emit_notification(

        v_owner,

        NEW.identity_id,

        'post_reaction',

        NEW.post_id,

        v_key,

        NEW.reaction

    );

    -- Changing a reaction updates the existing event,
    -- rather than generating another unread notification.

    UPDATE public.notifications n

    SET reaction = NEW.reaction

    WHERE n.recipient_identity_id = v_owner

      AND n.event_key = v_key;

    RETURN NEW;

END;

$function$;

CREATE TRIGGER notify_studio_reaction

AFTER INSERT OR UPDATE OF reaction OR DELETE

ON public.studio_reactions

FOR EACH ROW

EXECUTE FUNCTION admin.notify_studio_reaction();

-- =====================================================
-- COMMENT AND REPLY NOTIFICATIONS
-- =====================================================

CREATE FUNCTION admin.notify_studio_comment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE

    v_owner uuid;

    v_parent_author uuid;

BEGIN

    SELECT p.identity_id

    INTO v_owner

    FROM public.studio_posts p

    WHERE p.id = NEW.post_id;

    IF NEW.parent_id IS NOT NULL THEN

        SELECT c.identity_id

        INTO v_parent_author

        FROM public.studio_comments c

        WHERE c.id = NEW.parent_id;

        PERFORM admin.emit_notification(

            v_parent_author,

            NEW.identity_id,

            'comment_reply',

            NEW.id,

            'reply:' || NEW.id::text

        );

    END IF;

    -- Avoid notifying the same recipient twice
    -- when the post owner receives a direct reply.

    IF v_owner IS DISTINCT FROM
        v_parent_author THEN

        PERFORM admin.emit_notification(

            v_owner,

            NEW.identity_id,

            'post_comment',

            NEW.id,

            'comment:' || NEW.id::text

        );

    END IF;

    RETURN NEW;

END;

$function$;

CREATE TRIGGER notify_studio_comment

AFTER INSERT

ON public.studio_comments

FOR EACH ROW

EXECUTE FUNCTION admin.notify_studio_comment();

-- =====================================================
-- COMMERCIAL NOTIFICATIONS
-- =====================================================

CREATE FUNCTION admin.notify_rate_card_request()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE

    v_owner uuid;

    v_requester uuid;

BEGIN

    SELECT c.identity_id

    INTO v_owner

    FROM public.rate_cards c

    WHERE c.id = NEW.rate_card_id;

    SELECT p.identity_id

    INTO v_requester

    FROM public.individual_profiles p

    WHERE p.user_id =
        NEW.requester_user_id;

    IF TG_OP = 'INSERT' THEN

        IF NEW.status = 'pending' THEN

            PERFORM admin.emit_notification(

                v_owner,

                v_requester,

                'rate_card_requested',

                NEW.id,

                'rate-request:' ||
                NEW.id::text

            );

        END IF;

    ELSIF OLD.status IS DISTINCT FROM NEW.status THEN

        IF NEW.status = 'approved' THEN

            PERFORM admin.emit_notification(

                v_requester,

                v_owner,

                'rate_card_approved',

                NEW.id,

                'rate-approved:' ||
                NEW.id::text

            );

        ELSIF NEW.status = 'declined' THEN

            PERFORM admin.emit_notification(

                v_requester,

                v_owner,

                'rate_card_declined',

                NEW.id,

                'rate-declined:' ||
                NEW.id::text

            );

        END IF;

    END IF;

    RETURN NEW;

END;

$function$;

CREATE TRIGGER notify_rate_card_request

AFTER INSERT OR UPDATE OF status

ON public.rate_card_access_requests

FOR EACH ROW

EXECUTE FUNCTION admin.notify_rate_card_request();

-- =====================================================
-- VIEWER-AUTHORIZED NOTIFICATION RESOLUTION
-- =====================================================

CREATE FUNCTION admin.resolve_notification(
    p_notification_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE

    v_notification public.notifications%ROWTYPE;

    v_actor uuid;

    v_profile record;

    v_post uuid;

    v_route text;

    v_message text;

BEGIN

    v_actor := admin.get_social_actor();

    SELECT n.*

    INTO v_notification

    FROM public.notifications n

    WHERE n.id = p_notification_id

      AND n.recipient_identity_id = v_actor;

    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    IF admin.is_social_pair_blocked(

        v_actor,

        v_notification.actor_identity_id

    ) THEN

        RETURN NULL;

    END IF;

    SELECT p.*

    INTO v_profile

    FROM public.identities i

    JOIN LATERAL public.get_public_profile(
        i.handle::text
    ) p

        ON p.identity_id = i.id

    WHERE i.id =
        v_notification.actor_identity_id;

    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    CASE v_notification.kind

        WHEN 'follow' THEN

            IF NOT EXISTS (

                SELECT 1

                FROM public.identity_follows f

                WHERE f.follower_identity_id =
                    v_notification.actor_identity_id

                  AND f.followed_identity_id =
                      v_actor

            ) THEN

                RETURN NULL;

            END IF;

            v_message :=
                'started following you.';

            v_route :=
                '/u/' || v_profile.handle;

        WHEN 'connection_requested' THEN

            IF NOT EXISTS (

                SELECT 1

                FROM public.identity_connections c

                WHERE c.id =
                    v_notification.target_id

                  AND c.status = 'pending'

                  AND c.requester_identity_id =
                      v_notification.actor_identity_id

                  AND v_actor IN (
                      c.identity_a_id,
                      c.identity_b_id
                  )

            ) THEN

                RETURN NULL;

            END IF;

            v_message :=
                'sent you a connection request.';

            v_route := '/network?view=incoming';

        WHEN 'connection_accepted' THEN

            IF NOT EXISTS (

                SELECT 1

                FROM public.identity_connections c

                WHERE c.id =
                    v_notification.target_id

                  AND c.status = 'accepted'

                  AND v_actor IN (
                      c.identity_a_id,
                      c.identity_b_id
                  )

            ) THEN

                RETURN NULL;

            END IF;

            v_message :=
                'accepted your connection request.';

            v_route :=
                '/u/' || v_profile.handle;

        WHEN 'post_reaction' THEN

            v_post :=
                v_notification.target_id;

            IF NOT admin.can_view_studio_post(
                v_post
            ) THEN

                RETURN NULL;

            END IF;

            IF NOT EXISTS (

                SELECT 1

                FROM public.studio_reactions r

                WHERE r.post_id = v_post

                  AND r.identity_id =
                      v_notification.actor_identity_id

            ) THEN

                RETURN NULL;

            END IF;

            v_message := CASE
                v_notification.reaction

                WHEN 'appreciate'
                    THEN 'appreciated your post.'

                WHEN 'inspired'
                    THEN 'was inspired by your post.'

                WHEN 'impressive'
                    THEN 'found your post impressive.'

                WHEN 'collaborate'
                    THEN 'expressed interest in collaborating.'

            END;

            v_route :=
                '/post/' || v_post::text;

        WHEN 'post_comment',
             'comment_reply' THEN

            IF NOT admin.can_view_studio_comment(
                v_notification.target_id
            ) THEN

                RETURN NULL;

            END IF;

            SELECT c.post_id

            INTO v_post

            FROM public.studio_comments c

            WHERE c.id =
                v_notification.target_id;

            IF v_post IS NULL THEN
                RETURN NULL;
            END IF;

            v_message := CASE

                WHEN v_notification.kind =
                    'comment_reply'

                THEN 'replied to your comment.'

                ELSE 'commented on your post.'

            END;

            v_route :=
                '/post/' || v_post::text;

        WHEN 'rate_card_requested' THEN

            IF NOT EXISTS (

                SELECT 1

                FROM public.rate_card_access_requests r

                JOIN public.rate_cards c
                    ON c.id = r.rate_card_id

                WHERE r.id =
                    v_notification.target_id

                  AND r.status = 'pending'

                  AND c.identity_id = v_actor

                  AND c.status = 'published'

                  AND c.visibility = 'on_request'

            ) THEN

                RETURN NULL;

            END IF;

            v_message :=
                'requested access to your rate card.';

            v_route := '/rate-card';

        WHEN 'rate_card_approved',
             'rate_card_declined' THEN

            IF NOT EXISTS (

                SELECT 1

                FROM public.rate_card_access_requests r

                JOIN public.individual_profiles p

                    ON p.user_id =
                        r.requester_user_id

                WHERE r.id =
                    v_notification.target_id

                  AND p.identity_id = v_actor

                  AND (

                      (

                          v_notification.kind =
                              'rate_card_approved'

                          AND r.status = 'approved'

                          AND EXISTS (

                              SELECT 1

                              FROM public.rate_card_access_grants g

                              WHERE g.request_id = r.id

                                AND g.revoked_at IS NULL

                                AND (

                                    g.expires_at IS NULL

                                    OR g.expires_at >
                                        statement_timestamp()

                                )

                          )

                      )

                      OR (

                          v_notification.kind =
                              'rate_card_declined'

                          AND r.status = 'declined'

                      )

                  )

            ) THEN

                RETURN NULL;

            END IF;

            v_message := CASE

                WHEN v_notification.kind =
                    'rate_card_approved'

                THEN 'approved your rate card access request.'

                ELSE 'declined your rate card access request.'

            END;

            v_route :=
                '/u/' || v_profile.handle;

    END CASE;

    RETURN jsonb_build_object(

        'id', v_notification.id,

        'kind', v_notification.kind,

        'message', v_message,

        'route', v_route,

        'created_at',
            v_notification.created_at,

        'read_at',
            v_notification.read_at,

        'actor', jsonb_build_object(

            'identity_id',
                v_notification.actor_identity_id,

            'handle',
                v_profile.handle,

            'display_name',
                v_profile.display_name,

            'verification_tier',
                v_profile.verification_tier,

            'avatar_path', (

                SELECT m.storage_path

                FROM public.identity_media m

                WHERE m.identity_id =
                    v_notification.actor_identity_id

                  AND m.media_type = 'avatar'

                  AND public.is_identity_media_public(
                      m.storage_path
                  )

                LIMIT 1

            )

        )

    );

END;

$function$;

-- =====================================================
-- NOTIFICATION RETRIEVAL
-- =====================================================

CREATE FUNCTION public.get_my_notifications(

    p_filter text DEFAULT 'all',

    p_limit integer DEFAULT 30,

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

    IF p_filter IS NULL

       OR p_filter NOT IN (
           'all',
           'network',
           'activity',
           'commercial',
           'unread'
       )

       OR p_limit IS NULL

       OR p_limit NOT BETWEEN 1 AND 50

       OR p_offset IS NULL

       OR p_offset NOT BETWEEN 0 AND 10000 THEN

        RAISE EXCEPTION
            'Invalid notification filter or pagination.'
            USING ERRCODE = '22023';

    END IF;

    RETURN (

        WITH resolved AS MATERIALIZED (

            SELECT

                n.created_at,

                n.id,

                admin.resolve_notification(n.id)
                    AS item

            FROM public.notifications n

            WHERE n.recipient_identity_id =
                v_actor

              AND (

                  p_filter = 'all'

                  OR (

                      p_filter = 'unread'

                      AND n.read_at IS NULL

                  )

                  OR (

                      p_filter = 'network'

                      AND n.kind IN (

                          'follow',

                          'connection_requested',

                          'connection_accepted'

                      )

                  )

                  OR (

                      p_filter = 'activity'

                      AND n.kind IN (

                          'post_reaction',

                          'post_comment',

                          'comment_reply'

                      )

                  )

                  OR (

                      p_filter = 'commercial'

                      AND n.kind IN (

                          'rate_card_requested',

                          'rate_card_approved',

                          'rate_card_declined'

                      )

                  )

              )

        )

        SELECT coalesce(

            jsonb_agg(

                q.item

                ORDER BY

                    q.created_at DESC,

                    q.id DESC

            ),

            '[]'::jsonb

        )

        FROM (

            SELECT *

            FROM resolved

            WHERE item IS NOT NULL

            ORDER BY

                created_at DESC,

                id DESC

            LIMIT p_limit

            OFFSET p_offset

        ) q

    );

END;

$function$;

-- =====================================================
-- UNREAD COUNTER
-- =====================================================

CREATE FUNCTION public.get_unread_notification_count()
RETURNS bigint
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE

    v_actor uuid;

BEGIN

    v_actor := admin.get_social_actor();

    RETURN (

        SELECT count(*)

        FROM (

            SELECT n.id

            FROM public.notifications n

            WHERE n.recipient_identity_id =
                v_actor

              AND n.read_at IS NULL

              AND admin.resolve_notification(
                  n.id
              ) IS NOT NULL

            LIMIT 100

        ) q

    );

END;

$function$;

-- =====================================================
-- MARK ONE NOTIFICATION AS READ
-- =====================================================

CREATE FUNCTION public.mark_notification_read(
    p_notification_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE

    v_actor uuid;

BEGIN

    v_actor := admin.require_studio_actor();

    UPDATE public.notifications n

    SET read_at = coalesce(

        n.read_at,

        clock_timestamp()

    )

    WHERE n.id = p_notification_id

      AND n.recipient_identity_id =
          v_actor;

    RETURN FOUND;

END;

$function$;

-- =====================================================
-- MARK ALL AS READ
-- =====================================================

CREATE FUNCTION public.mark_all_notifications_read()
RETURNS bigint
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE

    v_actor uuid;

    v_count bigint;

BEGIN

    v_actor := admin.require_studio_actor();

    UPDATE public.notifications n

    SET read_at = clock_timestamp()

    WHERE n.recipient_identity_id =
        v_actor

      AND n.read_at IS NULL;

    GET DIAGNOSTICS v_count = ROW_COUNT;

    RETURN v_count;

END;

$function$;

-- =====================================================
-- FUNCTION SECURITY
-- =====================================================

REVOKE ALL ON FUNCTION

    admin.emit_notification(
        uuid,
        uuid,
        public.notification_kind,
        uuid,
        text,
        public.studio_reaction_type
    ),

    admin.notify_studio_follow(),

    admin.notify_studio_connection(),

    admin.notify_studio_reaction(),

    admin.notify_studio_comment(),

    admin.notify_rate_card_request(),

    admin.resolve_notification(uuid)

FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION

    public.get_my_notifications(
        text, integer, integer
    ),

    public.get_unread_notification_count(),

    public.mark_notification_read(uuid),

    public.mark_all_notifications_read()

FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION

    public.get_my_notifications(
        text, integer, integer
    ),

    public.get_unread_notification_count(),

    public.mark_notification_read(uuid),

    public.mark_all_notifications_read()

TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
