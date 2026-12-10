BEGIN;

CREATE TYPE public.messaging_preference AS ENUM (
    'everyone',
    'connections',
    'nobody'
);

CREATE TABLE public.account_preferences (

    identity_id uuid PRIMARY KEY
        REFERENCES public.identities(id)
        ON DELETE CASCADE,

    messaging public.messaging_preference
        NOT NULL DEFAULT 'everyone',

    notify_follows boolean NOT NULL DEFAULT true,

    notify_connections boolean NOT NULL DEFAULT true,

    notify_reactions boolean NOT NULL DEFAULT true,

    notify_comments boolean NOT NULL DEFAULT true,

    notify_rate_cards boolean NOT NULL DEFAULT true,

    notify_opportunities boolean NOT NULL DEFAULT true,

    version integer NOT NULL DEFAULT 1,

    updated_at timestamptz NOT NULL
        DEFAULT clock_timestamp(),

    CHECK (version > 0)

);

ALTER TABLE public.account_preferences
ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.account_preferences
FROM PUBLIC, anon, authenticated, service_role;

-- =====================================================
-- RETRIEVE PERSONAL PREFERENCES
-- Existing users receive defaults without a backfill.
-- =====================================================

CREATE FUNCTION public.get_my_account_preferences()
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

    v_actor := admin.get_social_actor();

    SELECT jsonb_build_object(

        'messaging', p.messaging,

        'notify_follows', p.notify_follows,

        'notify_connections', p.notify_connections,

        'notify_reactions', p.notify_reactions,

        'notify_comments', p.notify_comments,

        'notify_rate_cards', p.notify_rate_cards,

        'notify_opportunities', p.notify_opportunities,

        'version', p.version

    )

    INTO v_result

    FROM public.account_preferences p

    WHERE p.identity_id = v_actor;

    RETURN coalesce(

        v_result,

        jsonb_build_object(

            'messaging', 'everyone',

            'notify_follows', true,

            'notify_connections', true,

            'notify_reactions', true,

            'notify_comments', true,

            'notify_rate_cards', true,

            'notify_opportunities', true,

            'version', 0

        )

    );

END;

$function$;

-- =====================================================
-- SAVE PERSONAL PREFERENCES
-- Optimistic concurrency prevents stale overwrites.
-- =====================================================

CREATE FUNCTION public.save_my_account_preferences(

    p_expected_version integer,

    p_messaging public.messaging_preference,

    p_notify_follows boolean,

    p_notify_connections boolean,

    p_notify_reactions boolean,

    p_notify_comments boolean,

    p_notify_rate_cards boolean,

    p_notify_opportunities boolean

)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE

    v_actor uuid;

    v_existing public.account_preferences%ROWTYPE;

BEGIN

    v_actor := admin.require_studio_actor();

    IF p_expected_version IS NULL
       OR p_expected_version < 0
       OR p_messaging IS NULL
       OR p_notify_follows IS NULL
       OR p_notify_connections IS NULL
       OR p_notify_reactions IS NULL
       OR p_notify_comments IS NULL
       OR p_notify_rate_cards IS NULL
       OR p_notify_opportunities IS NULL THEN

        RAISE EXCEPTION 'Invalid preferences.'
            USING ERRCODE = '22023';

    END IF;

    SELECT p.*

    INTO v_existing

    FROM public.account_preferences p

    WHERE p.identity_id = v_actor

    FOR UPDATE;

    IF NOT FOUND THEN

        IF p_expected_version <> 0 THEN

            RAISE EXCEPTION
                'Preferences have changed. Reload settings.'
                USING ERRCODE = '40001';

        END IF;

        INSERT INTO public.account_preferences (

            identity_id,

            messaging,

            notify_follows,

            notify_connections,

            notify_reactions,

            notify_comments,

            notify_rate_cards,

            notify_opportunities

        )

        VALUES (

            v_actor,

            p_messaging,

            p_notify_follows,

            p_notify_connections,

            p_notify_reactions,

            p_notify_comments,

            p_notify_rate_cards,

            p_notify_opportunities

        )

        ON CONFLICT (identity_id) DO NOTHING;

        IF NOT FOUND THEN

            RAISE EXCEPTION
                'Preferences have changed. Reload settings.'
                USING ERRCODE = '40001';

        END IF;

    ELSE

        IF v_existing.version <> p_expected_version THEN

            RAISE EXCEPTION
                'Preferences have changed. Reload settings.'
                USING ERRCODE = '40001';

        END IF;

        UPDATE public.account_preferences p

        SET

            messaging = p_messaging,

            notify_follows = p_notify_follows,

            notify_connections = p_notify_connections,

            notify_reactions = p_notify_reactions,

            notify_comments = p_notify_comments,

            notify_rate_cards = p_notify_rate_cards,

            notify_opportunities = p_notify_opportunities,

            version = p.version + 1,

            updated_at = clock_timestamp()

        WHERE p.identity_id = v_actor;

    END IF;

    RETURN public.get_my_account_preferences();

END;

$function$;

-- =====================================================
-- ENFORCE RECIPIENT MESSAGING PREFERENCES
-- Applied to new conversations.
-- =====================================================

CREATE FUNCTION admin.enforce_messaging_preferences()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE

    v_recipient uuid;

    v_preference public.messaging_preference;

BEGIN

    v_recipient := CASE

        WHEN NEW.requester_identity_id =
             NEW.identity_a_id

        THEN NEW.identity_b_id

        ELSE NEW.identity_a_id

    END;

    SELECT p.messaging

    INTO v_preference

    FROM public.account_preferences p

    WHERE p.identity_id = v_recipient;

    v_preference := coalesce(
        v_preference,
        'everyone'::public.messaging_preference
    );

    IF v_preference = 'nobody' THEN

        RAISE EXCEPTION
            'This professional is not accepting new conversations.'
            USING ERRCODE = '42501';

    END IF;

    IF v_preference = 'connections'

       AND NOT EXISTS (

           SELECT 1

           FROM public.identity_connections c

           WHERE c.identity_a_id =
               NEW.identity_a_id

             AND c.identity_b_id =
                 NEW.identity_b_id

             AND c.status = 'accepted'

       ) THEN

        RAISE EXCEPTION
            'Connect with this professional before messaging.'
            USING ERRCODE = '42501';

    END IF;

    RETURN NEW;

END;

$function$;

CREATE TRIGGER enforce_messaging_preferences

BEFORE INSERT

ON public.direct_conversations

FOR EACH ROW

EXECUTE FUNCTION admin.enforce_messaging_preferences();

-- =====================================================
-- ENFORCE NOTIFICATION PREFERENCES
-- Muting notifications never blocks the original action.
-- =====================================================

CREATE FUNCTION admin.enforce_notification_preferences()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE

    v_preferences public.account_preferences%ROWTYPE;

    v_enabled boolean;

BEGIN

    SELECT p.*

    INTO v_preferences

    FROM public.account_preferences p

    WHERE p.identity_id =
        NEW.recipient_identity_id;

    IF NOT FOUND THEN
        RETURN NEW;
    END IF;

    v_enabled := CASE

        WHEN NEW.kind = 'follow'

        THEN v_preferences.notify_follows

        WHEN NEW.kind IN (
            'connection_requested',
            'connection_accepted'
        )

        THEN v_preferences.notify_connections

        WHEN NEW.kind = 'post_reaction'

        THEN v_preferences.notify_reactions

        WHEN NEW.kind IN (
            'post_comment',
            'comment_reply'
        )

        THEN v_preferences.notify_comments

        WHEN NEW.kind IN (
            'rate_card_requested',
            'rate_card_approved',
            'rate_card_declined'
        )

        THEN v_preferences.notify_rate_cards

        WHEN NEW.kind IN (
            'opportunity_interest',
            'opportunity_shortlisted',
            'opportunity_declined',
            'opportunity_closed'
        )

        THEN v_preferences.notify_opportunities

        ELSE true

    END;

    IF v_enabled IS NOT TRUE THEN

        -- Skip notification creation without
        -- aborting the underlying social action.

        RETURN NULL;

    END IF;

    RETURN NEW;

END;

$function$;

CREATE TRIGGER enforce_notification_preferences

BEFORE INSERT

ON public.notifications

FOR EACH ROW

EXECUTE FUNCTION admin.enforce_notification_preferences();

-- =====================================================
-- SECURITY
-- =====================================================

REVOKE ALL ON FUNCTION

    admin.enforce_messaging_preferences(),

    admin.enforce_notification_preferences()

FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION

    public.get_my_account_preferences(),

    public.save_my_account_preferences(

        integer,

        public.messaging_preference,

        boolean, boolean, boolean,

        boolean, boolean, boolean

    )

FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION

    public.get_my_account_preferences(),

    public.save_my_account_preferences(

        integer,

        public.messaging_preference,

        boolean, boolean, boolean,

        boolean, boolean, boolean

    )

TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
