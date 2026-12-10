import { useCallback, useState } from "react";

import {
  AppState,
  Image,
  Text,
  View,
} from "react-native";

import {
  useFocusEffect,
} from "@react-navigation/native";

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

  useFocusEffect(
    useCallback(() => {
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

      void refreshAvatar();

      const interval = setInterval(
        () => void refreshAvatar(),
        AVATAR_REFRESH_INTERVAL,
      );

      const subscription =
        AppState.addEventListener(
          "change",
          (state) => {
            if (state === "active") {
              void refreshAvatar();
            }
          },
        );

      return () => {
        active = false;
        clearInterval(interval);
        subscription.remove();
      };
    }, [identityId]),
  );

  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        overflow: "hidden",
        backgroundColor: "#dce7df",
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
      }}
    >
      {avatarUrl ? (
        <Image
          source={{ uri: avatarUrl }}
          accessibilityLabel={
            `${displayName}'s profile picture`
          }
          accessible
          resizeMode="cover"
          style={{
            width: size,
            height: size,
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
        <Text
          style={{
            color: "#183e2e",
            fontSize: size * 0.35,
            fontWeight: "600",
          }}
        >
          {initials}
        </Text>
      )}
    </View>
  );
}
