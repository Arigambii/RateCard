BEGIN;

-- =====================================================
-- RATECARD - AUTOMATIC USER PROVISIONING
-- Migration: 002
-- =====================================================

-- Automatically create an application user
-- whenever a new Supabase Auth account is created.

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    INSERT INTO public.users (
        auth_subject,
        status
    )
    VALUES (
        NEW.id,
        'active'
    )
    ON CONFLICT (auth_subject) DO NOTHING;

    RETURN NEW;
END;
$$;

-- Prevent direct execution by application clients.

REVOKE ALL ON FUNCTION public.handle_new_user()
FROM PUBLIC, anon, authenticated;

-- Register the authentication trigger.

CREATE TRIGGER on_auth_user_created
AFTER INSERT ON auth.users
FOR EACH ROW
EXECUTE FUNCTION public.handle_new_user();

-- Provision any existing authentication accounts.

INSERT INTO public.users (auth_subject)
SELECT id
FROM auth.users
ON CONFLICT (auth_subject) DO NOTHING;

-- Allow authenticated users to read
-- their own application account only.

GRANT SELECT ON public.users TO authenticated;

CREATE POLICY users_select_own
ON public.users
FOR SELECT
TO authenticated
USING (
    auth_subject = (SELECT auth.uid())
);

COMMIT;