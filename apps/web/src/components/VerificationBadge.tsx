"use client";

import { useId } from "react";

import {
  normalizeVerificationTier,
  verificationColors,
  verificationLabels,
} from "../lib/verification";

interface Props {
  tier: unknown;
  size?: number;
}

export default function VerificationBadge({
  tier,
  size = 24,
}: Props) {
  const gradientId = useId();

  const normalized =
    normalizeVerificationTier(tier);

  if (normalized === "none") return null;

  const colors = verificationColors[normalized];
  const label = verificationLabels[normalized];

  return (
    <span
      title={label}
      style={{
        display: "inline-flex",
        alignItems: "center",
        verticalAlign: "middle",
        marginInlineStart: 8,
        flexShrink: 0,
      }}
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        role="img"
        aria-label={label}
      >
        <defs>
          <linearGradient
            id={gradientId}
            x1="0%"
            y1="0%"
            x2="100%"
            y2="100%"
          >
            <stop offset="0%" stopColor={colors.light} />
            <stop offset="48%" stopColor={colors.middle} />
            <stop offset="100%" stopColor={colors.dark} />
          </linearGradient>
        </defs>

        <path
          d="M16 1 20.5 4.5 26.6 5.4 27.5 11.5 31 16
             27.5 20.5 26.6 26.6 20.5 27.5 16 31
             11.5 27.5 5.4 26.6 4.5 20.5 1 16
             4.5 11.5 5.4 5.4 11.5 4.5Z"
          fill={`url(#${gradientId})`}
          stroke={colors.border}
          strokeWidth={normalized === "platinum" ? 1.6 : 0.8}
        />

        <path
          d="m9.5 16 4.5 4.5 8.5-9"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}
