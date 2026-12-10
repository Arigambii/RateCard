BEGIN;

CREATE FUNCTION admin.notify_opportunity_interest()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE
    v_owner uuid;

BEGIN

    SELECT o.identity_id
    INTO v_owner
    FROM public.opportunities o
    WHERE o.id = NEW.opportunity_id;

    IF TG_OP = 'INSERT' THEN

        PERFORM admin.emit_notification(
            v_owner,
            NEW.identity_id,
            'opportunity_interest',
            NEW.id,
            'opportunity-interest:' || NEW.id::text
        );

    ELSIF OLD.status IS DISTINCT FROM NEW.status THEN

        IF NEW.status = 'shortlisted' THEN

            PERFORM admin.emit_notification(
                NEW.identity_id,
                v_owner,
                'opportunity_shortlisted',
                NEW.id,
                'opportunity-shortlisted:' || NEW.id::text
            );

        ELSIF NEW.status = 'declined' THEN

            PERFORM admin.emit_notification(
                NEW.identity_id,
                v_owner,
                'opportunity_declined',
                NEW.id,
                'opportunity-declined:' || NEW.id::text
            );

        END IF;

    END IF;

    RETURN NEW;

END;

$function$;

CREATE TRIGGER notify_opportunity_interest

AFTER INSERT OR UPDATE OF status

ON public.opportunity_interests

FOR EACH ROW

EXECUTE FUNCTION admin.notify_opportunity_interest();

-- =====================================================
-- OPPORTUNITY CLOSURE
-- =====================================================

CREATE FUNCTION admin.notify_opportunity_closed()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE
    v_interest record;

BEGIN

    IF OLD.status = 'open'
       AND NEW.status = 'closed' THEN

        FOR v_interest IN

            SELECT x.id, x.identity_id

            FROM public.opportunity_interests x

            WHERE x.opportunity_id = NEW.id

              AND x.status IN (
                  'pending',
                  'shortlisted'
              )

        LOOP

            PERFORM admin.emit_notification(
                v_interest.identity_id,
                NEW.identity_id,
                'opportunity_closed',
                v_interest.id,
                'opportunity-closed:' ||
                v_interest.id::text
            );

        END LOOP;

    END IF;

    RETURN NEW;

END;

$function$;

CREATE TRIGGER notify_opportunity_closed

AFTER UPDATE OF status

ON public.opportunities

FOR EACH ROW

EXECUTE FUNCTION admin.notify_opportunity_closed();

-- =====================================================
-- EXTEND THE EXISTING NOTIFICATION RESOLVER
-- Preserve the original implementation.
-- =====================================================

ALTER FUNCTION admin.resolve_notification(uuid)

RENAME TO resolve_notification_core;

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

    v_actor uuid;

    v_notification public.notifications%ROWTYPE;

    v_opportunity public.opportunities%ROWTYPE;

    v_interest public.opportunity_interests%ROWTYPE;

    v_profile record;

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

    IF v_notification.kind NOT IN (

        'opportunity_interest',

        'opportunity_shortlisted',

        'opportunity_declined',

        'opportunity_closed'

    ) THEN

        RETURN admin.resolve_notification_core(
            p_notification_id
        );

    END IF;

    IF admin.is_social_pair_blocked(
        v_actor,
        v_notification.actor_identity_id
    ) THEN

        RETURN NULL;

    END IF;

    SELECT x.*

    INTO v_interest

    FROM public.opportunity_interests x

    WHERE x.id = v_notification.target_id;

    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    SELECT o.*

    INTO v_opportunity

    FROM public.opportunities o

    WHERE o.id = v_interest.opportunity_id;

    IF NOT FOUND
       OR admin.can_view_opportunity(
           v_opportunity.id
       ) IS NOT TRUE THEN

        RETURN NULL;

    END IF;

    IF v_notification.kind = 'opportunity_interest' THEN

        IF v_opportunity.identity_id <> v_actor

           OR v_interest.identity_id <>
              v_notification.actor_identity_id

           OR v_interest.status <> 'pending' THEN

            RETURN NULL;

        END IF;

        v_message :=
            'expressed interest in your opportunity: ' ||
            v_opportunity.title;

    ELSE

        IF v_interest.identity_id <> v_actor

           OR v_opportunity.identity_id <>
              v_notification.actor_identity_id THEN

            RETURN NULL;

        END IF;

        CASE v_notification.kind

            WHEN 'opportunity_shortlisted' THEN

                IF v_interest.status <> 'shortlisted' THEN
                    RETURN NULL;
                END IF;

                v_message :=
                    'shortlisted you for: ' ||
                    v_opportunity.title;

            WHEN 'opportunity_declined' THEN

                IF v_interest.status <> 'declined' THEN
                    RETURN NULL;
                END IF;

                v_message :=
                    'declined your interest in: ' ||
                    v_opportunity.title;

            WHEN 'opportunity_closed' THEN

                IF v_opportunity.status <> 'closed'

                   OR v_interest.status NOT IN (
                       'pending',
                       'shortlisted'
                   ) THEN

                    RETURN NULL;

                END IF;

                v_message :=
                    'closed the opportunity: ' ||
                    v_opportunity.title;

            ELSE

                RETURN NULL;

        END CASE;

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

    RETURN jsonb_build_object(

        'id', v_notification.id,

        'kind', v_notification.kind,

        'message', v_message,

        'route', '/opportunities',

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
-- UPDATE NOTIFICATION FILTERS
-- =====================================================

CREATE OR REPLACE FUNCTION public.get_my_notifications(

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
            'Invalid notification filter.'
            USING ERRCODE = '22023';

    END IF;

    RETURN (

        WITH resolved AS MATERIALIZED (

            SELECT

                n.id,

                n.created_at,

                admin.resolve_notification(n.id)
                    AS item

            FROM public.notifications n

            WHERE n.recipient_identity_id = v_actor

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
                          'rate_card_declined',
                          'opportunity_interest',
                          'opportunity_shortlisted',
                          'opportunity_declined',
                          'opportunity_closed'
                      )
                  )

              )

        )

        SELECT coalesce(

            jsonb_agg(
                q.item
                ORDER BY q.created_at DESC, q.id DESC
            ),

            '[]'::jsonb

        )

        FROM (

            SELECT *

            FROM resolved

            WHERE item IS NOT NULL

            ORDER BY created_at DESC, id DESC

            LIMIT p_limit

            OFFSET p_offset

        ) q

    );

END;

$function$;

-- =====================================================
-- REBUILD UNREAD COUNTER AGAINST EXTENDED RESOLVER
-- =====================================================

CREATE OR REPLACE FUNCTION
    public.get_unread_notification_count()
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

            WHERE n.recipient_identity_id = v_actor

              AND n.read_at IS NULL

              AND admin.resolve_notification(n.id)
                  IS NOT NULL

            LIMIT 100

        ) q

    );

END;

$function$;

-- =====================================================
-- RECOMMENDED OPPORTUNITIES
-- =====================================================

CREATE FUNCTION public.get_recommended_opportunities(
    p_limit integer DEFAULT 6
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
       OR p_limit NOT BETWEEN 1 AND 20 THEN

        RAISE EXCEPTION
            'Invalid recommendation limit.'
            USING ERRCODE = '22023';

    END IF;

    RETURN (

        WITH candidates AS MATERIALIZED (

            SELECT o.*

            FROM public.opportunities o

            WHERE o.identity_id <> v_actor

              AND o.status = 'open'

              AND o.restricted_at IS NULL

              AND (
                  o.closes_at IS NULL
                  OR o.closes_at >
                      statement_timestamp()
              )

              AND admin.can_view_opportunity(o.id)

              AND NOT EXISTS (

                  SELECT 1

                  FROM public.opportunity_interests x

                  WHERE x.opportunity_id = o.id

                    AND x.identity_id = v_actor

              )

            ORDER BY o.created_at DESC, o.id DESC

            LIMIT 300

        ),

        scored AS (

            SELECT

                o.*,

                (

                    SELECT count(*)

                    FROM public.identity_categories own

                    JOIN public.categories c

                        ON c.id = own.category_id

                    WHERE own.identity_id = v_actor

                      AND char_length(
                          btrim(c.name)
                      ) >= 3

                      AND (

                          strpos(
                              lower(o.profession),
                              lower(c.name)
                          ) > 0

                          OR strpos(
                              lower(o.title),
                              lower(c.name)
                          ) > 0

                          OR strpos(
                              lower(o.description),
                              lower(c.name)
                          ) > 0

                      )

                ) AS relevance

            FROM candidates o

        ),

        diversified AS (

            SELECT

                s.*,

                row_number() OVER (

                    PARTITION BY s.identity_id

                    ORDER BY

                        s.relevance DESC,

                        s.created_at DESC,

                        s.id DESC

                ) AS author_position

            FROM scored s

        )

        SELECT coalesce(

            jsonb_agg(

                jsonb_build_object(

                    'id', q.id,

                    'title', q.title,

                    'description', q.description,

                    'profession', q.profession,

                    'kind', q.kind,

                    'compensation', q.compensation,

                    'currency', q.currency,

                    'budget_min', q.budget_min,

                    'budget_max', q.budget_max,

                    'remote', q.remote,

                    'location', q.location,

                    'author_name', i.display_name,

                    'author_handle', i.handle::text,

                    'reason', CASE

                        WHEN q.relevance > 0

                        THEN 'Matches your profession'

                        ELSE 'Explore something new'

                    END

                )

                ORDER BY

                    q.relevance DESC,

                    q.created_at DESC,

                    q.id DESC

            ),

            '[]'::jsonb

        )

        FROM (

            SELECT *

            FROM diversified

            WHERE author_position <= 2

            ORDER BY

                relevance DESC,

                created_at DESC,

                id DESC

            LIMIT p_limit

        ) q

        JOIN public.identities i

            ON i.id = q.identity_id

    );

END;

$function$;

-- =====================================================
-- SECURITY
-- =====================================================

REVOKE ALL ON FUNCTION

    admin.notify_opportunity_interest(),

    admin.notify_opportunity_closed(),

    admin.resolve_notification(uuid),

    admin.resolve_notification_core(uuid)

FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION

    public.get_recommended_opportunities(integer),

    public.get_my_notifications(text, integer, integer),

    public.get_unread_notification_count()

FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION

    public.get_recommended_opportunities(integer),

    public.get_my_notifications(text, integer, integer),

    public.get_unread_notification_count()

TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
