BEGIN;

-- =====================================================
-- STUDIO ENUMS
-- =====================================================

CREATE TYPE public.studio_post_status AS ENUM (
    'draft',
    'published',
    'archived'
);

CREATE TYPE public.studio_post_audience AS ENUM (
    'public',
    'connections',
    'private'
);

CREATE TYPE public.studio_post_type AS ENUM (
    'general',
    'work_in_progress',
    'experiment',
    'inspiration',
    'achievement',
    'question'
);

-- =====================================================
-- STUDIO POSTS
-- =====================================================

CREATE TABLE public.studio_posts (

    id uuid PRIMARY KEY
        DEFAULT gen_random_uuid(),

    identity_id uuid NOT NULL
        REFERENCES public.identities(id)
        ON DELETE CASCADE,

    body text NOT NULL,

    post_type public.studio_post_type
        NOT NULL DEFAULT 'general',

    audience public.studio_post_audience
        NOT NULL DEFAULT 'public',

    status public.studio_post_status
        NOT NULL DEFAULT 'draft',

    version integer NOT NULL DEFAULT 1,

    created_at timestamptz NOT NULL
        DEFAULT clock_timestamp(),

    updated_at timestamptz NOT NULL
        DEFAULT clock_timestamp(),

    published_at timestamptz,

    edited_at timestamptz,

    archived_at timestamptz,

    restricted_at timestamptz,

    restriction_reason text,

    CHECK (
        char_length(btrim(body))
        BETWEEN 1 AND 5000
    ),

    CHECK (version >= 1),

    CHECK (

        status <> 'published'

        OR published_at IS NOT NULL

    ),

    CHECK (

        (status = 'archived')
        = (archived_at IS NOT NULL)

    ),

    CHECK (

        (restricted_at IS NULL)
        = (restriction_reason IS NULL)

    ),

    CHECK (

        restriction_reason IS NULL

        OR char_length(
            btrim(restriction_reason)
        ) BETWEEN 10 AND 1000

    )

);

-- =====================================================
-- CONTENT RETRIEVAL INDEXES
-- =====================================================

CREATE INDEX studio_posts_owner_idx

ON public.studio_posts (
    identity_id,
    status,
    created_at DESC,
    id DESC
);

CREATE INDEX studio_posts_published_idx

ON public.studio_posts (
    identity_id,
    published_at DESC,
    id DESC
)

WHERE status = 'published'

  AND restricted_at IS NULL;

CREATE INDEX studio_posts_public_timeline_idx

ON public.studio_posts (
    published_at DESC,
    id DESC
)

WHERE status = 'published'

  AND audience = 'public'

  AND restricted_at IS NULL;

-- =====================================================
-- DATABASE SECURITY
-- =====================================================

ALTER TABLE public.studio_posts
ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.studio_posts

FROM PUBLIC, anon, authenticated, service_role;

-- =====================================================
-- INTERNAL OWNER AUTHORIZATION
-- =====================================================

CREATE FUNCTION admin.require_studio_actor()
RETURNS uuid
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE

    v_actor uuid;

    v_user uuid;

BEGIN

    v_actor := admin.get_social_actor();

    v_user :=
        public.current_application_user_id();

    -- Serialize writes to an owner's Studio.

    PERFORM i.id

    FROM public.identities i

    WHERE i.id = v_actor

      AND i.status <> 'archived'

    FOR UPDATE;

    IF NOT FOUND THEN

        RAISE EXCEPTION 'Identity unavailable.'
            USING ERRCODE = '42501';

    END IF;

    PERFORM u.id

    FROM public.users u

    WHERE u.id = v_user

      AND u.status = 'active'

    FOR UPDATE;

    IF NOT FOUND THEN

        RAISE EXCEPTION 'Account unavailable.'
            USING ERRCODE = '42501';

    END IF;

    IF admin.get_social_actor() <> v_actor THEN

        RAISE EXCEPTION 'Identity has changed.'
            USING ERRCODE = '42501';

    END IF;

    IF NOT public.owns_individual_identity(
        v_actor
    ) THEN

        RAISE EXCEPTION 'Identity access denied.'
            USING ERRCODE = '42501';

    END IF;

    RETURN v_actor;

END;

$function$;

-- =====================================================
-- CENTRALIZED STUDIO CONTENT VISIBILITY
-- =====================================================

CREATE FUNCTION admin.can_view_studio_post(
    p_post_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE

    v_post public.studio_posts%ROWTYPE;

    v_viewer_user uuid;

    v_viewer_identity uuid;

BEGIN

    SELECT p.*

    INTO v_post

    FROM public.studio_posts p

    WHERE p.id = p_post_id;

    IF NOT FOUND THEN
        RETURN false;
    END IF;

    -- Public Studio retrieval must not expose
    -- drafts, archived or restricted content.

    IF v_post.status <> 'published'

       OR v_post.restricted_at IS NOT NULL THEN

        RETURN false;

    END IF;

    -- Inherit profile publication, moderation,
    -- account eligibility and block restrictions.

    IF public.is_identity_public(
        v_post.identity_id
    ) IS NOT TRUE THEN

        RETURN false;

    END IF;

    v_viewer_user :=
        public.current_application_user_id();

    -- Authenticated suspended or deactivated
    -- accounts cannot consume Studio content.

    IF auth.uid() IS NOT NULL

       AND v_viewer_user IS NULL THEN

        RETURN false;

    END IF;

    SELECT p.identity_id

    INTO v_viewer_identity

    FROM public.individual_profiles p

    WHERE p.user_id = v_viewer_user;

    -- Owners can view their own published posts.

    IF v_viewer_identity = v_post.identity_id THEN
        RETURN true;
    END IF;

    IF v_post.audience = 'public' THEN
        RETURN true;
    END IF;

    IF v_post.audience = 'private'

       OR v_viewer_identity IS NULL THEN

        RETURN false;

    END IF;

    IF public.is_identity_public(
        v_viewer_identity
    ) IS NOT TRUE THEN

        RETURN false;

    END IF;

    -- Connections-only content requires an
    -- accepted mutual professional relationship.

    RETURN EXISTS (

        SELECT 1

        FROM public.identity_connections c

        WHERE c.identity_a_id = least(
            v_viewer_identity,
            v_post.identity_id
        )

          AND c.identity_b_id = greatest(
              v_viewer_identity,
              v_post.identity_id
          )

          AND c.status = 'accepted'

          AND NOT admin.is_social_pair_blocked(
              v_viewer_identity,
              v_post.identity_id
          )

    );

END;

$function$;

-- =====================================================
-- CREATE / EDIT STUDIO POST
-- =====================================================

CREATE FUNCTION public.save_studio_post(

    p_body text,

    p_post_type public.studio_post_type
        DEFAULT 'general',

    p_audience public.studio_post_audience
        DEFAULT 'public',

    p_post_id uuid DEFAULT NULL,

    p_expected_version integer DEFAULT NULL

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

    v_post public.studio_posts%ROWTYPE;

BEGIN

    v_actor := admin.require_studio_actor();

    v_body := btrim(coalesce(p_body, ''));

    IF char_length(v_body)
        NOT BETWEEN 1 AND 5000 THEN

        RAISE EXCEPTION
            'Posts must contain between 1 and 5000 characters.'
            USING ERRCODE = '22023';

    END IF;

    IF p_post_type IS NULL

       OR p_audience IS NULL THEN

        RAISE EXCEPTION
            'Invalid post classification or audience.'
            USING ERRCODE = '22023';

    END IF;

    IF p_post_id IS NULL THEN

        IF p_expected_version IS NOT NULL THEN

            RAISE EXCEPTION
                'New posts must not specify a version.'
                USING ERRCODE = '22023';

        END IF;

        -- Initial anti-spam protection.
        -- Includes drafts and archived posts.

        IF (

            SELECT count(*)

            FROM public.studio_posts p

            WHERE p.identity_id = v_actor

              AND p.created_at >
                  clock_timestamp() - interval '24 hours'

        ) >= 100 THEN

            RAISE EXCEPTION
                'Daily post creation limit reached.'
                USING ERRCODE = '22023';

        END IF;

        INSERT INTO public.studio_posts (

            identity_id,

            body,

            post_type,

            audience

        )

        VALUES (

            v_actor,

            v_body,

            p_post_type,

            p_audience

        )

        RETURNING * INTO v_post;

    ELSE

        SELECT p.*

        INTO v_post

        FROM public.studio_posts p

        WHERE p.id = p_post_id

          AND p.identity_id = v_actor

        FOR UPDATE;

        IF NOT FOUND THEN

            RAISE EXCEPTION 'Post access denied.'
                USING ERRCODE = '42501';

        END IF;

        IF p_expected_version IS NULL

           OR v_post.version <>
               p_expected_version THEN

            RAISE EXCEPTION
                'Post has changed. Refresh and try again.'
                USING ERRCODE = '40001';

        END IF;

        IF v_post.status = 'archived'

           OR v_post.restricted_at IS NOT NULL THEN

            RAISE EXCEPTION
                'This post cannot currently be edited.'
                USING ERRCODE = '22023';

        END IF;

        UPDATE public.studio_posts p

        SET

            body = v_body,

            post_type = p_post_type,

            audience = p_audience,

            version = p.version + 1,

            updated_at = clock_timestamp(),

            edited_at = CASE

                WHEN p.status = 'published'

                THEN clock_timestamp()

                ELSE p.edited_at

            END

        WHERE p.id = p_post_id

        RETURNING * INTO v_post;

    END IF;

    RETURN to_jsonb(v_post);

END;

$function$;

-- =====================================================
-- PUBLICATION AND ARCHIVING
-- =====================================================

CREATE FUNCTION public.set_studio_post_status(

    p_post_id uuid,

    p_expected_version integer,

    p_status public.studio_post_status

)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE

    v_actor uuid;

    v_post public.studio_posts%ROWTYPE;

    v_now timestamptz;

BEGIN

    v_actor := admin.require_studio_actor();

    SELECT p.*

    INTO v_post

    FROM public.studio_posts p

    WHERE p.id = p_post_id

      AND p.identity_id = v_actor

    FOR UPDATE;

    IF NOT FOUND THEN

        RAISE EXCEPTION 'Post access denied.'
            USING ERRCODE = '42501';

    END IF;

    IF p_expected_version IS NULL

       OR v_post.version <>
           p_expected_version THEN

        RAISE EXCEPTION
            'Post has changed. Refresh and try again.'
            USING ERRCODE = '40001';

    END IF;

    IF p_status IS NULL

       OR p_status = v_post.status THEN

        RAISE EXCEPTION 'Invalid status transition.'
            USING ERRCODE = '22023';

    END IF;

    IF v_post.status = 'archived'

       AND p_status <> 'draft' THEN

        RAISE EXCEPTION
            'Archived posts must be restored as drafts first.'
            USING ERRCODE = '22023';

    END IF;

    IF p_status = 'published' THEN

        IF v_post.restricted_at IS NOT NULL THEN

            RAISE EXCEPTION 'Post is restricted.'
                USING ERRCODE = '42501';

        END IF;

        IF public.is_identity_public(
            v_actor
        ) IS NOT TRUE THEN

            RAISE EXCEPTION
                'Publish your public professional profile first.'
                USING ERRCODE = '42501';

        END IF;

    END IF;

    v_now := clock_timestamp();

    UPDATE public.studio_posts p

    SET

        status = p_status,

        version = p.version + 1,

        updated_at = v_now,

        published_at = CASE

            WHEN p_status = 'published'

            THEN coalesce(
                p.published_at,
                v_now
            )

            ELSE p.published_at

        END,

        archived_at = CASE

            WHEN p_status = 'archived'

            THEN v_now

            ELSE NULL

        END

    WHERE p.id = p_post_id

    RETURNING * INTO v_post;

    RETURN to_jsonb(v_post);

END;

$function$;

-- =====================================================
-- OWNER STUDIO WORKSPACE
-- =====================================================

CREATE FUNCTION public.get_my_studio_posts(

    p_status public.studio_post_status
        DEFAULT NULL,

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

                to_jsonb(q)

                ORDER BY
                    q.created_at DESC,
                    q.id DESC

            ),

            '[]'::jsonb

        )

        FROM (

            SELECT p.*

            FROM public.studio_posts p

            WHERE p.identity_id = v_actor

              AND (

                  p_status IS NULL

                  OR p.status = p_status

              )

            ORDER BY

                p.created_at DESC,

                p.id DESC

            LIMIT p_limit

            OFFSET p_offset

        ) q

    );

END;

$function$;

-- =====================================================
-- PUBLIC / VIEWER-AUTHORIZED STUDIO
-- =====================================================

CREATE FUNCTION public.get_profile_studio(

    p_handle text,

    p_limit integer DEFAULT 24,

    p_offset integer DEFAULT 0

)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

DECLARE

    v_identity uuid;

BEGIN

    IF p_limit IS NULL

       OR p_limit NOT BETWEEN 1 AND 50

       OR p_offset IS NULL

       OR p_offset NOT BETWEEN 0 AND 10000 THEN

        RAISE EXCEPTION 'Invalid pagination.'
            USING ERRCODE = '22023';

    END IF;

    SELECT i.id

    INTO v_identity

    FROM public.identities i

    WHERE i.handle::text =
        lower(btrim(p_handle))

      AND public.is_identity_public(i.id);

    IF NOT FOUND THEN

        RETURN '[]'::jsonb;

    END IF;

    RETURN (

        SELECT coalesce(

            jsonb_agg(

                jsonb_build_object(

                    'post_id', q.id,

                    'identity_id', q.identity_id,

                    'body', q.body,

                    'post_type', q.post_type,

                    'audience', q.audience,

                    'published_at', q.published_at,

                    'edited_at', q.edited_at

                )

                ORDER BY

                    q.published_at DESC,

                    q.id DESC

            ),

            '[]'::jsonb

        )

        FROM (

            SELECT p.*

            FROM public.studio_posts p

            WHERE p.identity_id = v_identity

              AND p.status = 'published'

              AND p.restricted_at IS NULL

              AND admin.can_view_studio_post(
                  p.id
              )

            ORDER BY

                p.published_at DESC,

                p.id DESC

            LIMIT p_limit

            OFFSET p_offset

        ) q

    );

END;

$function$;

-- =====================================================
-- INDIVIDUAL POST RETRIEVAL
-- =====================================================

CREATE FUNCTION public.get_studio_post(
    p_post_id uuid
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

    SELECT jsonb_build_object(

        'post_id', p.id,

        'identity_id', p.identity_id,

        'handle', i.handle::text,

        'display_name', i.display_name,

        'body', p.body,

        'post_type', p.post_type,

        'audience', p.audience,

        'published_at', p.published_at,

        'edited_at', p.edited_at

    )

    FROM public.studio_posts p

    JOIN public.identities i
        ON i.id = p.identity_id

    WHERE p.id = p_post_id

      AND admin.can_view_studio_post(p.id);

$function$;

-- =====================================================
-- FUNCTION SECURITY
-- =====================================================

REVOKE ALL ON FUNCTION

    admin.require_studio_actor(),

    admin.can_view_studio_post(uuid)

FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION

    public.save_studio_post(
        text,
        public.studio_post_type,
        public.studio_post_audience,
        uuid,
        integer
    ),

    public.set_studio_post_status(
        uuid,
        integer,
        public.studio_post_status
    ),

    public.get_my_studio_posts(
        public.studio_post_status,
        integer,
        integer
    ),

    public.get_profile_studio(
        text,
        integer,
        integer
    ),

    public.get_studio_post(uuid)

FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION

    public.save_studio_post(
        text,
        public.studio_post_type,
        public.studio_post_audience,
        uuid,
        integer
    ),

    public.set_studio_post_status(
        uuid,
        integer,
        public.studio_post_status
    ),

    public.get_my_studio_posts(
        public.studio_post_status,
        integer,
        integer
    )

TO authenticated;

GRANT EXECUTE ON FUNCTION

    public.get_profile_studio(
        text,
        integer,
        integer
    ),

    public.get_studio_post(uuid)

TO anon, authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
