"use client";

import { useEffect, useState } from "react";

import {
  loadProfileAvatar,
  AVATAR_REFRESH_INTERVAL,
} from "../lib/profileAvatar";

interface Props {
  identityId: string;
  displayName: string;
  initials: string;
  size?: number;
}

export default function HomeProfileAvatar({
  identityId,
  displayName,
  initials,
  size = 70,
}: Props) {
  const [avatar, setAvatar] = useState<{
    identityId: string;
    url: string | null;
  } | null>(null);

  const avatarUrl =
    avatar?.identityId === identityId
      ? avatar.url
      : null;

  useEffect(() => {
    let active = true;
    let loading = false;

    async function refreshAvatar() {
      if (loading || !active) return;

      loading = true;

      try {
        const url =
          await loadProfileAvatar(identityId);

        if (active) {
          setAvatar({ identityId, url });
        }
      } finally {
        loading = false;
      }
    }

    function handleVisibility() {
      if (document.visibilityState === "visible") {
        void refreshAvatar();
      }
    }

    void refreshAvatar();

    const interval = window.setInterval(
      () => void refreshAvatar(),
      AVATAR_REFRESH_INTERVAL,
    );

    window.addEventListener("focus", handleVisibility);

    document.addEventListener(
      "visibilitychange",
      handleVisibility,
    );

    return () => {
      active = false;
      window.clearInterval(interval);

      window.removeEventListener(
        "focus",
        handleVisibility,
      );

      document.removeEventListener(
        "visibilitychange",
        handleVisibility,
      );
    };
  }, [identityId]);

  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: "50%",
        overflow: "hidden",
        backgroundColor: "#dce7df",
        color: "#183e2e",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontSize: size * 0.35,
        fontWeight: 600,
        flexShrink: 0,
      }}
    >
      {avatarUrl ? (
        // Signed private-storage URLs are loaded directly.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={avatarUrl}
          alt={`${displayName}'s profile picture`}
          style={{
            width: "100%",
            height: "100%",
            objectFit: "cover",
            display: "block",
          }}
          onError={() => {
            setAvatar((previous) =>
              previous?.url === avatarUrl
                ? { identityId, url: null }
                : previous,
            );
          }}
        />
      ) : (
        <span>{initials}</span>
      )}
    </div>
  );
}
