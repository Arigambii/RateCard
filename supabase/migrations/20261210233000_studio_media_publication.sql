BEGIN;

-- =====================================================
-- REPLACE BODY LENGTH CONSTRAINT
-- =====================================================

DO $migration$
DECLARE
    v_constraint text;
    v_count integer;
BEGIN

    SELECT count(*), min(c.conname)

    INTO v_count, v_constraint

    FROM pg_catalog.pg_constraint c

    WHERE c.conrelid =
        'public.studio_posts'::regclass

      AND c.contype = 'c'

      AND pg_get_constraintdef(c.oid)
          LIKE '%char_length(btrim(body))%';

    IF v_count <> 1 THEN
        RAISE EXCEPTION
            'Unexpected Studio body constraint configuration.';
    END IF;

    EXECUTE format(
        'ALTER TABLE public.studio_posts DROP CONSTRAINT %I',
        v_constraint
    );

END;
$migration$;

ALTER TABLE public.studio_posts

ADD CONSTRAINT studio_post_body_length

CHECK (
    char_length(btrim(body)) <= 5000
);

-- =====================================================
-- UPDATE POST CREATION / EDITING
-- =====================================================

CREATE OR REPLACE FUNCTION public.save_studio_post(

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

    IF char_length(v_body) > 5000 THEN

        RAISE EXCEPTION
            'Posts may contain up to 5000 characters.'
            USING ERRCODE = '22023';

    END IF;

    IF p_post_type IS NULL
       OR p_audience IS NULL THEN

        RAISE EXCEPTION
            'Invalid classification or audience.'
            USING ERRCODE = '22023';

    END IF;

    IF p_post_id IS NULL THEN

        IF p_expected_version IS NOT NULL THEN

            RAISE EXCEPTION
                'New posts must not specify a version.'
                USING ERRCODE = '22023';

        END IF;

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
-- PUBLICATION INTEGRITY
-- =====================================================

CREATE OR REPLACE FUNCTION
    admin.validate_studio_publication()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$

BEGIN

    IF NEW.status = 'published' THEN

        IF EXISTS (

            SELECT 1

            FROM public.studio_post_media m

            WHERE m.post_id = NEW.id

              AND m.status = 'pending'

        ) THEN

            RAISE EXCEPTION
                'Complete or remove pending attachments before publishing.'
                USING ERRCODE = '22023';

        END IF;

        IF char_length(btrim(NEW.body)) = 0

           AND NOT EXISTS (

               SELECT 1

               FROM public.studio_post_media m

               WHERE m.post_id = NEW.id

                 AND m.status = 'ready'

           ) THEN

            RAISE EXCEPTION
                'Add text or an attachment before publishing.'
                USING ERRCODE = '22023';

        END IF;

    END IF;

    RETURN NEW;

END;

$function$;

-- =====================================================
-- BATCH MEDIA RETRIEVAL
-- Avoid one metadata RPC per timeline entry.
-- =====================================================

CREATE FUNCTION public.get_studio_media_batch(
    p_post_ids uuid[]
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$

BEGIN

    IF p_post_ids IS NULL

       OR cardinality(p_post_ids) > 50 THEN

        RAISE EXCEPTION
            'Invalid media retrieval batch.'
            USING ERRCODE = '22023';

    END IF;

    RETURN (

        SELECT coalesce(

            jsonb_agg(

                jsonb_build_object(

                    'post_id', m.post_id,

                    'media_id', m.id,

                    'media_type', m.media_type,

                    'mime_type', m.mime_type,

                    'storage_path', m.storage_path,

                    'byte_size', m.byte_size,

                    'alt_text', m.alt_text,

                    'sort_order', m.sort_order

                )

                ORDER BY

                    m.post_id,

                    m.sort_order,

                    m.id

            ),

            '[]'::jsonb

        )

        FROM public.studio_post_media m

        WHERE m.post_id = ANY(p_post_ids)

          AND m.status = 'ready'

          AND admin.can_view_studio_post(
              m.post_id
          )

    );

END;

$function$;

REVOKE ALL ON FUNCTION

    public.get_studio_media_batch(uuid[]),

    admin.validate_studio_publication()

FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION

    public.get_studio_media_batch(uuid[])

TO anon, authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
