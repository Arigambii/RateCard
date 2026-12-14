BEGIN;

-- Irreversible user-facing deletion.
ALTER TABLE public.studio_posts
    ADD COLUMN deleted_at timestamptz;

ALTER TABLE public.studio_posts
    ADD CONSTRAINT studio_deleted_posts_archived
    CHECK (
        deleted_at IS NULL
        OR status = 'archived'
    );

-- Prevent existing editing and restoration RPCs
-- from modifying deleted posts.
CREATE FUNCTION admin.protect_deleted_studio_post()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
    IF OLD.deleted_at IS NOT NULL THEN
        RAISE EXCEPTION 'This post has been deleted.'
            USING ERRCODE = '42501';
    END IF;

    RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION
    admin.protect_deleted_studio_post()
FROM PUBLIC, anon, authenticated;

CREATE TRIGGER protect_deleted_studio_post
BEFORE UPDATE ON public.studio_posts
FOR EACH ROW
EXECUTE FUNCTION admin.protect_deleted_studio_post();

-- Authenticated, ownership-checked deletion RPC.
CREATE FUNCTION public.delete_studio_post(
    p_post_id uuid,
    p_expected_version integer
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
    v_actor uuid;
    v_post public.studio_posts%ROWTYPE;
    v_now timestamptz;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Authentication required.'
            USING ERRCODE = '42501';
    END IF;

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

    -- Safe retry after a successful deletion.
    IF v_post.deleted_at IS NOT NULL THEN
        RETURN v_post.id;
    END IF;

    IF p_expected_version IS NULL
       OR v_post.version <> p_expected_version THEN
        RAISE EXCEPTION
            'Post has changed. Refresh and try again.'
            USING ERRCODE = '40001';
    END IF;

    v_now := clock_timestamp();

    UPDATE public.studio_posts
    SET
        status = 'archived',
        deleted_at = v_now,
        archived_at = v_now,
        updated_at = v_now,
        version = version + 1
    WHERE id = v_post.id;

    RETURN v_post.id;
END;
$function$;

REVOKE ALL ON FUNCTION
    public.delete_studio_post(uuid, integer)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
    public.delete_studio_post(uuid, integer)
TO authenticated;

-- Preserve existing media permissions while explicitly
-- denying access to attachments of deleted posts.
CREATE OR REPLACE FUNCTION public.can_read_studio_media(
    p_storage_path text
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
    SELECT EXISTS (
        SELECT 1
        FROM public.studio_post_media m
        JOIN public.studio_posts p
            ON p.id = m.post_id
        WHERE m.storage_path = p_storage_path
          AND m.status = 'ready'
          AND p.deleted_at IS NULL
          AND (
              (
                  public.current_application_user_id()
                      IS NOT NULL
                  AND public.owns_individual_identity(
                      p.identity_id
                  )
              )
              OR admin.can_view_studio_post(p.id)
          )
    );
$function$;

-- Preserve existing owner retrieval behaviour,
-- excluding irreversibly deleted posts.
CREATE OR REPLACE FUNCTION public.get_my_studio_posts(
    p_status public.studio_post_status DEFAULT NULL,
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
              AND p.deleted_at IS NULL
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

COMMIT;
