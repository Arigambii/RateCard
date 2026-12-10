BEGIN;

CREATE TYPE public.conversation_status AS ENUM (
    'pending',
    'accepted',
    'declined'
);

-- =====================================================
-- CONVERSATIONS
-- =====================================================

CREATE TABLE public.direct_conversations (

    id uuid PRIMARY KEY
        DEFAULT gen_random_uuid(),

    identity_a_id uuid NOT NULL
        REFERENCES public.identities(id)
        ON DELETE CASCADE,

    identity_b_id uuid NOT NULL
        REFERENCES public.identities(id)
        ON DELETE CASCADE,

    requester_identity_id uuid NOT NULL
        REFERENCES public.identities(id)
        ON DELETE CASCADE,

    status public.conversation_status NOT NULL,

    version integer NOT NULL DEFAULT 1,

    created_at timestamptz NOT NULL
        DEFAULT clock_timestamp(),

    updated_at timestamptz NOT NULL
        DEFAULT clock_timestamp(),

    UNIQUE (
        identity_a_id,
        identity_b_id
    ),

    CHECK (
        identity_a_id < identity_b_id
    ),

    CHECK (
        requester_identity_id IN (
            identity_a_id,
            identity_b_id
        )
    ),

    CHECK (version > 0)

);

CREATE INDEX direct_conversations_a_idx

ON public.direct_conversations (
    identity_a_id,
    updated_at DESC
);

CREATE INDEX direct_conversations_b_idx

ON public.direct_conversations (
    identity_b_id,
    updated_at DESC
);

-- =====================================================
-- MESSAGES
-- =====================================================

CREATE TABLE public.direct_messages (

    id uuid PRIMARY KEY
        DEFAULT gen_random_uuid(),

    conversation_id uuid NOT NULL
        REFERENCES public.direct_conversations(id)
        ON DELETE CASCADE,

    sender_identity_id uuid NOT NULL
        REFERENCES public.identities(id)
        ON DELETE CASCADE,

    client_message_id uuid NOT NULL,

    body text NOT NULL,

    created_at timestamptz NOT NULL
        DEFAULT clock_timestamp(),

    read_at timestamptz,

    CHECK (
        char_length(btrim(body))
        BETWEEN 1 AND 5000
    ),

    UNIQUE (
        conversation_id,
        sender_identity_id,
        client_message_id
    )

);

CREATE INDEX direct_messages_history_idx

ON public.direct_messages (
    conversation_id,
    created_at DESC,
    id DESC
);

CREATE INDEX direct_messages_unread_idx

ON public.direct_messages (
    conversation_id,
    sender_identity_id
)

WHERE read_at IS NULL;

CREATE INDEX direct_messages_sender_idx

ON public.direct_messages (
    sender_identity_id,
    created_at DESC
);

-- =====================================================
-- DATABASE ACCESS BOUNDARY
-- =====================================================

ALTER TABLE public.direct_conversations
ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.direct_messages
ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE

    public.direct_conversations,

    public.direct_messages

FROM PUBLIC, anon, authenticated, service_role;

-- =====================================================
-- CONVERSATION AUTHORIZATION
-- =====================================================

CREATE FUNCTION admin.can_access_direct_conversation(

    p_conversation_id uuid,

    p_actor uuid

)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

    SELECT EXISTS (

        SELECT 1

        FROM public.direct_conversations c

        WHERE c.id = p_conversation_id

          AND p_actor IN (
              c.identity_a_id,
              c.identity_b_id
          )

          AND NOT admin.is_social_pair_blocked(
              c.identity_a_id,
              c.identity_b_id
          )

          AND public.is_identity_public(
              c.identity_a_id
          )

          AND public.is_identity_public(
              c.identity_b_id
          )

    );

$function$;

-- =====================================================
-- SEND MESSAGE / CREATE CONVERSATION
-- =====================================================

CREATE FUNCTION public.send_direct_message(

    p_target_identity_id uuid,

    p_body text,

    p_client_message_id uuid

)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE

    v_actor uuid;

    v_body text;

    v_connected boolean;

    v_conversation public.direct_conversations%ROWTYPE;

    v_message public.direct_messages%ROWTYPE;

BEGIN

    v_actor := admin.require_studio_actor();

    v_body := btrim(coalesce(p_body, ''));

    IF p_target_identity_id IS NULL

       OR p_target_identity_id = v_actor

       OR p_client_message_id IS NULL

       OR char_length(v_body)
           NOT BETWEEN 1 AND 5000 THEN

        RAISE EXCEPTION 'Invalid message.'
            USING ERRCODE = '22023';

    END IF;

    PERFORM admin.lock_social_pair(

        v_actor,

        p_target_identity_id

    );

    IF NOT public.is_identity_public(v_actor)

       OR NOT public.is_identity_public(
           p_target_identity_id
       )

       OR admin.is_social_pair_blocked(

           v_actor,

           p_target_identity_id

       ) THEN

        RAISE EXCEPTION 'Messaging unavailable.'
            USING ERRCODE = '42501';

    END IF;

    SELECT c.*

    INTO v_conversation

    FROM public.direct_conversations c

    WHERE c.identity_a_id =
        least(v_actor, p_target_identity_id)

      AND c.identity_b_id =
        greatest(v_actor, p_target_identity_id)

    FOR UPDATE;

    -- Idempotent retry protection.
    -- Reusing a client message ID does not send twice.

    IF FOUND THEN

        SELECT m.*

        INTO v_message

        FROM public.direct_messages m

        WHERE m.conversation_id =
            v_conversation.id

          AND m.sender_identity_id =
              v_actor

          AND m.client_message_id =
              p_client_message_id;

        IF FOUND THEN

            IF v_message.body <> v_body THEN

                RAISE EXCEPTION
                    'Message identifier already used.'
                    USING ERRCODE = '22023';

            END IF;

            RETURN jsonb_build_object(

                'conversation_id',
                    v_conversation.id,

                'message_id',
                    v_message.id,

                'status',
                    v_conversation.status,

                'created_at',
                    v_message.created_at

            );

        END IF;

    END IF;

    -- Basic account-level anti-spam limits.

    IF (

        SELECT count(*)

        FROM public.direct_messages m

        WHERE m.sender_identity_id = v_actor

          AND m.created_at >
              clock_timestamp() - interval '1 minute'

    ) >= 30 THEN

        RAISE EXCEPTION 'Message rate limit reached.'
            USING ERRCODE = '22023';

    END IF;

    IF (

        SELECT count(*)

        FROM public.direct_messages m

        WHERE m.sender_identity_id = v_actor

          AND m.created_at >
              clock_timestamp() - interval '24 hours'

    ) >= 1000 THEN

        RAISE EXCEPTION 'Daily message limit reached.'
            USING ERRCODE = '22023';

    END IF;

    -- Check whether these professionals are connected.

    SELECT EXISTS (

        SELECT 1

        FROM public.identity_connections c

        WHERE c.identity_a_id =
            least(v_actor, p_target_identity_id)

          AND c.identity_b_id =
            greatest(v_actor, p_target_identity_id)

          AND c.status = 'accepted'

    )

    INTO v_connected;

    IF v_conversation.id IS NULL THEN

        -- Restrict unsolicited introductions.

        IF NOT v_connected AND (

            SELECT count(*)

            FROM public.direct_conversations c

            WHERE c.requester_identity_id = v_actor

              AND c.created_at >
                  clock_timestamp() - interval '24 hours'

        ) >= 20 THEN

            RAISE EXCEPTION
                'Daily introduction limit reached.'
                USING ERRCODE = '22023';

        END IF;

        INSERT INTO public.direct_conversations (

            identity_a_id,

            identity_b_id,

            requester_identity_id,

            status

        )

        VALUES (

            least(v_actor, p_target_identity_id),

            greatest(v_actor, p_target_identity_id),

            v_actor,

            CASE

                WHEN v_connected

                THEN 'accepted'::public.conversation_status

                ELSE 'pending'::public.conversation_status

            END

        )

        RETURNING * INTO v_conversation;

    ELSE

        IF v_conversation.status = 'declined' THEN

            RAISE EXCEPTION
                'This conversation is unavailable.'
                USING ERRCODE = '42501';

        END IF;

        IF v_conversation.status = 'pending' THEN

            -- A subsequent accepted professional
            -- connection permits direct conversation.

            IF v_connected THEN

                UPDATE public.direct_conversations

                SET

                    status = 'accepted',

                    version = version + 1,

                    updated_at = clock_timestamp()

                WHERE id = v_conversation.id

                RETURNING * INTO v_conversation;

            ELSE

                RAISE EXCEPTION
                    'Accept the message request before continuing.'
                    USING ERRCODE = '42501';

            END IF;

        END IF;

    END IF;

    INSERT INTO public.direct_messages (

        conversation_id,

        sender_identity_id,

        client_message_id,

        body

    )

    VALUES (

        v_conversation.id,

        v_actor,

        p_client_message_id,

        v_body

    )

    RETURNING * INTO v_message;

    UPDATE public.direct_conversations

    SET updated_at = clock_timestamp()

    WHERE id = v_conversation.id;

    RETURN jsonb_build_object(

        'conversation_id', v_conversation.id,

        'message_id', v_message.id,

        'status', v_conversation.status,

        'created_at', v_message.created_at

    );

END;

$function$;

-- =====================================================
-- ACCEPT OR DECLINE MESSAGE REQUEST
-- =====================================================

CREATE FUNCTION public.respond_direct_message_request(

    p_conversation_id uuid,

    p_expected_version integer,

    p_accept boolean

)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE

    v_actor uuid;

    v_conversation public.direct_conversations%ROWTYPE;

BEGIN

    v_actor := admin.require_studio_actor();

    IF p_accept IS NULL THEN

        RAISE EXCEPTION 'Invalid response.'
            USING ERRCODE = '22023';

    END IF;

    SELECT c.*

    INTO v_conversation

    FROM public.direct_conversations c

    WHERE c.id = p_conversation_id

      AND v_actor IN (
          c.identity_a_id,
          c.identity_b_id
      );

    IF NOT FOUND THEN

        RAISE EXCEPTION 'Conversation unavailable.'
            USING ERRCODE = '42501';

    END IF;

    PERFORM admin.lock_social_pair(

        v_conversation.identity_a_id,

        v_conversation.identity_b_id

    );

    SELECT c.*

    INTO v_conversation

    FROM public.direct_conversations c

    WHERE c.id = p_conversation_id

    FOR UPDATE;

    IF NOT FOUND

       OR NOT admin.can_access_direct_conversation(

           p_conversation_id,

           v_actor

       )

       OR v_conversation.requester_identity_id =
           v_actor THEN

        RAISE EXCEPTION 'Request access denied.'
            USING ERRCODE = '42501';

    END IF;

    IF p_expected_version IS NULL

       OR v_conversation.version <>
           p_expected_version THEN

        RAISE EXCEPTION
            'Request has changed. Refresh and try again.'
            USING ERRCODE = '40001';

    END IF;

    IF v_conversation.status <> 'pending' THEN

        RAISE EXCEPTION
            'Request has already been processed.'
            USING ERRCODE = '22023';

    END IF;

    UPDATE public.direct_conversations

    SET

        status = CASE

            WHEN p_accept

            THEN 'accepted'::public.conversation_status

            ELSE 'declined'::public.conversation_status

        END,

        version = version + 1,

        updated_at = clock_timestamp()

    WHERE id = p_conversation_id

    RETURNING * INTO v_conversation;

    RETURN jsonb_build_object(

        'conversation_id', v_conversation.id,

        'status', v_conversation.status,

        'version', v_conversation.version

    );

END;

$function$;

-- =====================================================
-- RETRIEVE CONVERSATIONS
-- =====================================================

CREATE FUNCTION public.get_my_direct_conversations(

    p_view text DEFAULT 'inbox',

    p_query text DEFAULT '',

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

    v_query text;

BEGIN

    v_actor := admin.get_social_actor();

    v_query := lower(btrim(coalesce(p_query, '')));

    IF p_view IS NULL

       OR p_view NOT IN (
           'inbox',
           'requests',
           'sent'
       )

       OR char_length(v_query) > 100

       OR p_limit IS NULL

       OR p_limit NOT BETWEEN 1 AND 50

       OR p_offset IS NULL

       OR p_offset NOT BETWEEN 0 AND 10000 THEN

        RAISE EXCEPTION
            'Invalid conversation filter.'
            USING ERRCODE = '22023';

    END IF;

    RETURN (

        SELECT coalesce(

            jsonb_agg(

                q.item

                ORDER BY
                    q.updated_at DESC,
                    q.id DESC

            ),

            '[]'::jsonb

        )

        FROM (

            SELECT

                c.id,

                c.updated_at,

                jsonb_build_object(

                    'conversation_id', c.id,

                    'status', c.status,

                    'version', c.version,

                    'updated_at', c.updated_at,

                    'incoming_request',

                        c.status = 'pending'

                        AND c.requester_identity_id
                            <> v_actor,

                    'participant',

                        jsonb_build_object(

                            'identity_id',
                                other.id,

                            'handle',
                                profile.handle,

                            'display_name',
                                profile.display_name,

                            'verification_tier',
                                profile.verification_tier,

                            'avatar_path', (

                                SELECT m.storage_path

                                FROM public.identity_media m

                                WHERE m.identity_id = other.id

                                  AND m.media_type = 'avatar'

                                  AND public.is_identity_media_public(
                                      m.storage_path
                                  )

                                LIMIT 1

                            )

                        ),

                    'last_message', (

                        SELECT jsonb_build_object(

                            'body', m.body,

                            'created_at', m.created_at,

                            'mine',
                                m.sender_identity_id =
                                v_actor

                        )

                        FROM public.direct_messages m

                        WHERE m.conversation_id = c.id

                        ORDER BY
                            m.created_at DESC,
                            m.id DESC

                        LIMIT 1

                    ),

                    'unread_count', (

                        SELECT count(*)

                        FROM public.direct_messages m

                        WHERE m.conversation_id = c.id

                          AND m.sender_identity_id
                              <> v_actor

                          AND m.read_at IS NULL

                    )

                ) AS item

            FROM public.direct_conversations c

            JOIN public.identities other

                ON other.id = CASE

                    WHEN c.identity_a_id = v_actor

                    THEN c.identity_b_id

                    ELSE c.identity_a_id

                END

            JOIN LATERAL public.get_public_profile(

                other.handle::text

            ) profile

                ON profile.identity_id = other.id

            WHERE v_actor IN (

                c.identity_a_id,

                c.identity_b_id

            )

              AND admin.can_access_direct_conversation(
                  c.id,
                  v_actor
              )

              AND (

                  (

                      p_view = 'inbox'

                      AND c.status = 'accepted'

                  )

                  OR (

                      p_view = 'requests'

                      AND c.status = 'pending'

                      AND c.requester_identity_id
                          <> v_actor

                  )

                  OR (

                      p_view = 'sent'

                      AND c.status IN (
                          'pending',
                          'declined'
                      )

                      AND c.requester_identity_id =
                          v_actor

                  )

              )

              AND (

                  v_query = ''

                  OR strpos(

                      lower(profile.display_name),

                      v_query

                  ) > 0

                  OR strpos(

                      lower(profile.handle::text),

                      v_query

                  ) > 0

              )

            ORDER BY

                c.updated_at DESC,

                c.id DESC

            LIMIT p_limit

            OFFSET p_offset

        ) q

    );

END;

$function$;

-- =====================================================
-- MESSAGE HISTORY
-- Keyset pagination for stable conversation history.
-- =====================================================

CREATE FUNCTION public.get_direct_messages(

    p_conversation_id uuid,

    p_limit integer DEFAULT 50,

    p_before_at timestamptz DEFAULT NULL,

    p_before_id uuid DEFAULT NULL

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

       OR (

           (p_before_at IS NULL)

           <> (p_before_id IS NULL)

       ) THEN

        RAISE EXCEPTION 'Invalid message pagination.'
            USING ERRCODE = '22023';

    END IF;

    IF NOT admin.can_access_direct_conversation(

        p_conversation_id,

        v_actor

    ) THEN

        RAISE EXCEPTION 'Conversation unavailable.'
            USING ERRCODE = '42501';

    END IF;

    RETURN (

        SELECT coalesce(

            jsonb_agg(

                jsonb_build_object(

                    'message_id', q.id,

                    'body', q.body,

                    'created_at', q.created_at,

                    'mine',
                        q.sender_identity_id = v_actor,

                    'read_at', q.read_at

                )

                ORDER BY
                    q.created_at ASC,
                    q.id ASC

            ),

            '[]'::jsonb

        )

        FROM (

            SELECT m.*

            FROM public.direct_messages m

            WHERE m.conversation_id =
                p_conversation_id

              AND (

                  p_before_at IS NULL

                  OR (

                      m.created_at,

                      m.id

                  ) < (

                      p_before_at,

                      p_before_id

                  )

              )

            ORDER BY

                m.created_at DESC,

                m.id DESC

            LIMIT p_limit

        ) q

    );

END;

$function$;

-- =====================================================
-- READ RECEIPTS
-- Only mark messages through an observed message.
-- =====================================================

CREATE FUNCTION public.mark_direct_messages_read(

    p_conversation_id uuid,

    p_through_message_id uuid

)
RETURNS bigint
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE

    v_actor uuid;

    v_message public.direct_messages%ROWTYPE;

    v_count bigint;

BEGIN

    v_actor := admin.require_studio_actor();

    IF NOT admin.can_access_direct_conversation(

        p_conversation_id,

        v_actor

    ) THEN

        RAISE EXCEPTION 'Conversation unavailable.'
            USING ERRCODE = '42501';

    END IF;

    SELECT m.*

    INTO v_message

    FROM public.direct_messages m

    WHERE m.id = p_through_message_id

      AND m.conversation_id =
          p_conversation_id;

    IF NOT FOUND THEN

        RAISE EXCEPTION 'Invalid message reference.'
            USING ERRCODE = '22023';

    END IF;

    UPDATE public.direct_messages m

    SET read_at = clock_timestamp()

    WHERE m.conversation_id =
        p_conversation_id

      AND m.sender_identity_id <> v_actor

      AND m.read_at IS NULL

      AND (

          m.created_at,

          m.id

      ) <= (

          v_message.created_at,

          v_message.id

      );

    GET DIAGNOSTICS v_count = ROW_COUNT;

    RETURN v_count;

END;

$function$;

-- =====================================================
-- UNREAD COUNTER
-- Includes incoming message requests.
-- =====================================================

CREATE FUNCTION public.get_unread_direct_message_count()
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

            SELECT m.id

            FROM public.direct_messages m

            JOIN public.direct_conversations c

                ON c.id = m.conversation_id

            WHERE v_actor IN (

                c.identity_a_id,

                c.identity_b_id

            )

              AND c.status IN (
                  'pending',
                  'accepted'
              )

              AND m.sender_identity_id <> v_actor

              AND m.read_at IS NULL

              AND admin.can_access_direct_conversation(

                  c.id,

                  v_actor

              )

            LIMIT 100

        ) q

    );

END;

$function$;

-- =====================================================
-- BLOCK INTEGRATION
-- A block closes the messaging relationship.
-- Unblocking does not automatically reopen it.
-- =====================================================

CREATE FUNCTION admin.close_blocked_conversation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$

BEGIN

    UPDATE public.direct_conversations c

    SET

        status = 'declined',

        version = c.version + 1,

        updated_at = clock_timestamp()

    WHERE c.identity_a_id = least(

        NEW.blocker_identity_id,

        NEW.blocked_identity_id

    )

      AND c.identity_b_id = greatest(

          NEW.blocker_identity_id,

          NEW.blocked_identity_id

      )

      AND c.status <> 'declined';

    RETURN NEW;

END;

$function$;

CREATE TRIGGER close_blocked_conversation

AFTER INSERT

ON public.identity_blocks

FOR EACH ROW

EXECUTE FUNCTION admin.close_blocked_conversation();

-- =====================================================
-- RPC PERMISSIONS
-- =====================================================

REVOKE ALL ON FUNCTION

    admin.can_access_direct_conversation(uuid, uuid),

    admin.close_blocked_conversation()

FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION

    public.send_direct_message(uuid, text, uuid),

    public.respond_direct_message_request(
        uuid, integer, boolean
    ),

    public.get_my_direct_conversations(
        text, text, integer, integer
    ),

    public.get_direct_messages(
        uuid, integer, timestamptz, uuid
    ),

    public.mark_direct_messages_read(uuid, uuid),

    public.get_unread_direct_message_count()

FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION

    public.send_direct_message(uuid, text, uuid),

    public.respond_direct_message_request(
        uuid, integer, boolean
    ),

    public.get_my_direct_conversations(
        text, text, integer, integer
    ),

    public.get_direct_messages(
        uuid, integer, timestamptz, uuid
    ),

    public.mark_direct_messages_read(uuid, uuid),

    public.get_unread_direct_message_count()

TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
