ALTER TYPE public.notification_kind
ADD VALUE IF NOT EXISTS 'opportunity_interest';

ALTER TYPE public.notification_kind
ADD VALUE IF NOT EXISTS 'opportunity_shortlisted';

ALTER TYPE public.notification_kind
ADD VALUE IF NOT EXISTS 'opportunity_declined';

ALTER TYPE public.notification_kind
ADD VALUE IF NOT EXISTS 'opportunity_closed';
