BEGIN;

-- =====================================================
-- RATECARD: CAMPAIGN FOUNDATION
-- =====================================================

CREATE TYPE public.campaign_status AS ENUM (
    'draft',
    'published',
    'archived'
);

CREATE TYPE public.campaign_participation_status AS ENUM (
    'pending',
    'accredited',
    'declined',
    'revoked',
    'withdrawn'
);

-- =====================================================
-- ORGANISATION CAMPAIGNS
-- =====================================================

CREATE TABLE public.campaigns (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    organisation_id uuid NOT NULL
        REFERENCES public.organisations(identity_id)
        ON DELETE RESTRICT,

    campaign_reference text NOT NULL UNIQUE
        DEFAULT (
            'RC-' ||
            upper(replace(gen_random_uuid()::text, '-', ''))
        ),

    name text NOT NULL,
    description text,
    hashtag text,
    brand_name text,

    brand_identity_id uuid
        REFERENCES public.organisations(identity_id)
        ON DELETE SET NULL,

    start_date date,
    end_date date,
    internal_notes text,

    conceal_provider boolean NOT NULL DEFAULT false,
    show_dates boolean NOT NULL DEFAULT false,
    show_brand boolean NOT NULL DEFAULT false,

    visibility text NOT NULL DEFAULT 'private',

    status public.campaign_status
        NOT NULL DEFAULT 'draft',

    accepting_claims boolean NOT NULL DEFAULT false,

    created_by uuid NOT NULL,

    version integer NOT NULL DEFAULT 1,

    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),

    CHECK (
        char_length(btrim(name)) BETWEEN 1 AND 150
    ),

    CHECK (
        description IS NULL
        OR char_length(description) <= 5000
    ),

    CHECK (
        hashtag IS NULL
        OR hashtag ~ '^#[[:alnum:]_]{1,100}$'
    ),

    CHECK (
        brand_name IS NULL
        OR char_length(btrim(brand_name))
            BETWEEN 1 AND 150
    ),

    CHECK (
        internal_notes IS NULL
        OR char_length(internal_notes) <= 10000
    ),

    CHECK (
        end_date IS NULL
        OR (
            start_date IS NOT NULL
            AND end_date >= start_date
        )
    ),

    CHECK (
        visibility IN ('public', 'private')
    ),

    CHECK (
        NOT accepting_claims
        OR status = 'published'
    ),

    CHECK (
        campaign_reference ~ '^RC-[A-F0-9]{32}$'
    ),

    CHECK (version >= 1)
);

CREATE INDEX campaigns_organisation_idx
ON public.campaigns (
    organisation_id,
    status,
    created_at DESC
);

-- =====================================================
-- CAMPAIGN PLATFORM ASSOCIATIONS
-- =====================================================

CREATE TABLE public.campaign_platforms (
    campaign_id uuid NOT NULL
        REFERENCES public.campaigns(id)
        ON DELETE CASCADE,

    platform_code text NOT NULL
        REFERENCES public.external_platforms(code)
        ON DELETE RESTRICT,

    created_at timestamptz NOT NULL DEFAULT now(),

    PRIMARY KEY (campaign_id, platform_code)
);

CREATE INDEX campaign_platforms_lookup_idx
ON public.campaign_platforms (
    platform_code,
    campaign_id
);

-- =====================================================
-- CREATOR PARTICIPATION
-- =====================================================

CREATE TABLE public.campaign_participations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    campaign_id uuid NOT NULL
        REFERENCES public.campaigns(id)
        ON DELETE RESTRICT,

    creator_identity_id uuid NOT NULL
        REFERENCES public.individual_profiles(identity_id)
        ON DELETE RESTRICT,

    status public.campaign_participation_status
        NOT NULL DEFAULT 'pending',

    creator_role text,
    contribution_description text,

    visibility text NOT NULL DEFAULT 'private',

    claimed_at timestamptz NOT NULL DEFAULT now(),

    reviewed_by uuid,
    reviewed_at timestamptz,
    review_reason text,

    version integer NOT NULL DEFAULT 1,

    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),

    UNIQUE (campaign_id, creator_identity_id),

    CHECK (
        visibility IN ('public', 'private')
    ),

    CHECK (
        creator_role IS NULL
        OR char_length(creator_role) <= 150
    ),

    CHECK (
        contribution_description IS NULL
        OR char_length(contribution_description) <= 3000
    ),

    CHECK (
        review_reason IS NULL
        OR char_length(review_reason) <= 1000
    ),

    CHECK (
        status NOT IN (
            'accredited',
            'declined',
            'revoked'
        )
        OR (
            reviewed_by IS NOT NULL
            AND reviewed_at IS NOT NULL
        )
    ),

    CHECK (version >= 1)
);

CREATE INDEX campaign_participations_creator_idx
ON public.campaign_participations (
    creator_identity_id,
    status,
    visibility
);

CREATE INDEX campaign_participations_review_idx
ON public.campaign_participations (
    campaign_id,
    status,
    claimed_at DESC
);

-- =====================================================
-- MANUAL / UNACCREDITED CAMPAIGNS
-- =====================================================

CREATE TABLE public.creator_manual_campaigns (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    creator_identity_id uuid NOT NULL
        REFERENCES public.individual_profiles(identity_id)
        ON DELETE CASCADE,

    name text NOT NULL,
    description text,
    hashtag text,
    brand_name text,
    creator_role text,

    start_date date,
    end_date date,

    show_dates boolean NOT NULL DEFAULT false,

    visibility text NOT NULL DEFAULT 'private',

    status public.campaign_status
        NOT NULL DEFAULT 'draft',

    version integer NOT NULL DEFAULT 1,

    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),

    CHECK (
        char_length(btrim(name)) BETWEEN 1 AND 150
    ),

    CHECK (
        description IS NULL
        OR char_length(description) <= 5000
    ),

    CHECK (
        hashtag IS NULL
        OR hashtag ~ '^#[[:alnum:]_]{1,100}$'
    ),

    CHECK (
        brand_name IS NULL
        OR char_length(brand_name) <= 150
    ),

    CHECK (
        creator_role IS NULL
        OR char_length(creator_role) <= 150
    ),

    CHECK (
        end_date IS NULL
        OR (
            start_date IS NOT NULL
            AND end_date >= start_date
        )
    ),

    CHECK (
        visibility IN ('public', 'private')
    ),

    CHECK (version >= 1)
);

CREATE INDEX creator_manual_campaigns_identity_idx
ON public.creator_manual_campaigns (
    creator_identity_id,
    status,
    visibility
);

CREATE TABLE public.creator_manual_campaign_platforms (
    campaign_id uuid NOT NULL
        REFERENCES public.creator_manual_campaigns(id)
        ON DELETE CASCADE,

    platform_code text NOT NULL
        REFERENCES public.external_platforms(code)
        ON DELETE RESTRICT,

    PRIMARY KEY (campaign_id, platform_code)
);

CREATE INDEX creator_manual_campaign_platforms_idx
ON public.creator_manual_campaign_platforms (
    platform_code,
    campaign_id
);

-- =====================================================
-- ORGANISATION CAMPAIGN PREFERENCES
-- =====================================================

CREATE TABLE public.organisation_campaign_settings (
    organisation_id uuid PRIMARY KEY
        REFERENCES public.organisations(identity_id)
        ON DELETE CASCADE,

    show_campaign_count boolean NOT NULL DEFAULT false,

    version integer NOT NULL DEFAULT 1,

    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),

    CHECK (version >= 1)
);

-- =====================================================
-- ACCREDITATION HISTORY
-- =====================================================

CREATE TABLE public.campaign_accreditation_history (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    participation_id uuid NOT NULL
        REFERENCES public.campaign_participations(id)
        ON DELETE RESTRICT,

    previous_status public.campaign_participation_status,

    new_status public.campaign_participation_status
        NOT NULL,

    actor_user_id uuid NOT NULL,

    reason text,

    created_at timestamptz NOT NULL DEFAULT now(),

    CHECK (
        reason IS NULL
        OR char_length(reason) <= 1000
    ),

    CHECK (
        previous_status IS DISTINCT FROM new_status
    )
);

CREATE INDEX campaign_accreditation_history_idx
ON public.campaign_accreditation_history (
    participation_id,
    created_at DESC,
    id DESC
);

-- =====================================================
-- AUTOMATIC TIMESTAMPS
-- =====================================================

CREATE TRIGGER campaigns_updated_at
BEFORE UPDATE ON public.campaigns
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER campaign_participations_updated_at
BEFORE UPDATE ON public.campaign_participations
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER creator_manual_campaigns_updated_at
BEFORE UPDATE ON public.creator_manual_campaigns
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER organisation_campaign_settings_updated_at
BEFORE UPDATE ON public.organisation_campaign_settings
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

-- =====================================================
-- SECURITY: DENY DIRECT CLIENT ACCESS
-- =====================================================

ALTER TABLE public.campaigns
ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.campaign_platforms
ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.campaign_participations
ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.creator_manual_campaigns
ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.creator_manual_campaign_platforms
ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.organisation_campaign_settings
ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.campaign_accreditation_history
ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
    public.campaigns,
    public.campaign_platforms,
    public.campaign_participations,
    public.creator_manual_campaigns,
    public.creator_manual_campaign_platforms,
    public.organisation_campaign_settings,
    public.campaign_accreditation_history
FROM PUBLIC, anon, authenticated, service_role;

-- No client-facing policies or RPC grants in this
-- migration. Access will be introduced separately.

NOTIFY pgrst, 'reload schema';

COMMIT;