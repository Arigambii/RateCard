BEGIN;

CREATE TYPE public.studio_reaction_type AS ENUM (
    'appreciate',
    'inspired',
    'impressive',
    'collaborate'
);

-- =====================================================
-- REACTIONS
-- =====================================================

CREATE TABLE public.studio_reactions (

    post_id uuid NOT NULL
        REFERENCES public.studio_posts(id)
        ON DELETE CASCADE,

    identity_id uuid NOT NULL
        REFERENCES public.identities(id)
        ON DELETE CASCADE,

    reaction public.studio_reaction_type NOT NULL,

    created_at timestamptz NOT NULL
        DEFAULT clock_timestamp(),

    updated_at timestamptz NOT NULL
        DEFAULT clock_timestamp(),

    PRIMARY KEY (
        post_id,
        identity_id
    )

);

CREATE INDEX studio_reactions_actor_idx

ON public.studio_reactions (
    identity_id,
    created_at DESC
);

-- =====================================================
-- PRIVATE BOOKMARKS
-- =====================================================

CREATE TABLE public.studio_bookmarks (

    identity_id uuid NOT NULL
        REFERENCES public.identities(id)
        ON DELETE CASCADE,

    post_id uuid NOT NULL
        REFERENCES public.studio_posts(id)
        ON DELETE CASCADE,

    created_at timestamptz NOT NULL
        DEFAULT clock_timestamp(),

    PRIMARY KEY (
        identity_id,
        post_id
    )

);

CREATE INDEX studio_bookmarks_recent_idx

ON public.studio_bookmarks (
    identity_id,
    created_at DESC,
    post_id
);

-- =====================================================
-- COMMENTS AND REPLIES
-- =====================================================

CREATE TABLE public.studio_comments (

    id uuid PRIMARY KEY
        DEFAULT gen_random_uuid(),

    post_id uuid NOT NULL
        REFERENCES public.studio_posts(id)
        ON DELETE CASCADE,

    identity_id uuid NOT NULL
        REFERENCES public.identities(id)
        ON DELETE CASCADE,

    parent_id uuid,

    body text NOT NULL,

    created_at timestamptz NOT NULL
        DEFAULT clock_timestamp(),

    deleted_at timestamptz,

    restricted_at timestamptz,

    UNIQUE (
        id,
        post_id
    ),

    FOREIGN KEY (
        parent_id,
        post_id
    )

    REFERENCES public.studio_comments(
        id,
        post_id
    )

    ON DELETE CASCADE,

    CHECK (
        char_length(btrim(body))
        BETWEEN 1 AND 2000
    ),

    CHECK (
        parent_id IS NULL
        OR parent_id <> id
    )

);

CREATE INDEX studio_comments_post_idx

ON public.studio_comments (
    post_id,
    created_at,
    id
);

CREATE INDEX studio_comments_parent_idx

ON public.studio_comments (
    parent_id
);

CREATE INDEX studio_comments_actor_idx

ON public.studio_comments (
    identity_id,
    created_at DESC
);

-- =====================================================
-- TABLE SECURITY
-- =====================================================

ALTER TABLE public.studio_reactions
ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.studio_bookmarks
ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.studio_comments
ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE

    public.studio_reactions,

    public.studio_bookmarks,

    public.studio_comments

FROM PUBLIC, anon, authenticated, service_role;

-- =====================================================
-- CENTRALIZED ENGAGEMENT AUTHORIZATION
-- =====================================================

CREATE FUNCTION admin.require_studio_engagement(
    p_post_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE
    v_actor uuid;
BEGIN

    v_actor := admin.require_studio_actor();

    IF public.is_identity_public(v_actor)
        IS NOT TRUE THEN

        RAISE EXCEPTION
            'Publish your professional profile to interact.'
            USING ERRCODE = '42501';

    END IF;

    IF admin.can_view_studio_post(p_post_id)
        IS NOT TRUE THEN

        RAISE EXCEPTION 'Post unavailable.'
            USING ERRCODE = '42501';

    END IF;

    RETURN v_actor;

END;

$function$;

-- =====================================================
-- SET OR REMOVE A REACTION
-- =====================================================

CREATE FUNCTION public.set_studio_reaction(

    p_post_id uuid,

    p_reaction public.studio_reaction_type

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

    IF p_reaction IS NULL THEN

        -- Allow removal even when the original
        -- post is no longer visible.

        v_actor := admin.require_studio_actor();

        DELETE FROM public.studio_reactions

        WHERE post_id = p_post_id

          AND identity_id = v_actor;

    ELSE

        v_actor :=
            admin.require_studio_engagement(
                p_post_id
            );

        INSERT INTO public.studio_reactions (

            post_id,

            identity_id,

            reaction

        )

        VALUES (

            p_post_id,

            v_actor,

            p_reaction

        )

        ON CONFLICT (post_id, identity_id)

        DO UPDATE SET

            reaction = EXCLUDED.reaction,

            updated_at = clock_timestamp();

    END IF;

    RETURN jsonb_build_object(

        'post_id', p_post_id,

        'reaction', p_reaction

    );

END;

$function$;

-- =====================================================
-- SAVE OR REMOVE A BOOKMARK
-- =====================================================

CREATE FUNCTION public.set_studio_bookmark(

    p_post_id uuid,

    p_saved boolean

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

    IF p_saved IS NULL THEN

        RAISE EXCEPTION 'Invalid bookmark state.'
            USING ERRCODE = '22023';

    END IF;

    v_actor := admin.require_studio_actor();

    IF p_saved THEN

        IF admin.can_view_studio_post(p_post_id)
            IS NOT TRUE THEN

            RAISE EXCEPTION 'Post unavailable.'
                USING ERRCODE = '42501';

        END IF;

        INSERT INTO public.studio_bookmarks (

            identity_id,

            post_id

        )

        VALUES (

            v_actor,

            p_post_id

        )

        ON CONFLICT DO NOTHING;

    ELSE

        DELETE FROM public.studio_bookmarks

        WHERE identity_id = v_actor

          AND post_id = p_post_id;

    END IF;

    RETURN jsonb_build_object(

        'post_id', p_post_id,

        'saved', p_saved

    );

END;

$function$;

-- =====================================================
-- COMMENT VISIBILITY
-- =====================================================

CREATE FUNCTION admin.can_view_studio_comment(
    p_comment_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

    SELECT EXISTS (

        SELECT 1

        FROM public.studio_comments c

        WHERE c.id = p_comment_id

          AND c.deleted_at IS NULL

          AND c.restricted_at IS NULL

          AND admin.can_view_studio_post(c.post_id)

          AND public.is_identity_public(
              c.identity_id
          )

          AND NOT EXISTS (

              SELECT 1

              FROM public.studio_posts p

              WHERE p.id = c.post_id

                AND admin.is_social_pair_blocked(
                    p.identity_id,
                    c.identity_id
                )

          )

          AND (

              c.parent_id IS NULL

              OR EXISTS (

                  SELECT 1

                  FROM public.studio_comments parent

                  WHERE parent.id = c.parent_id

                    AND parent.post_id = c.post_id

                    AND parent.deleted_at IS NULL

                    AND parent.restricted_at IS NULL

                    AND public.is_identity_public(
                        parent.identity_id
                    )

                    AND NOT EXISTS (

                        SELECT 1

                        FROM public.studio_posts p

                        WHERE p.id = parent.post_id

                          AND admin.is_social_pair_blocked(
                              p.identity_id,
                              parent.identity_id
                          )

                    )

              )

          )

    );

$function$;

-- =====================================================
-- CREATE A COMMENT OR REPLY
-- =====================================================

CREATE FUNCTION public.add_studio_comment(

    p_post_id uuid,

    p_body text,

    p_parent_id uuid DEFAULT NULL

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

    v_comment public.studio_comments%ROWTYPE;

BEGIN

    v_actor := admin.require_studio_engagement(
        p_post_id
    );

    v_body := btrim(coalesce(p_body, ''));

    IF char_length(v_body)
        NOT BETWEEN 1 AND 2000 THEN

        RAISE EXCEPTION
            'Comments must contain 1 to 2000 characters.'
            USING ERRCODE = '22023';

    END IF;

    -- Initial anti-spam limit.

    IF (

        SELECT count(*)

        FROM public.studio_comments c

        WHERE c.identity_id = v_actor

          AND c.created_at >
              clock_timestamp() - interval '1 minute'

    ) >= 10 THEN

        RAISE EXCEPTION
            'Comment rate limit reached.'
            USING ERRCODE = '22023';

    END IF;

    IF (

        SELECT count(*)

        FROM public.studio_comments c

        WHERE c.identity_id = v_actor

          AND c.created_at >
              clock_timestamp() - interval '24 hours'

    ) >= 200 THEN

        RAISE EXCEPTION
            'Daily comment limit reached.'
            USING ERRCODE = '22023';

    END IF;

    IF p_parent_id IS NOT NULL THEN

        IF NOT EXISTS (

            SELECT 1

            FROM public.studio_comments c

            WHERE c.id = p_parent_id

              AND c.post_id = p_post_id

              AND c.parent_id IS NULL

              AND admin.can_view_studio_comment(c.id)

        ) THEN

            RAISE EXCEPTION
                'Parent comment unavailable.'
                USING ERRCODE = '22023';

        END IF;

    END IF;

    INSERT INTO public.studio_comments (

        post_id,

        identity_id,

        parent_id,

        body

    )

    VALUES (

        p_post_id,

        v_actor,

        p_parent_id,

        v_body

    )

    RETURNING * INTO v_comment;

    RETURN jsonb_build_object(

        'comment_id', v_comment.id,

        'created_at', v_comment.created_at

    );

END;

$function$;

-- =====================================================
-- REMOVE A COMMENT
-- Comment author or post owner.
-- =====================================================

CREATE FUNCTION public.remove_studio_comment(
    p_comment_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE

    v_actor uuid;

    v_comment uuid;

BEGIN

    v_actor := admin.require_studio_actor();

    UPDATE public.studio_comments c

    SET deleted_at = clock_timestamp()

    WHERE c.id = p_comment_id

      AND c.deleted_at IS NULL

      AND (

          c.identity_id = v_actor

          OR EXISTS (

              SELECT 1

              FROM public.studio_posts p

              WHERE p.id = c.post_id

                AND p.identity_id = v_actor

          )

      )

    RETURNING c.id INTO v_comment;

    IF NOT FOUND THEN

        RAISE EXCEPTION 'Comment access denied.'
            USING ERRCODE = '42501';

    END IF;

    RETURN jsonb_build_object(

        'comment_id', v_comment,

        'removed', true

    );

END;

$function$;

-- =====================================================
-- ENGAGEMENT COUNTERS AND VIEWER STATE
-- =====================================================

CREATE FUNCTION public.get_studio_engagement(
    p_post_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE

    v_actor uuid;

    v_owner uuid;

    v_counts jsonb;

    v_comment_count bigint;

    v_reaction public.studio_reaction_type;

    v_saved boolean := false;

BEGIN

    IF admin.can_view_studio_post(p_post_id)
        IS NOT TRUE THEN

        RETURN NULL;

    END IF;

    SELECT p.identity_id

    INTO v_owner

    FROM public.studio_posts p

    WHERE p.id = p_post_id;

    SELECT p.identity_id

    INTO v_actor

    FROM public.individual_profiles p

    WHERE p.user_id =
        public.current_application_user_id();

    SELECT jsonb_build_object(

        'appreciate',
            count(*) FILTER (
                WHERE r.reaction = 'appreciate'
            ),

        'inspired',
            count(*) FILTER (
                WHERE r.reaction = 'inspired'
            ),

        'impressive',
            count(*) FILTER (
                WHERE r.reaction = 'impressive'
            ),

        'collaborate',
            count(*) FILTER (
                WHERE r.reaction = 'collaborate'
            )

    )

    INTO v_counts

    FROM public.studio_reactions r

    WHERE r.post_id = p_post_id

      AND public.is_identity_public(
          r.identity_id
      )

      AND NOT admin.is_social_pair_blocked(
          v_owner,
          r.identity_id
      );

    SELECT count(*)

    INTO v_comment_count

    FROM public.studio_comments c

    WHERE c.post_id = p_post_id

      AND admin.can_view_studio_comment(c.id);

    IF v_actor IS NOT NULL THEN

        SELECT r.reaction

        INTO v_reaction

        FROM public.studio_reactions r

        WHERE r.post_id = p_post_id

          AND r.identity_id = v_actor;

        v_saved := EXISTS (

            SELECT 1

            FROM public.studio_bookmarks b

            WHERE b.post_id = p_post_id

              AND b.identity_id = v_actor

        );

    END IF;

    RETURN jsonb_build_object(

        'counts', v_counts,

        'comment_count', v_comment_count,

        'viewer_reaction', v_reaction,

        'viewer_saved', v_saved,

        'can_interact',

            v_actor IS NOT NULL

            AND public.is_identity_public(v_actor),

        'can_bookmark',
            v_actor IS NOT NULL,

        'is_owner',
            coalesce(v_actor = v_owner, false)

    );

END;

$function$;

-- =====================================================
-- PAGINATED COMMENTS
-- =====================================================

CREATE FUNCTION public.get_studio_comments(

    p_post_id uuid,

    p_parent_id uuid DEFAULT NULL,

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

    v_owner uuid;

BEGIN

    IF p_limit IS NULL

       OR p_limit NOT BETWEEN 1 AND 50

       OR p_offset IS NULL

       OR p_offset NOT BETWEEN 0 AND 10000 THEN

        RAISE EXCEPTION 'Invalid pagination.'
            USING ERRCODE = '22023';

    END IF;

    IF admin.can_view_studio_post(p_post_id)
        IS NOT TRUE THEN

        RETURN '[]'::jsonb;

    END IF;

    SELECT p.identity_id

    INTO v_owner

    FROM public.studio_posts p

    WHERE p.id = p_post_id;

    SELECT p.identity_id

    INTO v_actor

    FROM public.individual_profiles p

    WHERE p.user_id =
        public.current_application_user_id();

    RETURN (

        SELECT coalesce(

            jsonb_agg(

                jsonb_build_object(

                    'comment_id', q.id,

                    'parent_id', q.parent_id,

                    'identity_id', q.identity_id,

                    'body', q.body,

                    'created_at', q.created_at,

                    'handle', profile.handle,

                    'display_name',
                        profile.display_name,

                    'verification_tier',
                        profile.verification_tier,

                    'can_remove', coalesce(

                        q.identity_id = v_actor

                        OR v_owner = v_actor,

                        false

                    ),

                    'reply_count', (

                        SELECT count(*)

                        FROM public.studio_comments child

                        WHERE child.parent_id = q.id

                          AND admin.can_view_studio_comment(
                              child.id
                          )

                    )

                )

                ORDER BY

                    q.created_at,

                    q.id

            ),

            '[]'::jsonb

        )

        FROM (

            SELECT c.*

            FROM public.studio_comments c

            WHERE c.post_id = p_post_id

              AND c.parent_id IS NOT DISTINCT FROM
                  p_parent_id

              AND admin.can_view_studio_comment(c.id)

            ORDER BY

                c.created_at,

                c.id

            LIMIT p_limit

            OFFSET p_offset

        ) q

        JOIN public.identities i

            ON i.id = q.identity_id

        JOIN LATERAL public.get_public_profile(
            i.handle::text
        ) profile

            ON profile.identity_id = q.identity_id

    );

END;

$function$;

-- =====================================================
-- PRIVATE SAVED CONTENT RETRIEVAL
-- =====================================================

CREATE FUNCTION public.get_my_studio_bookmarks(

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

    IF p_limit IS NULL

       OR p_limit NOT BETWEEN 1 AND 50

       OR p_offset IS NULL

       OR p_offset NOT BETWEEN 0 AND 10000 THEN

        RAISE EXCEPTION 'Invalid pagination.'
            USING ERRCODE = '22023';

    END IF;

    RETURN (

        SELECT coalesce(

            jsonb_agg(

                jsonb_build_object(

                    'post_id', q.post_id,

                    'saved_at', q.created_at,

                    'post',
                        public.get_studio_post(q.post_id)

                )

                ORDER BY

                    q.created_at DESC,

                    q.post_id DESC

            ),

            '[]'::jsonb

        )

        FROM (

            SELECT b.*

            FROM public.studio_bookmarks b

            WHERE b.identity_id = v_actor

              AND admin.can_view_studio_post(b.post_id)

            ORDER BY

                b.created_at DESC,

                b.post_id DESC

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

    admin.require_studio_engagement(uuid),

    admin.can_view_studio_comment(uuid)

FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION

    public.set_studio_reaction(
        uuid,
        public.studio_reaction_type
    ),

    public.set_studio_bookmark(uuid, boolean),

    public.add_studio_comment(uuid, text, uuid),

    public.remove_studio_comment(uuid),

    public.get_studio_engagement(uuid),

    public.get_studio_comments(
        uuid, uuid, integer, integer
    ),

    public.get_my_studio_bookmarks(integer, integer)

FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION

    public.set_studio_reaction(
        uuid,
        public.studio_reaction_type
    ),

    public.set_studio_bookmark(uuid, boolean),

    public.add_studio_comment(uuid, text, uuid),

    public.remove_studio_comment(uuid),

    public.get_my_studio_bookmarks(integer, integer)

TO authenticated;

GRANT EXECUTE ON FUNCTION

    public.get_studio_engagement(uuid),

    public.get_studio_comments(
        uuid, uuid, integer, integer
    )

TO anon, authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
