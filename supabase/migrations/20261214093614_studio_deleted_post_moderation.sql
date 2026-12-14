BEGIN;

CREATE OR REPLACE FUNCTION admin.protect_deleted_studio_post()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
    IF OLD.deleted_at IS NULL THEN
        RETURN NEW;
    END IF;

    -- Permit only a first-time moderation restriction.
    -- All other post fields must remain unchanged.
    IF OLD.restricted_at IS NULL
       AND NEW.restricted_at IS NOT NULL
       AND NEW.restriction_reason IS NOT NULL
       AND NEW.version = OLD.version + 1
       AND (
           to_jsonb(NEW) - ARRAY[
               'restricted_at',
               'restriction_reason',
               'version',
               'updated_at'
           ]::text[]
       ) = (
           to_jsonb(OLD) - ARRAY[
               'restricted_at',
               'restriction_reason',
               'version',
               'updated_at'
           ]::text[]
       )
    THEN
        PERFORM admin.require_report_moderator();
        PERFORM admin.require_permission('reports.enforce');

        RETURN NEW;
    END IF;

    RAISE EXCEPTION 'This post has been deleted.'
        USING ERRCODE = '42501';
END;
$function$;

COMMIT;
