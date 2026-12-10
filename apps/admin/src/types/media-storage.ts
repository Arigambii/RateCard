export type MediaResource =
  | 'identity_media'
  | 'portfolio_media';

export type StorageBucket =
  | 'identity-media'
  | 'portfolio-media';

export type MediaEntry = {
  media_id: string;
  resource_type: MediaResource;
  bucket: StorageBucket;
  identity_id: string;
  project_id: string | null;
  media_type: string;
  storage_path: string;
  alt_text: string | null;
  caption: string | null;
  sort_order: number | null;
  created_at: string;
  updated_at: string;
  identity_kind: 'individual' | 'organisation';
  identity_name: string | null;
  identity_handle: string | null;
  project_title: string | null;
  storage_record_exists: boolean;
  storage_object_id: string | null;
  size_bytes: number | null;
  mime_type: string | null;
  storage_created_at: string | null;
  effectively_public: boolean;
  directly_restricted: boolean | null;
  identity_restricted: boolean | null;
  project_restricted: boolean | null;
};

export type MediaDirectory = {
  generated_at: string;
  total: number;
  limit: number;
  offset: number;
  media: MediaEntry[];
};

export type BucketStatistics = {
  bucket: StorageBucket;
  bucket_exists: boolean;
  is_public: boolean | null;
  file_size_limit: number | null;
  allowed_mime_types: string[] | null;
  media_records: number;
  matched_media_records: number;
  missing_storage_records: number;
  object_count: number;
  known_size_bytes: number;
  unknown_size_objects: number;
  unreferenced_objects: number;
  aged_unreferenced_objects: number;
  aged_unreferenced_known_bytes: number;
};

export type StorageStatistics = {
  generated_at: string;
  unreferenced_grace_hours: number;
  buckets: BucketStatistics[];
};

export type UnreferencedObject = {
  object_id: string;
  bucket: StorageBucket;
  storage_path: string;
  size_bytes: number | null;
  mime_type: string | null;
  created_at: string | null;
  updated_at: string | null;
  beyond_grace_period: boolean;
};

export type UnreferencedDirectory = {
  generated_at: string;
  grace_hours: number;
  total: number;
  limit: number;
  offset: number;
  objects: UnreferencedObject[];
};

export type MediaQuery = {
  search?: string;
  resourceType?: string;
  integrity?: string;
  visibility?: string;
  identityId?: string;
  projectId?: string;
  limit?: number;
  offset?: number;
};

export type UnreferencedQuery = {
  bucket?: string;
  search?: string;
  agedOnly?: boolean;
  limit?: number;
  offset?: number;
};