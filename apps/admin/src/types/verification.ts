export const verificationTiers = [
  "none",
  "blue",
  "gold",
  "platinum",
] as const;

export type VerificationTier =
  (typeof verificationTiers)[number];

export interface VerificationHistoryEntry {
  id: string;
  actor_user_id: string;
  action: string;
  reason: string;
  previous_values: {
    tier: VerificationTier;
    version: number;
  };
  new_values: {
    tier: VerificationTier;
    version: number;
  };
  created_at: string;
}

export interface IdentityVerification {
  identity_id: string;
  identity_kind: "individual" | "organisation";
  display_name: string;
  tier: VerificationTier;
  is_verified: boolean;
  version: number;
  changed_at: string | null;
  changed_by: string | null;
  reason: string | null;
  can_manage_current_tier: boolean;
  allowed_tiers: Record<VerificationTier, boolean>;
  history: VerificationHistoryEntry[];
}

export interface VerificationActionState {
  success: boolean;
  message: string;
}

export const verificationLabels: Record<
  VerificationTier,
  string
> = {
  none: "Unverified",
  blue: "Blue - Standard",
  gold: "Gold - Distinguished",
  platinum: "Platinum - Elite",
};

export const verificationColors: Record<
  VerificationTier,
  string
> = {
  none: "#888888",
  blue: "#2583EE",
  gold: "#D4A72C",
  platinum: "#A6ADB9",
};

export function isVerificationTier(
  value: unknown,
): value is VerificationTier {
  return (
    typeof value === "string" &&
    verificationTiers.some((tier) => tier === value)
  );
}
