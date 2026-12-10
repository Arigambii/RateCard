import { Image } from "react-native";

import {
  normalizeVerificationTier,
  verificationLabels,
} from "../lib/verification";

const badgeImages = {
  blue: require("../assets/verification/blue.png"),
  gold: require("../assets/verification/gold.png"),
  platinum: require("../assets/verification/platinum.png"),
};

interface Props {
  tier: unknown;
  size?: number;
}

export default function VerificationBadge({
  tier,
  size = 24,
}: Props) {
  const normalized =
    normalizeVerificationTier(tier);

  if (normalized === "none") return null;

  return (
    <Image
      source={badgeImages[normalized]}
      accessible
      accessibilityRole="image"
      accessibilityLabel={
        verificationLabels[normalized]
      }
      resizeMode="contain"
      style={{
        width: size,
        height: size,
        marginLeft: 8,
        flexShrink: 0,
      }}
    />
  );
}
