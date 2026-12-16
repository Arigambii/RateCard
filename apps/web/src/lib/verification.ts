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
    light: "#438367",
    middle: "#236344",
    dark: "#183E2E",
    border: "#D4A72C",
  },
} as const;
