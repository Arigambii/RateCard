import { requireAdministrator } from "@/lib/admin-auth";
import { createSupabaseServerClient } from "@/lib/supabase";
import OrganisationActivationForm from "./OrganisationActivationForm";

type Registration = {
  organisation_id: string;
  legal_name: string | null;
  business_email: string | null;
  registration_number: string | null;
  country_code: string | null;
  website: string | null;
  status: string;
  audience: string;
  version: number;
  registration_submitted: boolean;
  verification_tier: string;
  restricted: boolean;
  eligible_owner: boolean;
  can_approve: boolean;
};

type Entitlement = {
  organisation_id: string;
  commercially_eligible: boolean;
  entitlement: {
    status: string;
    source: string;
    starts_at: string;
    expires_at: string | null;
    version: number;
  } | null;
};

function Detail({
  label,
  value,
}: {
  label: string;
  value: string | null;
}) {
  return (
    <div className="account-detail-row">
      <span>{label}</span>
      <strong className="organisation-detail-value">
        {value || "Not recorded"}
      </strong>
    </div>
  );
}

export default async function OrganisationActivationPanel({
  identityId,
}: {
  identityId: string;
}) {
  const administrator = await requireAdministrator();
  const permissions = administrator.session.permissions;

  if (!permissions.includes("organisations.read")) {
    return null;
  }

  const canReview = permissions.includes("organisation_review.read");
  const canReadBilling = permissions.includes("organisation_billing.read");
  const canManageBilling = permissions.includes("organisation_billing.manage");

  if (!canReview && !canReadBilling) {
    return null;
  }

  const supabase = await createSupabaseServerClient();

  const [reviewResult, billingResult] = await Promise.all([
    canReview
      ? supabase.rpc("admin_get_organisation_registration", {
          p_organisation_id: identityId,
        })
      : Promise.resolve(null),
    canReadBilling
      ? supabase.rpc("admin_get_organisation_entitlement", {
          p_organisation_id: identityId,
        })
      : Promise.resolve(null),
  ]);

  const registration =
    reviewResult && !reviewResult.error &&
    reviewResult.data?.organisation_id === identityId
      ? reviewResult.data as Registration
      : null;

  const billing =
    billingResult && !billingResult.error &&
    billingResult.data?.organisation_id === identityId
      ? billingResult.data as Entitlement
      : null;

  const publicationAllowed =
    registration?.can_approve === true &&
    registration.registration_submitted === true &&
    registration.eligible_owner === true &&
    registration.restricted === false &&
    ["blue", "gold", "platinum"].includes(
      registration.verification_tier
    ) &&
    registration.status === "draft";

  return (
    <>
      {canReview && (
        <section className="account-panel">
          <h2>Registration review</h2>

          {!registration ? (
            <p role="alert">
              Registration information is temporarily unavailable.
            </p>
          ) : (
            <>
              <Detail label="Legal name" value={registration.legal_name} />
              <Detail label="Business email" value={registration.business_email} />
              <Detail label="Registration number"
                value={registration.registration_number} />
              <Detail label="Country" value={registration.country_code} />
              <Detail label="Website" value={registration.website} />

              <p className="description">
                Confidential administrative information.
                Email ownership and business legitimacy require review.
              </p>

              <h3>Publication approval</h3>

              <Detail label="Identity status" value={registration.status} />
              <Detail label="Audience" value={registration.audience} />
              <Detail label="Verification" value={registration.verification_tier} />
              <Detail label="Eligible owner"
                value={registration.eligible_owner ? "Yes" : "No"} />
              <Detail label="Restricted"
                value={registration.restricted ? "Yes" : "No"} />

              {publicationAllowed ? (
                <OrganisationActivationForm
                  key={`publish:${identityId}:${registration.version}`}
                  organisationId={identityId}
                  actorId={administrator.session.user_id}
                  operation="publish"
                  version={registration.version}
                />
              ) : (
                <p className="description">
                  {registration.status === "published"
                    ? "Operational identity already published."
                    : "Publication unavailable. Review verification, ownership, registration and administrative permissions."}
                </p>
              )}
            </>
          )}
        </section>
      )}

      {canReadBilling && (
        <section className="account-panel">
          <h2>Commercial access</h2>

          {!billing ? (
            <p role="alert">
              Commercial access information is temporarily unavailable.
            </p>
          ) : (
            <>
              <Detail label="Commercially eligible"
                value={billing.commercially_eligible ? "Yes" : "No"} />
              <Detail label="Status"
                value={billing.entitlement?.status ?? "Not activated"} />
              <Detail label="Source"
                value={billing.entitlement?.source ?? null} />
              <Detail label="Starts"
                value={billing.entitlement?.starts_at ?? null} />
              <Detail label="Expires"
                value={billing.entitlement
                  ? billing.entitlement.expires_at ?? "No expiry"
                  : null} />

              {canManageBilling && (
                <OrganisationActivationForm
                  key={`billing:${identityId}:${billing.entitlement?.version ?? 0}`}
                  organisationId={identityId}
                  actorId={administrator.session.user_id}
                  operation="entitlement"
                  version={billing.entitlement?.version ?? 0}
                  currentSource={billing.entitlement?.source}
                  currentStatus={billing.entitlement?.status}
                  currentExpiry={billing.entitlement?.expires_at}
                />
              )}
            </>
          )}
        </section>
      )}
    </>
  );
}