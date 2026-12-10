import "server-only";

import { createSupabaseServerClient } from "./supabase";

import type {
  IdentityVerification,
} from "@/types/verification";

export async function getIdentityVerification(
  identityId: string,
): Promise<IdentityVerification> {
  const supabase =
    await createSupabaseServerClient();

  const { data, error } = await supabase.rpc(
    "admin_get_identity_verification",
    {
      p_identity_id: identityId,
    },
  );

  if (error || !data) {
    console.error("[ADMIN VERIFICATION DETAILS]", {
      code: error?.code,
      message: error?.message,
    });

    throw new Error(
      "Unable to retrieve identity verification.",
    );
  }

  return data as IdentityVerification;
}
