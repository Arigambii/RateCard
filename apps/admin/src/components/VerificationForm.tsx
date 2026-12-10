"use client";

import { useActionState, useState } from "react";

import {
  verificationTiers,
  verificationLabels,
  type IdentityVerification,
  type VerificationTier,
  type VerificationActionState,
} from "../types/verification";

import { VerificationBadge } from "./VerificationBadge";

interface Props {
  verification: IdentityVerification;
  action: (
    previousState: VerificationActionState,
    formData: FormData,
  ) => Promise<VerificationActionState>;
}

const initialState: VerificationActionState = {
  success: false,
  message: "",
};

export function VerificationForm({
  verification,
  action,
}: Props) {
  const [tier, setTier] = useState<VerificationTier>(
    verification.tier,
  );

  const [reason, setReason] = useState("");

  const [state, formAction, pending] = useActionState(
    action,
    initialState,
  );

  const valid =
    verification.can_manage_current_tier &&
    verification.allowed_tiers[tier] &&
    tier !== verification.tier &&
    reason.trim().length >= 10 &&
    reason.trim().length <= 1000;

  return (
    <section
      style={{
        border: "1px solid rgba(128,128,128,0.25)",
        borderRadius: 12,
        padding: 24,
        marginBlock: 20,
      }}
    >
      <h2>Identity verification</h2>

      <p>
        Manage the public verification badge for this identity.
      </p>

      <div style={{ marginBlock: 16 }}>
        <strong>Current status: </strong>

        <VerificationBadge
          tier={verification.tier}
          showLabel
          size={24}
        />
      </div>

      {verification.changed_at && (
        <p>
          Last changed:{" "}
          {new Date(
            verification.changed_at,
          ).toLocaleString()}
        </p>
      )}

      {verification.reason && (
        <p>
          Previous reason: {verification.reason}
        </p>
      )}

      {verification.can_manage_current_tier ? (
        <form
          action={formAction}
          onSubmit={(event) => {
            if (
              !valid ||
              !window.confirm(
                `Change verification from ${
                  verificationLabels[verification.tier]
                } to ${verificationLabels[tier]}?`,
              )
            ) {
              event.preventDefault();
            }
          }}
        >
          <input
            type="hidden"
            name="identityId"
            value={verification.identity_id}
          />

          <input
            type="hidden"
            name="expectedVersion"
            value={verification.version}
          />

          <fieldset
            disabled={pending || state.success}
            style={{
              border: 0,
              padding: 0,
              margin: 0,
            }}
          >
            <legend>Verification tier</legend>

            {verificationTiers.map((option) => (
              <label
                key={option}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  padding: "10px 0",
                  opacity:
                    verification.allowed_tiers[option]
                      ? 1
                      : 0.5,
                }}
              >
                <input
                  type="radio"
                  name="tier"
                  value={option}
                  checked={tier === option}
                  disabled={
                    !verification.allowed_tiers[option]
                  }
                  onChange={() => setTier(option)}
                />

                <VerificationBadge tier={option} />

                <span>
                  {verificationLabels[option]}
                </span>
              </label>
            ))}

            <label
              style={{
                display: "block",
                marginTop: 16,
              }}
            >
              Administrative reason

              <textarea
                name="reason"
                value={reason}
                onChange={(event) =>
                  setReason(event.target.value)
                }
                required
                minLength={10}
                maxLength={1000}
                rows={4}
                style={{
                  display: "block",
                  width: "100%",
                  marginBlock: 8,
                  padding: 12,
                }}
              />
            </label>

            <small>
              {reason.trim().length}/1000 characters.
              Minimum 10.
            </small>

            <div style={{ marginTop: 16 }}>
              <button
                type="submit"
                disabled={!valid || pending}
                style={{
                  padding: "10px 20px",
                  borderRadius: 8,
                  cursor:
                    valid && !pending
                      ? "pointer"
                      : "not-allowed",
                  opacity: valid ? 1 : 0.5,
                }}
              >
                {pending
                  ? "Saving..."
                  : "Save verification status"}
              </button>
            </div>
          </fieldset>
        </form>
      ) : (
        <p>
          You have read-only access to this verification tier.
        </p>
      )}

      {state.message && (
        <p
          role="status"
          style={{
            color: state.success
              ? "#16A34A"
              : "#DC2626",
            marginTop: 16,
          }}
        >
          {state.message}
        </p>
      )}

      {state.success && (
        <button
          type="button"
          onClick={() => window.location.reload()}
        >
          Refresh verification status
        </button>
      )}

      <h3 style={{ marginTop: 24 }}>
        Verification history
      </h3>

      {verification.history.length === 0 ? (
        <p>No verification changes recorded.</p>
      ) : (
        <div>
          {verification.history.map((entry) => (
            <div
              key={entry.id}
              style={{
                borderTop:
                  "1px solid rgba(128,128,128,0.2)",
                paddingBlock: 12,
              }}
            >
              <div>
                <VerificationBadge
                  tier={entry.previous_values.tier}
                  showLabel
                />

                {" -> "}

                <VerificationBadge
                  tier={entry.new_values.tier}
                  showLabel
                />
              </div>

              <p>{entry.reason}</p>

              <small>
                {new Date(
                  entry.created_at,
                ).toLocaleString()}
              </small>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
