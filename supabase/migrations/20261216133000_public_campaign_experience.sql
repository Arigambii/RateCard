BEGIN;

-- Short campaign references. Existing references remain valid.

ALTER TABLE public.campaigns
ADD COLUMN short_reference text;

CREATE UNIQUE INDEX campaigns_short_reference_unique
ON public.campaigns(short_reference);

CREATE FUNCTION admin.allocate_campaign_short_reference()
RETURNS text
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    candidate text;
    raw_code text;
BEGIN
    PERFORM pg_catalog.pg_advisory_xact_lock(62061216::bigint);

    FOR attempt IN 1..100 LOOP
        raw_code := '';

        FOR n IN 1..6 LOOP
            raw_code := raw_code ||
                substr(alphabet, 1 + floor(random()*32)::integer, 1);
        END LOOP;

        candidate := substr(raw_code,1,3) || '-' ||
                     substr(raw_code,4,3);

        IF NOT EXISTS (
            SELECT 1 FROM public.campaigns
            WHERE short_reference = candidate
        ) THEN
            RETURN candidate;
        END IF;
    END LOOP;

    RAISE EXCEPTION 'Could not allocate campaign reference.';
END;
$$;

REVOKE ALL ON FUNCTION admin.allocate_campaign_short_reference()
FROM PUBLIC, anon, authenticated, service_role;

DO $$
DECLARE row_id uuid;
BEGIN
    FOR row_id IN
        SELECT id FROM public.campaigns ORDER BY id
    LOOP
        UPDATE public.campaigns
        SET short_reference = admin.allocate_campaign_short_reference()
        WHERE id = row_id;
    END LOOP;
END;
$$;

ALTER TABLE public.campaigns
ALTER COLUMN short_reference SET NOT NULL;

ALTER TABLE public.campaigns
ADD CONSTRAINT campaigns_short_reference_format
CHECK (short_reference ~ '^[A-HJ-NP-Z2-9]{3}-[A-HJ-NP-Z2-9]{3}$');

CREATE FUNCTION admin.assign_campaign_short_reference()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    NEW.short_reference := admin.allocate_campaign_short_reference();
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION admin.assign_campaign_short_reference()
FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER campaigns_assign_short_reference
BEFORE INSERT ON public.campaigns
FOR EACH ROW
EXECUTE FUNCTION admin.assign_campaign_short_reference();

-- Expand hashtag validation to ten hashtags.

DO $$
DECLARE
    rel regclass;
    constraint_name text;
    n integer;
BEGIN
    FOREACH rel IN ARRAY ARRAY[
        'public.campaigns'::regclass,
        'public.creator_manual_campaigns'::regclass
    ] LOOP
        SELECT count(*), min(conname::text)
        INTO n, constraint_name
        FROM pg_catalog.pg_constraint
        WHERE conrelid = rel
          AND contype = 'c'
          AND position(
              '^#[[:alnum:]_]{1,100}$'
              IN pg_get_constraintdef(oid)
          ) > 0;

        IF n <> 1 THEN
            RAISE EXCEPTION 'Unexpected hashtag constraint on %', rel;
        END IF;

        EXECUTE format(
            'ALTER TABLE %s DROP CONSTRAINT %I',
            rel, constraint_name
        );

        EXECUTE format(
            'ALTER TABLE %s ADD CONSTRAINT %I
             CHECK (hashtag IS NULL OR hashtag ~ %L)',
            rel,
            constraint_name,
            '^#[[:alnum:]_]{1,100}( #[[:alnum:]_]{1,100}){0,9}$'
        );
    END LOOP;
END;
$$;

DO $$
DECLARE
    definition text;
    needle text := '^#[[:alnum:]_]{1,100}$';
BEGIN
    SELECT pg_get_functiondef(
        'admin.validate_manual_campaign(text,text,text,text,text,date,date,boolean)'::regprocedure
    ) INTO definition;

    IF (length(definition) -
        length(replace(definition,needle,''))) /
        length(needle) <> 1 THEN
        RAISE EXCEPTION 'Unexpected manual campaign validator.';
    END IF;

    EXECUTE replace(
        definition,
        needle,
        '^#[[:alnum:]_]{1,100}( #[[:alnum:]_]{1,100}){0,9}$'
    );
END;
$$;

-- New claims become public after successful accreditation.
-- Pending claims and existing private records remain protected.

ALTER TABLE public.campaign_participations
ADD COLUMN publish_on_accreditation boolean NOT NULL DEFAULT false;

CREATE FUNCTION public.claim_public_campaign(
    p_campaign_reference text,
    p_creator_role text DEFAULT NULL,
    p_contribution_description text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    result jsonb;
    reference text;
BEGIN
    IF public.current_application_user_id() IS NULL THEN
        RAISE EXCEPTION 'Campaign claim denied.'
        USING ERRCODE = '42501';
    END IF;

    reference := upper(btrim(p_campaign_reference));

    IF reference ~ '^[A-HJ-NP-Z2-9]{3}-?[A-HJ-NP-Z2-9]{3}$' THEN
        reference := replace(reference,'-','');

        SELECT c.campaign_reference INTO reference
        FROM public.campaigns c
        WHERE c.short_reference =
              substr(reference,1,3) || '-' || substr(reference,4,3)
          AND c.visibility = 'public';
    END IF;

    result := public.claim_campaign(
        reference,
        p_creator_role,
        p_contribution_description
    );

    UPDATE public.campaign_participations
    SET publish_on_accreditation = true
    WHERE id = (result->>'id')::uuid;

    RETURN result;
END;
$$;

CREATE FUNCTION admin.publish_new_accreditation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF OLD.status <> 'accredited'
       AND NEW.status = 'accredited'
       AND NEW.publish_on_accreditation THEN
        NEW.visibility := 'public';
    ELSIF NEW.status <> 'accredited' THEN
        NEW.visibility := 'private';
    END IF;

    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION admin.publish_new_accreditation()
FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER campaign_participation_public_on_approval
BEFORE UPDATE OF status ON public.campaign_participations
FOR EACH ROW
EXECUTE FUNCTION admin.publish_new_accreditation();

-- New manual campaigns are public on published profiles.

CREATE FUNCTION public.create_public_manual_campaign(
    p_name text,
    p_description text DEFAULT NULL,
    p_hashtag text DEFAULT NULL,
    p_brand_name text DEFAULT NULL,
    p_creator_role text DEFAULT NULL,
    p_start_date date DEFAULT NULL,
    p_end_date date DEFAULT NULL,
    p_show_dates boolean DEFAULT false,
    p_platforms text[] DEFAULT ARRAY[]::text[]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    result jsonb;
    campaign_id uuid;
BEGIN
    result := public.create_manual_campaign(
        p_name,
        p_description,
        p_hashtag,
        p_brand_name,
        p_creator_role,
        p_start_date,
        p_end_date,
        p_show_dates,
        p_platforms
    );

    campaign_id := (result->>'id')::uuid;

    UPDATE public.creator_manual_campaigns
    SET visibility = 'public'
    WHERE id = campaign_id;

    RETURN admin.manual_campaign_record(campaign_id);
END;
$$;

-- Publish existing creator experiences deliberately.

CREATE FUNCTION public.publish_creator_campaign_experience(
    p_kind text,
    p_id uuid,
    p_expected_version integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE creator_id uuid;
BEGIN
    creator_id := admin.manual_campaign_creator(true);

    IF p_kind = 'manual' THEN
        UPDATE public.creator_manual_campaigns m
        SET visibility = 'public',
            version = m.version + 1,
            updated_at = now()
        WHERE m.id = p_id
          AND m.creator_identity_id = creator_id
          AND m.version = p_expected_version
          AND m.status = 'published'
          AND m.visibility = 'private';

    ELSIF p_kind = 'linked' THEN
        UPDATE public.campaign_participations p
        SET visibility = 'public',
            version = p.version + 1
        FROM public.campaigns c
        WHERE p.id = p_id
          AND p.creator_identity_id = creator_id
          AND p.version = p_expected_version
          AND p.status = 'accredited'
          AND p.visibility = 'private'
          AND c.id = p.campaign_id
          AND c.status = 'published'
          AND c.visibility = 'public'
          AND admin.is_trusted_campaign_organisation(c.organisation_id)
          AND admin.is_campaign_organisation_eligible(c.organisation_id);
    ELSE
        RAISE EXCEPTION 'Invalid campaign kind.'
        USING ERRCODE = '22023';
    END IF;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Campaign unavailable or version changed.'
        USING ERRCODE = '40001';
    END IF;

    RETURN jsonb_build_object(
        'id',p_id,
        'visibility','public',
        'version',p_expected_version+1
    );
END;
$$;

REVOKE ALL ON FUNCTION
    public.claim_public_campaign(text,text,text),
    public.create_public_manual_campaign(
        text,text,text,text,text,date,date,boolean,text[]
    ),
    public.publish_creator_campaign_experience(text,uuid,integer)
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION
    public.claim_public_campaign(text,text,text),
    public.create_public_manual_campaign(
        text,text,text,text,text,date,date,boolean,text[]
    ),
    public.publish_creator_campaign_experience(text,uuid,integer)
TO authenticated;

-- Shared metadata and image visibility rules.

CREATE FUNCTION admin.is_public_creator_campaign_parent(
    p_manual uuid,
    p_linked uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT (
        auth.uid() IS NULL
        OR public.current_application_user_id() IS NOT NULL
    )
    AND (
        (
            p_manual IS NOT NULL
            AND p_linked IS NULL
            AND EXISTS (
                SELECT 1
                FROM public.creator_manual_campaigns m
                WHERE m.id = p_manual
                  AND m.status = 'published'
                  AND m.visibility = 'public'
                  AND public.is_identity_public(m.creator_identity_id)
            )
        )
        OR
        (
            p_linked IS NOT NULL
            AND p_manual IS NULL
            AND EXISTS (
                SELECT 1
                FROM public.campaign_participations p
                JOIN public.campaigns c ON c.id = p.campaign_id
                WHERE p.id = p_linked
                  AND p.status = 'accredited'
                  AND p.visibility = 'public'
                  AND c.status = 'published'
                  AND c.visibility = 'public'
                  AND public.is_identity_public(p.creator_identity_id)
                  AND admin.is_trusted_campaign_organisation(c.organisation_id)
                  AND admin.is_campaign_organisation_eligible(c.organisation_id)
            )
        )
    );
$$;

REVOKE ALL ON FUNCTION
admin.is_public_creator_campaign_parent(uuid,uuid)
FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.is_creator_campaign_media_public(
    p_storage_path text
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.creator_campaign_media m
        WHERE m.storage_path = p_storage_path
          AND m.status = 'ready'
          AND admin.is_public_creator_campaign_parent(
              m.manual_campaign_id,
              m.participation_id
          )
    );
$$;

REVOKE ALL ON FUNCTION public.is_creator_campaign_media_public(text)
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.is_creator_campaign_media_public(text)
TO anon, authenticated;

CREATE POLICY creator_campaign_media_select_public
ON storage.objects
FOR SELECT
TO anon, authenticated
USING (
    bucket_id = 'creator-campaign-media'
    AND public.is_creator_campaign_media_public(name)
);

-- Public profile campaign directory.
-- References, internal notes and reviewer data are excluded.

CREATE FUNCTION public.get_public_creator_campaigns(
    p_handle text,
    p_limit integer DEFAULT 20,
    p_offset integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    creator_id uuid;
    result jsonb;
BEGIN
    IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50
       OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 10000 THEN
        RAISE EXCEPTION 'Invalid pagination.'
        USING ERRCODE = '22023';
    END IF;

    IF auth.uid() IS NOT NULL
       AND public.current_application_user_id() IS NULL THEN
        RAISE EXCEPTION 'Account access denied.'
        USING ERRCODE = '42501';
    END IF;

    SELECT i.id INTO creator_id
    FROM public.identities i
    WHERE lower(i.handle::text) = lower(btrim(p_handle))
      AND i.kind = 'individual'
      AND public.is_identity_public(i.id);

    IF creator_id IS NULL THEN
        RETURN jsonb_build_object('items','[]'::jsonb,'total',0);
    END IF;

    WITH visible AS (
        SELECT
            m.id,
            m.created_at AS sort_date,
            false AS accredited,
            m.name,
            m.description,
            m.hashtag,
            m.brand_name,
            NULL::text AS provider_name,
            m.creator_role,
            CASE WHEN m.show_dates THEN m.start_date END AS start_date,
            CASE WHEN m.show_dates THEN m.end_date END AS end_date,
            NULL::text AS contribution,
            coalesce((
                SELECT jsonb_agg(x.platform_code ORDER BY x.platform_code)
                FROM public.creator_manual_campaign_platforms x
                WHERE x.campaign_id = m.id
            ),'[]'::jsonb) AS platforms
        FROM public.creator_manual_campaigns m
        WHERE m.creator_identity_id = creator_id
          AND admin.is_public_creator_campaign_parent(m.id,NULL)

        UNION ALL

        SELECT
            p.id,
            p.claimed_at,
            true,
            c.name,
            c.description,
            c.hashtag,
            CASE WHEN c.show_brand AND NOT c.conceal_provider
                 THEN c.brand_name END,
            CASE WHEN c.conceal_provider
                 THEN 'Confidential organisation'
                 WHEN i.audience = 'public'
                 THEN i.display_name END,
            p.creator_role,
            CASE WHEN c.show_dates THEN c.start_date END,
            CASE WHEN c.show_dates THEN c.end_date END,
            p.contribution_description,
            coalesce((
                SELECT jsonb_agg(x.platform_code ORDER BY x.platform_code)
                FROM public.campaign_platforms x
                WHERE x.campaign_id = c.id
            ),'[]'::jsonb)
        FROM public.campaign_participations p
        JOIN public.campaigns c ON c.id = p.campaign_id
        JOIN public.identities i ON i.id = c.organisation_id
        WHERE p.creator_identity_id = creator_id
          AND admin.is_public_creator_campaign_parent(NULL,p.id)
    ),
    page AS (
        SELECT *
        FROM visible
        ORDER BY sort_date DESC,id DESC
        LIMIT p_limit OFFSET p_offset
    )
    SELECT jsonb_build_object(
        'total',(SELECT count(*) FROM visible),
        'items',coalesce((
            SELECT jsonb_agg(
                (to_jsonb(page)-'sort_date') ||
                jsonb_build_object('images',coalesce((
                    SELECT jsonb_agg(m.storage_path ORDER BY m.sort_order)
                    FROM public.creator_campaign_media m
                    WHERE m.status = 'ready'
                      AND (
                          (page.accredited AND m.participation_id = page.id)
                          OR
                          (NOT page.accredited AND m.manual_campaign_id = page.id)
                      )
                ),'[]'::jsonb))
                ORDER BY page.sort_date DESC,page.id DESC
            )
            FROM page
        ),'[]'::jsonb)
    ) INTO result;

    RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION
public.get_public_creator_campaigns(text,integer,integer)
FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION
public.get_public_creator_campaigns(text,integer,integer)
TO anon, authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;