import { supabase } from "./supabase";

export const AVATAR_REFRESH_INTERVAL = 240000;

export async function loadProfileAvatar(
  identityId: string,
): Promise<string | null> {
  try {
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

    const { data: signed, error: signedError } =
      await supabase.storage
        .from("identity-media")
        .createSignedUrl(data.storage_path, 300);

    if (signedError || !signed?.signedUrl) {
      return null;
    }

    return signed.signedUrl;
  } catch {
    return null;
  }
}
