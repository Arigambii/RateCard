import type {
  ModerationRecord,
  ModerationResource,
} from './moderation';

export type ModerationCaseStatus =
  | 'active'
  | 'restored';

export type ModerationTargetState =
  | 'existing'
  | 'missing';

export type ModerationCase = ModerationRecord & {
  can_read_resource: boolean;
  restriction_status: ModerationCaseStatus;
  target_exists: boolean;
  resource_label: string | null;
  creator_identity_id: string | null;
  creator_handle: string | null;
  creator_name: string | null;
};

export type ModerationStatistics = {
  total: number;
  active: number;
  restored: number;
  missing_targets: number;
  active_missing_targets: number;
  restricted_last_7_days: number;
};

export type ModerationDirectory = {
  generated_at: string;
  total: number;
  limit: number;
  offset: number;
  statistics: ModerationStatistics;
  cases: ModerationCase[];
};

export type ModerationDirectoryQuery = {
  search?: string;
  resourceType?: ModerationResource | '';
  status?: ModerationCaseStatus | '';
  targetState?: ModerationTargetState | '';
  limit?: number;
  offset?: number;
};