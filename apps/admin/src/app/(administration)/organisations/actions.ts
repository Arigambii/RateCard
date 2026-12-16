"use server";

import { revalidatePath } from "next/cache";
import { requireAdministrator } from "@/lib/admin-auth";
import { createSupabaseServerClient } from "@/lib/supabase";
import { isUuid } from "@/lib/format";

type ActionState = {
  success: boolean;
  message: string;
};

function failure(message: string): ActionState {
  return { success: false, message };
}

function rpcFailure(code?: string): ActionState {
  switch (code) {
    case "42501":
      return failure(
        "Permission denied or organisation is not eligible."
      );
    case "40001":
      return failure(
        "The record changed. Refresh before retrying."
      );
    case "22023":
      return failure(
        "Invalid request or activation prerequisites not met."
      );
    case "P0002":
      return failure("Organisation no longer exists.");
    default:
      return failure(
        "Unable to confirm the change. Refresh before retrying."
      );
  }
}

function refreshOrganisation(id: string) {
  revalidatePath("/organisations");
  revalidatePath(`/organisations/${id}`);
  revalidatePath("/audit");
  revalidatePath("/dashboard");
}

export async function updateOrganisationActivation(
  _previous: ActionState,
  formData: FormData
): Promise<ActionState> {
  const administrator = await requireAdministrator();
  const permissions = administrator.session.permissions;

  const id = String(formData.get("organisationId") ?? "");
  const actor = String(formData.get("actorId") ?? "");
  const operation = String(formData.get("operation") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();
  const versionText = String(formData.get("version") ?? "");
  const version = Number(versionText);

  if (
    actor !== administrator.session.user_id ||
    !permissions.includes("organisations.read")
  ) {
    return failure("Administrative session changed.");
  }

  if (
    !isUuid(id) ||
    !/^\d+$/.test(versionText) ||
    !Number.isSafeInteger(version) ||
    version < 0 ||
    version > 2147483647 ||
    reason.length < 10 ||
    reason.length > 1000
  ) {
    return failure("Invalid activation request.");
  }

  const supabase = await createSupabaseServerClient();

  if (operation === "publish") {
    if (
      version < 1 ||
      !permissions.includes("organisation_review.read") ||
      !permissions.includes("organisation_review.manage")
    ) {
      return failure("Publication permission required.");
    }

    const { data, error } = await supabase.rpc(
      "admin_approve_organisation_publication",
      {
        p_organisation_id: id,
        p_expected_version: version,
        p_reason: reason,
      }
    );

    if (error || !data) {
      return rpcFailure(error?.code);
    }

    refreshOrganisation(id);

    return {
      success: true,
      message: "Organisation publication approved.",
    };
  }

  if (operation === "entitlement") {
    if (
      !permissions.includes("organisation_billing.read") ||
      !permissions.includes("organisation_billing.manage")
    ) {
      return failure("Commercial access permission required.");
    }

    const status = String(formData.get("status") ?? "");
    const source = String(formData.get("source") ?? "");
    const expiry = String(formData.get("expiry") ?? "").trim();

    if (
      !["active", "suspended", "revoked"].includes(status) ||
      !["beta", "complimentary", "subscription"].includes(source)
    ) {
      return failure("Invalid entitlement selection.");
    }

    const { data: current, error: readError } = await supabase.rpc(
      "admin_get_organisation_entitlement",
      { p_organisation_id: id }
    );

    if (readError || !current) {
      return rpcFailure(readError?.code);
    }

    if (
      current.organisation_id !== id ||
      (current.entitlement?.version ?? 0) !== version
    ) {
      return failure("Entitlement changed. Refresh before retrying.");
    }

    let startsAt = new Date().toISOString();
    let expiresAt: string | null = null;

    if (status !== "active") {
      if (!current.entitlement) {
        return failure("No existing entitlement to suspend or revoke.");
      }

      startsAt = current.entitlement.starts_at;
      expiresAt = current.entitlement.expires_at;
    } else if (expiry) {
      const date = new Date(`${expiry}T23:59:59.999Z`);

      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(expiry) ||
        !Number.isFinite(date.getTime()) ||
        date.toISOString().slice(0, 10) !== expiry ||
        date.getTime() <= Date.now()
      ) {
        return failure("Select a valid future expiry date.");
      }

      expiresAt = date.toISOString();
    }

    const effectiveSource =
      status === "active"
        ? source
        : current.entitlement.source;

    if (effectiveSource === "subscription" && !expiresAt) {
      return failure("Subscription access requires an expiry date.");
    }

    const { data, error } = await supabase.rpc(
      "admin_set_organisation_entitlement",
      {
        p_organisation_id: id,
        p_status: status,
        p_source: effectiveSource,
        p_starts_at: startsAt,
        p_expires_at: expiresAt,
        p_expected_version: version,
        p_reason: reason,
      }
    );

    if (error || !data) {
      return rpcFailure(error?.code);
    }

    refreshOrganisation(id);

    return {
      success: true,
      message: "Commercial entitlement updated.",
    };
  }

  return failure("Unsupported administrative operation.");
}