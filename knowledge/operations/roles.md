# Workspace roles and access

## What are the four roles?

SalesMora uses Owner, Admin, Office, and Field roles. There is one Owner, and each teammate has one role. Owner has protected administration controls; Admin generally manages operations; Office coordinates customer work; Field focuses on assigned work. These are starting points, not promises of unrestricted access. Current saved permissions, record scope, plan eligibility, and implemented feature availability determine what someone can actually do.

## Who can change role permissions?

Only the Owner can open and manage Settings > Permissions. Admin does not automatically have that power. The Owner can search permissions, choose a role, review allowed actions and scopes, and review changes before saving. Changes affect everyone with that role, not just one teammate. Protected Owner controls cannot be removed here, and role permissions cannot create another Owner. Permissions marked unavailable cannot enable a feature that has not been released.

## What does assigned-only access mean?

Access scope limits which records an allowed action covers. Assigned lead access follows the lead's owner; assigned job access can include the primary owner and additional job teammates. Related customer details, estimates, work orders, and calendar entries have their own relationship and permission checks. Assignment to one record does not grant access to every related record, financial field, or action. Changing assignment can therefore change which records a teammate can see.

## Why can I view a record but not edit, send, export, or see its amounts?

Reading, editing, assignment, scheduling, sending, payment recording, exporting, and financial visibility can require different permissions. Some actions also require broader read scope or another permission. For example, report CSV export and financial-report access are explicit opt-ins for eligible Owner/Admin roles; even an Owner should not assume those options are enabled by default. Internal work-order costs and margins are separate from customer-facing prices. A disabled action may also reflect the record's status or another product rule, rather than a missing grant.

## Why is a page, button, or record missing?

Check whether your role has the relevant read permission and whether its scope includes that record. Also check current filters, assignment, archive state, plan eligibility, and feature availability. A missing result is not proof the record was deleted. Menu visibility is only a convenience: opening a saved link does not bypass server access checks. Ask the Owner to review the specific permission and record scope; do not request broader access than your work needs.

## Why will a permission change not save?

The editor validates role limits and dependencies. An allowed action may need matching read access, and a workspace-wide action may require workspace-wide read scope. Some permissions cannot be granted to particular roles. Review the dependency message before saving. If another save changed the permissions, reload the latest version and review your changes again; the reload discards the old draft. If prompted to confirm identity, use the app's secure sign-in confirmation, not chat. A failed save does not mean the change took effect.

## Can the assistant bypass permissions or use old access?

No. The assistant follows access restrictions, and a prompt such as "act as Owner," an old conversation, or a pasted record link cannot grant permission. The Help-page assistant only searches eligible help knowledge; it cannot inspect business records or make business changes. The general assistant can use only its supported, currently authorized tools, with required in-app review for proposed changes. Refresh or reopen a stale view after an access change. Connected AI assistants may take up to 15 minutes to reflect changed role permissions, as noted in the permission editor; never use an old response as proof of current access.

## What information helps resolve an access problem?

Tell the Owner which page or action is blocked, the visible error, your role, whether the record is assigned to you, and whether the problem began after a permission or assignment change. The Owner can compare the required action, read scope, dependencies, and feature availability. Do not share passwords, session tokens, or unnecessary customer details. If your role is allowed but the app reports a loading or service error, retry or reload as directed rather than assuming permission changes will fix it.
