'use client';

import { useState } from 'react';
import { useFormStatus } from 'react-dom';

import { manageRole } from
  '@/app/(administration)/security/actions';

import type {
  SystemRole,
  RoleOperation,
  RoleAssignment,
} from '@/types/security';

type TargetAccount = {
  id: string;
  email: string | null;
};

function SubmitButton({
  operation,
}: {
  operation: RoleOperation;
}) {

  const { pending } = useFormStatus();

  return (
    <button
      type="submit"
      disabled={pending}
      className={
        operation === 'revoke'
          ? 'danger-button'
          : 'primary-button'
      }
    >
      {pending
        ? 'Processing...'
        : `Confirm ${operation === 'renew'
          ? 'expiration change'
          : operation === 'revoke'
            ? 'revocation'
            : 'assignment'}`}
    </button>
  );
}

export default function RoleAssignmentForm({
  roles,
  accounts = [],
  assignment,
  operation = 'assign',
}: {
  roles: SystemRole[];
  accounts?: TargetAccount[];
  assignment?: RoleAssignment;
  operation?: RoleOperation;
}) {

  const [expanded, setExpanded] = useState(false);

  const [roleCode, setRoleCode] = useState(
    assignment?.role_code ?? ''
  );

  const [duration, setDuration] = useState(
    assignment?.expires_at ? 'temporary' : 'permanent'
  );

  const selectedRole = roles.find(
    role => role.code === roleCode
  );

  const permanentRequired = roleCode === 'super_admin';

  const labels = {
    assign: 'Assign role',
    renew: 'Change expiration',
    revoke: 'Revoke role',
  };

  if (!expanded) {

    return (
      <button
        type="button"
        className={
          operation === 'revoke'
            ? 'danger-button'
            : 'secondary-button'
        }
        onClick={() => setExpanded(true)}
      >
        {labels[operation]}
      </button>
    );
  }

  return (
    <form action={manageRole} className="role-form">

      <h3>{labels[operation]}</h3>

      <input
        type="hidden"
        name="operation"
        value={operation}
      />

      {assignment ? (

        <>
          <input
            type="hidden"
            name="user_id"
            value={assignment.user_id}
          />

          <input
            type="hidden"
            name="role_code"
            value={assignment.role_code}
          />

          <input
            type="hidden"
            name="expected_assigned_at"
            value={assignment.assigned_at}
          />

          <p className="description">
            {assignment.email ?? assignment.user_id}
            {' - '}
            {assignment.role_name}
          </p>
        </>

      ) : (

        <>
          <label>
            Target account

            <select
              name="user_id"
              defaultValue=""
              required
            >
              <option value="" disabled>
                Select an active account
              </option>

              {accounts.map(account => (
                <option
                  key={account.id}
                  value={account.id}
                >
                  {account.email ?? account.id}
                </option>
              ))}
            </select>
          </label>

          <label>
            Administrative role

            <select
              name="role_code"
              value={roleCode}
              required
              onChange={event => {
                const value = event.target.value;
                setRoleCode(value);

                if (value === 'super_admin') {
                  setDuration('permanent');
                }
              }}
            >
              <option value="" disabled>
                Select a role
              </option>

              {roles.map(role => (
                <option
                  key={role.code}
                  value={role.code}
                >
                  {role.name}
                </option>
              ))}
            </select>
          </label>
        </>

      )}

      {selectedRole && operation !== 'revoke' && (

        <div className="role-permission-preview">

          <strong>
            Permissions granted by this role
          </strong>

          <div className="permission-grid">
            {selectedRole.permissions.map(permission => (
              <span
                key={permission.code}
                className="permission-label"
              >
                {permission.code}
              </span>
            ))}
          </div>

          <p className="description">
            Permissions from other assigned roles
            remain effective.
          </p>

        </div>

      )}

      {operation !== 'revoke' && (

        <>
          <label>
            Assignment duration

            <select
              name="duration"
              value={
                permanentRequired
                  ? 'permanent'
                  : duration
              }
              onChange={event =>
                setDuration(event.target.value)
              }
            >
              <option value="permanent">
                Permanent
              </option>

              {!permanentRequired && (
                <option value="temporary">
                  Temporary
                </option>
              )}
            </select>
          </label>

          {duration === 'temporary' &&
           !permanentRequired && (

            <label>
              Expiration date and time (SAST)

              <input
                type="datetime-local"
                name="expires_at"
                required
              />
            </label>

          )}

          {permanentRequired && (
            <p className="description">
              Super Administrator assignments must
              be permanent.
            </p>
          )}
        </>

      )}

      {operation === 'revoke' && (

        <p className="description">
          This assignment will be removed.
          Permissions inherited from other roles
          will remain effective.
        </p>

      )}

      <label>
        Administrative reason

        <textarea
          name="reason"
          rows={3}
          minLength={10}
          maxLength={1000}
          required
          placeholder="Explain why this change is required..."
        />
      </label>

      <label className="confirmation-checkbox">

        <input
          type="checkbox"
          name="confirmation"
          required
        />

        I confirm this administrative privilege change.

      </label>

      <div className="action-buttons">

        <SubmitButton operation={operation} />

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