'use client';

import { useState } from 'react';
import { registrationPolicy, workspaceInvitationSchema, type WorkspaceInvitationInput } from '@salesmora/contracts';
import { JobDialog } from '../../jobs/job-dialog/job-dialog';
import { jobInput, jobLabel } from '../../jobs/job-ui';
import type { InvitationStatus, InviteTeammateAction } from './team-settings-page.types';

const errors = {
  capacity: 'Your workspace has reached its teammate limit. Review your plan in Billing.',
  denied: 'You no longer have permission to invite teammates.',
  existing: 'This email already has an active invitation with a different role.',
  invalid: 'Enter a valid email address and choose a role.',
  member: 'This person is already a member of your workspace.',
};

export function TeamInvitationDialog({ inviteAction, onClose, onInvited }: {
  inviteAction: InviteTeammateAction; onClose: () => void; onInvited: (status: InvitationStatus) => void;
}) {
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<WorkspaceInvitationInput['role']>('field');
  const [error, setError] = useState('');

  return <JobDialog open title="Invite a teammate" description="Enter their email address and choose their workspace role. They’ll join after accepting the invitation."
    confirmLabel="Send invitation" error={error} closeOnSubmit={false} confirmDisabled={!email.trim()}
    onClose={onClose} onSubmit={async () => {
      const input = workspaceInvitationSchema.safeParse({ email, role });
      if (!input.success) { setError(errors.invalid); return; }
      setError('');
      const result = await inviteAction(input.data);
      if (result === 'sent' || result === 'queued' || result === 'pending_verification') onInvited(result);
      else setError(errors[result]);
    }}>
    <label className={jobLabel}>Email address
      <input type="email" autoComplete="email" autoFocus required maxLength={registrationPolicy.emailMaximum} value={email}
        onChange={event => setEmail(event.currentTarget.value)} className={jobInput} />
    </label>
    <label className={jobLabel}>Role
      <select value={role} onChange={event => setRole(workspaceInvitationSchema.shape.role.parse(event.currentTarget.value))} className={jobInput}>
        <option value="field">Field</option><option value="office">Office</option><option value="admin">Admin</option>
      </select>
    </label>
  </JobDialog>;
}
