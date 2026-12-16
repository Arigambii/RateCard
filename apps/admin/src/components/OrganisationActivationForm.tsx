"use client";

import { useActionState, useState } from "react";
import {
  updateOrganisationActivation,
} from "@/app/(administration)/organisations/actions";

type Props = {
  organisationId: string;
  actorId: string;
  operation: "publish" | "entitlement";
  version: number;
  currentSource?: string;
  currentStatus?: string;
  currentExpiry?: string | null;
};

export default function OrganisationActivationForm({
  organisationId,
  actorId,
  operation,
  version,
  currentSource,
  currentStatus,
  currentExpiry,
}: Props) {
  const [state, action, pending] = useActionState(
    updateOrganisationActivation,
    { success: false, message: "" }
  );

  const [status, setStatus] = useState(
    currentStatus ?? "active"
  );

  const [source, setSource] = useState(
    currentSource ?? "beta"
  );

  const [expiry, setExpiry] = useState(
    currentExpiry?.slice(0, 10) ?? ""
  );

  const [reason, setReason] = useState("");
  const [confirmed, setConfirmed] = useState(false);

  const valid =
    reason.trim().length >= 10 &&
    reason.trim().length <= 1000 &&
    confirmed &&
    (
      operation === "publish" ||
      status !== "active" ||
      source !== "subscription" ||
      expiry.length > 0
    );

  return (
    <form action={action}>
      <input type="hidden" name="organisationId"
        value={organisationId} />
      <input type="hidden" name="actorId" value={actorId} />
      <input type="hidden" name="operation" value={operation} />
      <input type="hidden" name="version" value={version} />

      <fieldset disabled={pending || state.success}
        style={{ border: 0, padding: 0, margin: 0 }}>

        {operation === "entitlement" && (
          <>
            <div style={{ marginBlock: 12 }}>
              <label>
                Access status
                <select name="status" value={status}
                  onChange={event => {
                    setStatus(event.target.value);
                    setConfirmed(false);
                  }}>
                  <option value="active">Active</option>
                  {version > 0 && (
                    <>
                      <option value="suspended">Suspended</option>
                      <option value="revoked">Revoked</option>
                    </>
                  )}
                </select>
              </label>
            </div>

            <div style={{ marginBlock: 12 }}>
              <label>
                Access source
                <select name="source" value={source}
                  disabled={status !== "active"}
                  onChange={event => {
                    setSource(event.target.value);
                    setConfirmed(false);
                  }}>
                  <option value="beta">Beta access</option>
                  <option value="complimentary">Complimentary</option>
                  <option value="subscription">Subscription</option>
                </select>
              </label>

              {status !== "active" && (
                <input type="hidden" name="source" value={source} />
              )}
            </div>

            {status === "active" && (
              <div style={{ marginBlock: 12 }}>
                <label>
                  Expiry date (UTC)
                  <input type="date" name="expiry"
                    value={expiry}
                    required={source === "subscription"}
                    onChange={event => {
                      setExpiry(event.target.value);
                      setConfirmed(false);
                    }} />
                </label>
                <p className="description">
                  Optional for beta and complimentary access.
                  Subscription access requires an expiry date.
                </p>
              </div>
            )}

            {source === "subscription" && status === "active" && (
              <p role="note" className="description">
                This records commercial access manually.
                It does not collect or confirm payment.
              </p>
            )}
          </>
        )}

        <div style={{ marginBlock: 12 }}>
          <label>
            Administrative reason
            <textarea name="reason"
              value={reason}
              minLength={10}
              maxLength={1000}
              required
              rows={3}
              onChange={event => {
                setReason(event.target.value);
                setConfirmed(false);
              }}
              placeholder="Record the reason for this change."
              style={{ display: "block", width: "100%" }} />
          </label>
        </div>

        <label style={{ display: "block", marginBlock: 12 }}>
          <input type="checkbox" checked={confirmed}
            onChange={event => setConfirmed(event.target.checked)} />
          {" "}
          I confirm this administrative change.
        </label>

        <button type="submit" className="secondary-button"
          disabled={!valid || pending}>
          {pending
            ? "Saving..."
            : operation === "publish"
              ? "Approve publication"
              : "Save commercial access"}
        </button>
      </fieldset>

      {state.message && (
        <p role="status" style={{ marginTop: 12 }}>
          {state.message}
        </p>
      )}

      {state.success && (
        <button type="button" className="secondary-button"
          onClick={() => window.location.reload()}>
          Refresh organisation
        </button>
      )}
    </form>
  );
}