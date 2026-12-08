'use client';

import { useState } from 'react';
import { useFormStatus } from 'react-dom';

import {
  changeUserStatus,
} from '@/app/(administration)/users/actions';

function SubmitButton({
  suspend,
}: {
  suspend: boolean;
}) {

  const { pending } = useFormStatus();

  return (
    <button
      type="submit"
      disabled={pending}
      className={
        suspend
          ? 'danger-button'
          : 'primary-button'
      }
    >
      {pending
        ? 'Processing...'
        : suspend
          ? 'Confirm suspension'
          : 'Confirm reactivation'}
    </button>
  );
}

export default function AccountStatusForm({
  userId,
  email,
  status,
}: {
  userId: string;
  email: string;
  status: 'active' | 'suspended';
}) {

  const [expanded, setExpanded] = useState(false);

  const suspend = status === 'active';

  if (!expanded) {
    return (
      <button
        type="button"
        className={
          suspend
            ? 'danger-button'
            : 'primary-button'
        }
        onClick={() => setExpanded(true)}
      >
        {suspend
          ? 'Suspend account'
          : 'Reactivate account'}
      </button>
    );
  }

  return (
    <form
      action={changeUserStatus}
      className="account-action-form"
    >

      <input
        type="hidden"
        name="user_id"
        value={userId}
      />

      <input
        type="hidden"
        name="expected_status"
        value={status}
      />

      <input
        type="hidden"
        name="target_status"
        value={suspend ? 'suspended' : 'active'}
      />

      <h3>
        {suspend
          ? 'Confirm account suspension'
          : 'Confirm account reactivation'}
      </h3>

      <p className="description">
        Account: <strong>{email}</strong>
      </p>

      <p className="description">

        {suspend
          ? 'Application access will be restricted by account eligibility enforcement.'
          : 'The suspended account will regain application eligibility.'}

        {' '}This action will be recorded in the
        administrative audit log.

      </p>

      <label htmlFor="administrative-reason">
        Administrative reason
      </label>

      <textarea
        id="administrative-reason"
        name="reason"
        minLength={10}
        maxLength={1000}
        rows={4}
        placeholder="Explain the reason for this action..."
        required
      />

      <label className="confirmation-checkbox">
        <input
          type="checkbox"
          name="confirmation"
          required
        />

        I confirm this account status change.
      </label>

      <div className="action-buttons">

        <SubmitButton suspend={suspend} />

        <button
          type="button"
          className="secondary-button"
          onClick={() => setExpanded(false)}
        >
          Cancel
        </button>

      </div>

    </form>
  );
}