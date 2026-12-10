import { requireAdministrator } from "@/lib/admin-auth";

import {
  getIdentityVerification,
} from "@/lib/verification";

import {
  changeIdentityVerification,
} from "@/app/(administration)/verification/actions";

import { VerificationForm } from "./VerificationForm";

interface Props {
  identityId: string;
}

export default async function IdentityVerificationPanel({
  identityId,
}: Props) {
  const administrator =
    await requireAdministrator();

  if (
    !administrator.session.permissions.includes(
      "verification.read",
    )
  ) {
    return null;
  }

  let verification;

  try {
    verification =
      await getIdentityVerification(identityId);
  } catch {
    return (
      <section className="account-panel">
        <h2>Identity verification</h2>
        <p role="alert">
          Verification information is temporarily
          unavailable.
        </p>
      </section>
    );
  }

  return (
    <VerificationForm
      verification={verification}
      action={changeIdentityVerification}
    />
  );
}
