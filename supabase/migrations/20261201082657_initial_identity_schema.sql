BEGIN;

-- =====================================================
-- RATECARD - INITIAL IDENTITY SCHEMA
-- Migration: 001
-- =====================================================

-- 1. Required extensions

CREATE EXTENSION IF NOT EXISTS citext
WITH SCHEMA extensions;

-- 2. Enumeration types

CREATE TYPE public.user_status AS ENUM (
    'active',
    'suspended',
    'deactivated'
);

CREATE TYPE public.identity_kind AS ENUM (
    'individual',
    'organisation'
);

CREATE TYPE public.identity_status AS ENUM (
    'draft',
    'published',
    'archived'
);

CREATE TYPE public.visibility_type AS ENUM (
    'public',
    'connections',
    'private'
);

CREATE TYPE public.availability_type AS ENUM (
    'available',
    'unavailable',
    'open_to_collaborations'
);

CREATE TYPE public.organisation_role AS ENUM (
    'owner',
    'admin',
    'member'
);

CREATE TYPE public.membership_status AS ENUM (
    'pending',
    'active',
    'revoked'
);

CREATE TYPE public.category_kind AS ENUM (
    'profession',
    'industry',
    'skill',
    'service'
);

-- =====================================================
-- 3. APPLICATION USERS
-- =====================================================

CREATE TABLE public.users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    auth_subject UUID NOT NULL UNIQUE
        REFERENCES auth.users(id) ON DELETE CASCADE,

    status public.user_status NOT NULL DEFAULT 'active',

    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- =====================================================
-- 4. PROFESSIONAL IDENTITIES
-- =====================================================

CREATE TABLE public.identities (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    kind public.identity_kind NOT NULL,

    handle extensions.citext NOT NULL UNIQUE,

    display_name TEXT NOT NULL,
    bio TEXT,

    status public.identity_status NOT NULL DEFAULT 'draft',

    audience public.visibility_type NOT NULL DEFAULT 'private',

    version INTEGER NOT NULL DEFAULT 1,

    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT valid_handle
        CHECK (
            handle::text ~ '^[a-z0-9_]{3,30}$'
        ),

    CONSTRAINT valid_display_name
        CHECK (
            char_length(trim(display_name))
            BETWEEN 1 AND 150
        ),

    CONSTRAINT valid_bio
        CHECK (
            bio IS NULL OR char_length(bio) <= 5000
        ),

    CONSTRAINT valid_version
        CHECK (version >= 1)
);

-- =====================================================
-- 5. INDIVIDUAL PROFILES
-- =====================================================

CREATE TABLE public.individual_profiles (
    identity_id UUID PRIMARY KEY
        REFERENCES public.identities(id) ON DELETE CASCADE,

    user_id UUID NOT NULL UNIQUE
        REFERENCES public.users(id) ON DELETE CASCADE,

    headline TEXT,
    city TEXT,
    country_code CHAR(2),

    availability public.availability_type
        NOT NULL DEFAULT 'open_to_collaborations',

    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT valid_country_code
        CHECK (
            country_code IS NULL
            OR country_code ~ '^[A-Z]{2}$'
        )
);

-- =====================================================
-- 6. ORGANISATIONS
-- =====================================================

CREATE TABLE public.organisations (
    identity_id UUID PRIMARY KEY
        REFERENCES public.identities(id) ON DELETE CASCADE,

    legal_name TEXT,
    website TEXT,
    country_code CHAR(2),
    description TEXT,

    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT valid_country_code
        CHECK (
            country_code IS NULL
            OR country_code ~ '^[A-Z]{2}$'
        )
);

-- =====================================================
-- 7. ORGANISATION MEMBERS
-- =====================================================

CREATE TABLE public.organisation_members (
    organisation_id UUID NOT NULL
        REFERENCES public.organisations(identity_id)
        ON DELETE CASCADE,

    user_id UUID NOT NULL
        REFERENCES public.users(id)
        ON DELETE RESTRICT,

    role public.organisation_role NOT NULL DEFAULT 'member',

    status public.membership_status NOT NULL DEFAULT 'pending',

    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    PRIMARY KEY (organisation_id, user_id)
);

-- Only one active owner per organisation.

CREATE UNIQUE INDEX idx_organisation_active_owner
ON public.organisation_members (organisation_id)
WHERE role = 'owner' AND status = 'active';

CREATE INDEX idx_organisation_members_user
ON public.organisation_members (user_id);

-- =====================================================
-- 8. PROFESSIONAL CATEGORIES
-- =====================================================

CREATE TABLE public.categories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    kind public.category_kind NOT NULL,

    name extensions.citext NOT NULL,

    active BOOLEAN NOT NULL DEFAULT true,

    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    UNIQUE (kind, name),

    CONSTRAINT valid_category_name
        CHECK (
            char_length(trim(name::text))
            BETWEEN 1 AND 100
        )
);

-- =====================================================
-- 9. IDENTITY CATEGORY RELATIONSHIPS
-- =====================================================

CREATE TABLE public.identity_categories (
    identity_id UUID NOT NULL
        REFERENCES public.identities(id)
        ON DELETE CASCADE,

    category_id UUID NOT NULL
        REFERENCES public.categories(id)
        ON DELETE RESTRICT,

    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    PRIMARY KEY (identity_id, category_id)
);

CREATE INDEX idx_identity_categories_category
ON public.identity_categories (category_id);

-- =====================================================
-- 10. SEARCH INDEXES
-- =====================================================

CREATE INDEX idx_identities_kind
ON public.identities (kind);

CREATE INDEX idx_identities_status_audience
ON public.identities (status, audience);

CREATE INDEX idx_profiles_location
ON public.individual_profiles (country_code, city);

CREATE INDEX idx_profiles_availability
ON public.individual_profiles (availability);

-- =====================================================
-- 11. AUTOMATIC TIMESTAMP MANAGEMENT
-- =====================================================

CREATE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$;

CREATE TRIGGER users_updated_at
BEFORE UPDATE ON public.users
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER identities_updated_at
BEFORE UPDATE ON public.identities
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER individual_profiles_updated_at
BEFORE UPDATE ON public.individual_profiles
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER organisations_updated_at
BEFORE UPDATE ON public.organisations
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER organisation_members_updated_at
BEFORE UPDATE ON public.organisation_members
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

-- =====================================================
-- 12. ROW-LEVEL SECURITY
-- =====================================================

ALTER TABLE public.users
ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.identities
ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.individual_profiles
ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.organisations
ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.organisation_members
ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.categories
ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.identity_categories
ENABLE ROW LEVEL SECURITY;

-- Deny direct client access initially.
-- Explicit grants and policies will be introduced
-- alongside the authentication and profile APIs.

REVOKE ALL ON TABLE
    public.users,
    public.identities,
    public.individual_profiles,
    public.organisations,
    public.organisation_members,
    public.categories,
    public.identity_categories
FROM PUBLIC, anon, authenticated;

-- =====================================================
-- 13. SEED INITIAL PROFESSIONAL CLASSIFICATIONS
-- =====================================================

INSERT INTO public.categories (kind, name)
VALUES
    ('profession', 'Entrepreneur'),
    ('profession', 'Influencer'),
    ('profession', 'Content Creator'),
    ('profession', 'Photographer'),
    ('profession', 'Videographer'),
    ('profession', 'Musician'),
    ('profession', 'Graphic Designer'),
    ('profession', 'Fashion Designer'),
    ('profession', 'Model'),
    ('profession', 'UGC Creator'),
    ('profession', 'Digital Marketer'),
    ('profession', 'Software Developer'),
    ('profession', 'Consultant'),
    ('profession', 'Freelancer'),
    ('profession', 'Business Owner'),
    ('profession', 'Creative Director'),
    ('profession', 'Event Organiser'),
    ('industry', 'Fashion'),
    ('industry', 'Entertainment'),
    ('industry', 'Technology'),
    ('industry', 'Marketing'),
    ('industry', 'Media'),
    ('industry', 'Photography'),
    ('industry', 'Music'),
    ('industry', 'Hospitality'),
    ('industry', 'Fitness'),
    ('industry', 'Beauty'),
    ('industry', 'Lifestyle');

COMMIT;