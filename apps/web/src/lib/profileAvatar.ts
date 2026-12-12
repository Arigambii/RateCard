import { supabase } from "./supabase";
import { resolveMediaUrl } from "./mediaResolver";
import { sameSession } from "./sessionLifecycle";

export const AVATAR_REFRESH_INTERVAL = 240000;

export async function loadProfileAvatar(
  identityId: string,
): Promise<string | null> {
  try {
    const {
      data: { session },
      error: sessionError,
    } = await supabase.auth.getSession();

    if (sessionError || !session) {
      return null;
    }

    const expectedSession = {
      user: { id: session.user.id },
      access_token: session.access_token,
    };

    async function sessionIsCurrent() {
      const {
        data: { session: latest },
        error,
      } = await supabase.auth.getSession();

      return !error && sameSession(expectedSession, latest);
    }

    const { data, error } = await supabase
      .from("identity_media")
      .select("storage_path")
      .eq("identity_id", identityId)
      .eq("media_type", "avatar")
      .maybeSingle();

    if (error || !data?.storage_path) {
      return null;
    }

    if (
      typeof data.storage_path !== "string" ||
      !data.storage_path.startsWith(
        `${identityId}/avatar/`,
      )
    ) {
      return null;
    }

    if (!(await sessionIsCurrent())) {
      return null;
    }

    const signedUrl = await resolveMediaUrl(
      "identity-media",
      data.storage_path,
    );

    if (!(await sessionIsCurrent())) {
      return null;
    }

    return signedUrl;
  } catch {
    return null;
  }
}
