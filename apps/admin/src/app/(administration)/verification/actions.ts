"use server";

import { revalidatePath } from "next/cache";

import { requirePermission } from "@/lib/admin-auth";
import {
  createSupabaseServerClient,
} from "@/lib/supabase";
import { isUuid } from "@/lib/format";

import {
  isVerificationTier,
  type VerificationActionState,
} from "@/types/verification";

export async function changeIdentityVerification(
  _previousState: VerificationActionState,
  formData: FormData,
): Promise<VerificationActionState> {
  const administrator = await requirePermission(
    "verification.read",
  );

  const permissions =
    administrator.session.permissions;

  if (
    !permissions.some((permission) =>
      [
        "verification.blue",
        "verification.gold",
        "verification.platinum",
      ].includes(permission),
    )
  ) {
    return {
      success: false,
      message:
        "You do not have permission to manage verification.",
    };
  }

  const identityId = String(
    formData.get("identityId") ?? "",
  );

  const versionValue = String(
    formData.get("expectedVersion") ?? "",
  );

  const expectedVersion = Number(versionValue);

  const tier = formData.get("tier");

  const reason = String(
    formData.get("reason") ?? "",
  ).trim();

  if (
    !isUuid(identityId) ||
    !/^\d+$/.test(versionValue) ||
    !Number.isSafeInteger(expectedVersion) ||
    expectedVersion < 0 ||
    expectedVersion > 2147483647 ||
    !isVerificationTier(tier)
  ) {
    return {
      success: false,
      message: "Invalid verification request.",
    };
  }

  if (
    reason.length < 10 ||
    reason.length > 1000
  ) {
    return {
      success: false,
      message:
        "A reason between 10 and 1000 characters is required.",
    };
  }

  if (
    tier !== "none" &&
    !permissions.includes(`verification.${tier}`)
  ) {
    return {
      success: false,
      message:
        "You cannot assign this verification tier.",
    };
  }

  const supabase =
    await createSupabaseServerClient();

  const { data, error } = await supabase.rpc(
    "admin_set_identity_verification",
    {
      p_identity_id: identityId,
      p_expected_version: expectedVersion,
      p_tier: tier,
      p_reason: reason,
    },
  );

  if (error || !data) {
    console.error("[ADMIN VERIFICATION MUTATION]", {
      code: error?.code,
      message: error?.message,
    });

    switch (error?.code) {
      case "42501":
        return {
          success: false,
          message:
            "Permission denied for this verification change.",
        };

      case "40001":
        return {
          success: false,
          message:
            "Verification changed. Refresh the page before retrying.",
        };

      case "P0002":
        return {
          success: false,
          message: "Identity no longer exists.",
        };

      case "22023":
        return {
          success: false,
          message:
            "The requested change is invalid or the identity is not eligible.",
        };

      default:
        return {
          success: false,
          message:
            "Unable to update verification. Refresh before retrying.",
        };
    }
  }

  revalidatePath("/creators");
  revalidatePath(`/creators/${identityId}`);
  revalidatePath("/organisations");
  revalidatePath(`/organisations/${identityId}`);
  revalidatePath("/audit");
  revalidatePath("/dashboard");

  return {
    success: true,
    message:
      "Verification status updated successfully.",
  };
}
