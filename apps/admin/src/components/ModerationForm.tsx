'use client';

import { useState } from 'react';
import { useFormStatus } from 'react-dom';

import { moderateContent } from
  '@/app/(administration)/moderation/actions';

import type {
  ModerationResource,
} from '@/types/moderation';

function SubmitButton({
  restricted,
}: {
  restricted: boolean;
}) {

  const { pending } = useFormStatus();

  return (

    <button
      type="submit"
      disabled={pending}
      className={
        restricted
          ? 'primary-button'
          : 'danger-button'
      }
    >

      {pending
        ? 'Processing...'
        : restricted
          ? 'Confirm restoration'
          : 'Confirm restriction'}

    </button>

  );
}

export default function ModerationForm({
  resourceType,
  resourceId,
  restricted,
  activeRestrictionId,
  impact,
}: {
  resourceType: ModerationResource;
  resourceId: string;
  restricted: boolean;
  activeRestrictionId: string | null;
  impact: string;
}) {

  const [expanded, setExpanded] = useState(false);

  if (!expanded) {

    return (

      <button
        type="button"
        className={
          restricted
            ? 'primary-button'
            : 'danger-button'
        }
        onClick={() => setExpanded(true)}
      >

        {restricted
          ? 'Restore content'
          : 'Restrict content'}

      </button>

    );
  }

  return (

    <form
      action={moderateContent}
      className="role-form moderation-form"
    >

      <h3>
        {restricted
          ? 'Restore content'
          : 'Apply administrative restriction'}
      </h3>

      <input
        type="hidden"
        name="resource_type"
        value={resourceType}
      />

      <input
        type="hidden"
        name="resource_id"
        value={resourceId}
      />

      <input
        type="hidden"
        name="operation"
        value={restricted ? 'restore' : 'restrict'}
      />

      <input
        type="hidden"
        name="restriction_id"
        value={activeRestrictionId ?? ''}
      />

      <p className="description">

        {restricted

          ? 'Restoration removes this direct administrative restriction only. Account eligibility, parent restrictions, publication status and audience settings still apply.'

          : impact}

      </p>

      <p className="description">
        No creator records or storage objects will be deleted.
      </p>

      <label>

        {restricted
          ? 'Restoration reason'
          : 'Moderation reason'}

        <textarea
          name="reason"
          rows={4}
          minLength={10}
          maxLength={1000}
          placeholder="Record the reason for this decision..."
          required
        />

      </label>

      <label className="confirmation-checkbox">

        <input
          type="checkbox"
          name="confirmation"
          required
        />

        I confirm this administrative moderation action.

      </label>

      <div className="action-buttons">

        <SubmitButton restricted={restricted} />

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