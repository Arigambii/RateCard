export type ModerationResource =
  | 'identity'
  | 'portfolio_project'
  | 'identity_media'
  | 'portfolio_media';

export type ModerationOperation =
  | 'restrict'
  | 'restore';

export type ModerationRecord = {
  id: string;
  resource_type: ModerationResource;
  resource_id: string;
  reason: string;
  restricted_by: string;
  restricted_by_email: string | null;
  restricted_at: string;
  restored_by: string | null;
  restored_by_email: string | null;
  restored_at: string | null;
  restoration_reason: string | null;
};

export type ModerationDetails = {
  resource_type: ModerationResource;
  resource_id: string;
  restricted: boolean;
  active_restriction_id: string | null;
  total: number;
  limit: number;
  offset: number;
  history: ModerationRecord[];
};