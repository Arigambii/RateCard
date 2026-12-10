export type VerificationTier =
  | "none"
  | "blue"
  | "gold"
  | "platinum";

export function normalizeVerificationTier(
  value: unknown,
): VerificationTier {
  switch (value) {
    case "blue":
    case "gold":
    case "platinum":
      return value;
    default:
      return "none";
  }
}

export const verificationLabels = {
  none: "Unverified",
  blue: "Verified creator",
  gold: "Distinguished verified identity",
  platinum: "Elite verified identity",
} as const;

export const verificationColors = {
  blue: {
    light: "#54ACFF",
    middle: "#2583EE",
    dark: "#0869DF",
    border: "#0869DF",
  },
  gold: {
    light: "#FFE59A",
    middle: "#D4A72C",
    dark: "#A8750C",
    border: "#986B15",
  },
  platinum: {
    light: "#F0F3F8",
    middle: "#A6ADB9",
    dark: "#748093",
    border: "#677488",
  },
} as const;
