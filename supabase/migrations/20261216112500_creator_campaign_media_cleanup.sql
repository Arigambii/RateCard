BEGIN;

CREATE INDEX creator_campaign_media_removed_cleanup_idx
ON public.creator_campaign_media (removed_at, id)
WHERE status = 'removed';

-- A bounded, privileged transition. Expired reservations are never revived.
CREATE FUNCTION public.expire_creator_campaign_media(p_limit integer DEFAULT 100)
RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE v_count integer;
BEGIN
    IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 THEN
        RAISE EXCEPTION 'Invalid cleanup batch size.' USING ERRCODE = '22023';
    END IF;
    WITH candidates AS (
        SELECT m.id FROM public.creator_campaign_media m
        WHERE m.status = 'pending'
          AND m.created_at <= now() - interval '1 hour'
        ORDER BY m.created_at, m.id
        LIMIT p_limit FOR UPDATE SKIP LOCKED
    )
    UPDATE public.creator_campaign_media m
    SET status = 'removed', removed_at = clock_timestamp()
    FROM candidates c
    WHERE m.id = c.id AND m.status = 'pending'
      AND m.created_at <= now() - interval '1 hour';
    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN v_count;
END;
$function$;

-- Return only committed tombstones whose object still exists.
-- The caller must use the Storage API; never delete storage.objects via SQL.
CREATE FUNCTION public.get_creator_campaign_media_cleanup_candidates(p_limit integer DEFAULT 100)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
    IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 THEN
        RAISE EXCEPTION 'Invalid cleanup batch size.' USING ERRCODE = '22023';
    END IF;
    RETURN COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
            'media_id', c.id, 'storage_path', c.storage_path,
            'byte_size', c.byte_size
        ) ORDER BY c.removed_at, c.id)
        FROM (
            SELECT m.id, m.storage_path, m.byte_size, m.removed_at
            FROM public.creator_campaign_media m
            JOIN storage.objects o ON o.bucket_id = 'creator-campaign-media'
                                  AND o.name = m.storage_path
            WHERE m.status = 'removed'
              AND m.removed_at <= now() - interval '24 hours'
            ORDER BY m.removed_at, m.id
            LIMIT p_limit
        ) c
    ), '[]'::jsonb);
END;
$function$;

REVOKE ALL ON FUNCTION public.expire_creator_campaign_media(integer)
FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.get_creator_campaign_media_cleanup_candidates(integer)
FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.expire_creator_campaign_media(integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_creator_campaign_media_cleanup_candidates(integer) TO service_role;
NOTIFY pgrst, 'reload schema';

COMMIT;
