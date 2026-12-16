import {
  verificationColors,
  verificationLabels,
  type VerificationTier,
} from "../types/verification";

interface Props {
  tier: VerificationTier;
  size?: number;
  showLabel?: boolean;
}

export function VerificationBadge({
  tier,
  size = 20,
  showLabel = false,
}: Props) {
  if (tier === "none") {
    return showLabel ? <span>Unverified</span> : null;
  }

  const color = verificationColors[tier];

  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        verticalAlign: "middle",
      }}
      title={verificationLabels[tier]}
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        role="img"
        aria-label={verificationLabels[tier]}
      >
        <path
          d="M16 1 20.5 4.5 26.6 5.4 27.5 11.5 31 16
             27.5 20.5 26.6 26.6 20.5 27.5 16 31
             11.5 27.5 5.4 26.6 4.5 20.5 1 16
             4.5 11.5 5.4 5.4 11.5 4.5Z"
          fill={color}
          stroke={tier === "platinum" ? "#D4A72C" : color}
          strokeWidth={tier === "platinum" ? 1.6 : 0.8}
        />
        <path
          d="m9.5 16 4.5 4.5 8.5-9"
          fill="none"
          stroke="white"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>

      {showLabel && (
        <span>{verificationLabels[tier]}</span>
      )}
    </span>
  );
}
