# First-Login Onboarding

**Current authorization (October 12, 2026):** Owner/Admin/Office/Field are live permission roles. Work profiles are retired; new invitations default to Field. Existing Home/lead/invitation flows enforce saved policies. Older role/profile decisions below are historical; see [live cutover](authorization-live-cutover.md).

**Status:** Working draft; design this flow one step at a time.

## Purpose

Help a new account owner reach a useful first workspace quickly, using the information they provide to tailor SalesMora's CRM, agent, and lead-capture setup. Avoid asking for configuration that can be deferred until it is needed.

This document covers the experience after account creation. The [interactive prototype plan](interactive-prototype-plan.md) covers registration and authentication. The [first-login feature guide](#first-login-feature-guide-proposal) covers the slideshow users see when they first enter the workspace.

## Product principles to carry into onboarding

- **Simple first, agent-led:** Ask for the intended outcome in plain language and let the agent prepare a useful setup.
- **Reuse context:** Capture business profile, services, service area, team, and workflow context once so later agent actions can use it.
- **Progressive detail:** Gather essentials first; defer advanced pipeline, automation, and integration choices until the user needs them.
- **Visible and controllable:** Show what the agent proposes, let the owner correct it, and require explicit approval before creating records, sending invitations, connecting services, publishing, or activating automation.
- **Reach value early:** Make it clear how to get into the workspace and continue setup later if the user does not have every answer.

## Entry conditions and audience

The first-login path should distinguish between:

- **Account owner creating a new business workspace:** likely needs the initial business profile and a starter workspace.
- **Invited teammate joining an existing workspace:** should accept the invitation and see role-appropriate context, without repeating owner setup.

After invitation acceptance, send the teammate directly to the existing workspace's role-aware Home screen. Do not send invitees through account-owner registration or organization setup; enforce the assigned role and record access.

## Existing prototype baseline

After registration, [Screen 02 — Organization setup](../prototype/prototype-screen-02.html) already guides a new owner through:

1. Business name and business type/trade (both required).
2. Services (at least one required), plus an optional primary ZIP/postal code and typical service range. The range choices include multiple regions, with a note that more detailed coverage rules can be added later.
3. Optional teammate invitations, with a clear skip option and the new workspace Owner stated. Permission role defaults to Member; the Owner can explicitly choose Admin. Work profile is a separate optional Office/Field choice, defaulting to Office. Queue invitations during setup and send them only after workspace creation and email verification.
4. A review step before creating the sample workspace.

Screen 02 is the onboarding screen after registration and is considered a solid starting experience. Keep its current flow intact for now: do not add a separate welcome page or change its setup steps. Keep the fixed service choices; defer agent-suggested services until customer feedback supports revisiting them. This document records the existing journey and can capture future improvements separately.

## Proposed first-login sequence

The Screen 02 baseline below is accepted for now. New owners may complete setup and enter their workspace before verifying their email. Require email verification before sending teammate invitations or connecting Gmail. After setup and workspace creation, send the owner to the role-aware Home screen. Home's prominent assistant suggests a useful next action based on the new workspace, such as creating a first lead or setting up a lead-capture campaign; do not add lead-source setup to Screen 02 or create a separate onboarding checklist. The sequence also notes follow-on questions and future enhancements; those remain open until discussed.

| Step | User need | Possible experience | Decision status |
|---|---|---|---|
| 1. Business profile | Give SalesMora enough context to personalize the workspace. | Screen 02 requires business name and business type/trade. An optional website field was proposed for later consideration, but is not part of the current screen. | Existing; keep as-is for now |
| 2. Services and service area | Define what work the company takes and where it operates. | Screen 02 offers fixed service choices and optional primary ZIP/postal code plus a typical service range. Keep these choices for now; agent suggestions are deferred pending customer feedback. | Decided |
| 3. Team and role | Set up access and ownership expectations. | The creator is the Owner. Optional teammate invitations default to the Member permission role and Office work profile; the Owner can explicitly select Admin and optionally choose Field as the work profile. Send queued invitations only after workspace creation. | Decided |
| 4. Review and create workspace | Understand what will be configured before entering the product. | Screen 02 summarizes entered details for review, then creates the sample workspace. | Existing; keep as-is for now |
| 5. First useful action | Give the user a concrete next step in the product. | After setup, continue to role-aware Home, where the prominent assistant suggests creating a first lead or setting up a lead-capture campaign. Do not add lead-source setup to Screen 02 or a separate onboarding checklist. | Decided |

## First-login feature guide proposal

The [clickable static prototype](../prototype/prototype-first-login-guide.html) opens on a simulated first visit. Use **Preview as** to see another role, **Account options** to replay the guide, or **Reset first visit** to clear the selected role's local preview state.

The [Storybook stories](../apps/web/src/features/onboarding/feature-guide/feature-guide.stories.tsx) are under **Onboarding → Feature Guide**. The workspace and stories use the 18 supplied PNGs at their original aspect ratio. Each view scales the full image to fit. The guide's written callouts appear alongside the screenshots.

### When it opens

- Open the guide as a dialog on the first visit to a usable workspace after sign-in. A new owner sees it when they enter their workspace after `/setup`. A new invitee sees it after accepting the invitation and entering the workspace in their assigned role. For a sign-in that returns to an authorized workspace page, open the guide over that page and return the user to it when the guide closes.
- Wait until access checks and any required setup, legal acceptance, or payment steps are resolved. Show the guide only when at least one slide applies to the user.
- For launch, auto-open the guide for accounts created after rollout. Offer **Feature guide** in the existing account menu so all users can open it on demand, including users who previously dismissed or finished it.

### Slide-by-slide experience

- Open the guide in a near-full-screen dialog and give most of each slide to a large screenshot or static workspace preview based on the existing prototype and product UI. Use a title, a short instruction, and a callout when it helps users find a control. Use fictional data and include callout text in the accessible slide content. On small screens, stack the screenshot below the title and keep the navigation controls visible while the slide scrolls. The guide works independently of the chat assistant.
- The production guide requires real screenshots captured from the implemented SalesMora UI using a seeded demo workspace. Before release, capture each slide's role or access variant and verify that the callouts match the actual controls. Use fictional records throughout.
- Show **Back**, **Next**, **Dismiss guide**, and **Slide X of Y**. Replace **Next** with **Finish** on the last slide. The user controls when slides advance. The close button and Escape dismiss the guide.
- Save one guide-seen flag per account when the user dismisses or finishes the guide. Both actions close the dialog and suppress future automatic opening. Reopening the guide starts it from the first slide.

### Slide inventory by role

Give each main workspace offering its own slide. The table is the viewing order, grouped by how people use the product. The roles shown reflect default access. At runtime, use the workspace's existing access and feature checks to include any additional offering the user can access, omit unavailable offerings, and calculate the slide count. Keep the content static, with a short prewritten variant when a role has a different way to use the same feature. Use scoped examples for Field and keep callouts within the user's permissions.

| Functionality | Slide | Default roles | What the slide teaches | Suggested callout |
|---|---|---|---|---|
| Getting oriented | Home | All | Check what needs attention and open the relevant workspace section. For Field, show assigned work. | Home review section |
| Bringing in work | Lead Capture | Owner, Admin, Office | Set up a website form with an embed or shareable link, or use Gmail rules to bring matching inquiries into Intake Review when the plan supports Gmail. | Source type and launch review |
| Bringing in work | Intake Review | Owner, Admin, Office | Check the original submission and extracted details, resolve any duplicate or missing information, then approve or dismiss the item. Include document intake where available. | Source and review actions |
| Bringing in work | Leads | All | Open a lead to check its stage, assignment, and next follow-up. Show how to add a lead where permitted. For Field, use an assigned lead. | Lead stage and follow-up |
| Bringing in work | Customers | Owner, Admin, Office | Open a customer record to find contacts, locations, and related jobs or estimates. | Customer details and related work |
| Quoting and billing | Estimates | All | Review line items, scope, and totals. Where permitted, prepare a draft and preview it before sending. For Field, show an estimate tied to an assigned job. | Line items and preview |
| Scheduling and delivery | Jobs | All | Open a job to see its scope, team, status, and notes. Show where to log progress or add a file when permitted. For Field, use an assigned job. | Job status or progress notes |
| Scheduling and delivery | Calendar | All | Open a scheduled visit to see the date, arrival window, and crew. Show the schedule or reschedule control when permitted. For Field, show assigned visits. | Calendar event and arrival window |
| Scheduling and delivery | Work Orders | All | Open a work order to find job instructions and materials. Show where to review, issue, or update the work order when permitted. For Field, show the work order for an assigned job and where to find materials. | Work instructions and materials |
| Scheduling and delivery | Materials | Owner, Admin, Office | Search the catalog by item. Show how Office can propose an item and how Owner or Admin can manage the catalog. | Catalog search and proposal or management control |
| Quoting and billing | Invoices | Owner, Admin | Create a draft, review it before issuing and sending, and check the balance or record a payment. Use the capabilities available in the selected workspace. | Invoice status and balance |
| Operations | Workflows | Owner, Admin, Office | Open a workflow to review its settings and available actions. Use routine booking or filling a canceled appointment as the example. | Workflow card or opening |
| Operations | Reports | All | Pick a report and date range to review activity. Show business or financial reporting where available and an assigned-work report for Field. | Report picker and date range |
| Workspace management | Integrations | Owner, Admin | Open the relevant setup card. Show how Google Calendar handles scheduled visits, Slack handles alerts, and QuickBooks Online uses invoice CSV export where available. | Integration setup card |
| Workspace management | Settings | Owner, Admin | Find workspace settings for the business profile, services, lead and document defaults, and notifications. | Settings navigation |
| Workspace management | Team | Owner, Admin | Review teammates and their roles. Show the invitation action where available. | Team list and role |
| Workspace management | Permissions | Owner | Review what each role can access and adjust role grants and scopes. | Role permission editor |
| Workspace management | Workspace Billing | Owner, Admin | Review the subscription, payment summary, and workspace billing history. Show plan and payment management for the Owner. | Current plan and billing history |

### Delivery and verification

1. Prototype the guide over the [owner Home](../prototype/prototype-screen-03-home-owner.html) and [team Home](../prototype/prototype-screen-04-home-team.html). Review the copy and callouts against the relevant feature prototypes.
2. Build one shared dialog with static slides. Use the same component in Storybook to show each role's guide and exercise navigation and dismissal.
3. Connect the dialog to first workspace entry and account-menu replay. Save the guide-seen flag for the signed-in account.
4. Verify first entry for owners and invitees, slide order by role, omission of unavailable slides, and Back, Next, Dismiss, and Finish. Check that dismissal lasts across sign-ins and the guide can be replayed. Check desktop, mobile, keyboard navigation, and focus restoration on close.

### Refreshing the screenshots

Put replacement images in [the guide assets directory](../apps/web/public/onboarding/guide/) and update the [screenshot mapping](../apps/web/src/features/onboarding/feature-guide/feature-guide.screenshots.json) with the filename. Review each image and its written callouts at desktop and mobile sizes. The original Customers screenshot includes a visible email address. Review that asset before publishing it with the production app.

### Rollout

Apply migration `202612070013_first_login_feature_guide` before releasing the workspace integration. Existing accounts can replay the guide from **Account options → Feature guide**. New accounts can dismiss or finish it once across devices and workspaces. Set `FEATURE_GUIDE_AUTO_OPEN=false` to pause automatic opening while leaving manual replay available.

Run the dedicated browser test with `SALESMORA_E2E_FEATURE_GUIDE=1 pnpm --filter @salesmora/web test:e2e feature-guide.spec.ts`. The shared E2E server keeps the first-login dialog out of unrelated tests by default.

## Deferred onboarding enhancements

- Revisit agent-suggested services only if customer feedback shows a need; Screen 02 continues using fixed choices.
- Keep lead-source setup after onboarding, with Home's assistant suggesting campaign setup when appropriate.

## Decisions log

Record decisions here as we review the flow, including the date and any remaining assumptions. Keep unresolved questions visible rather than turning prototype behavior into an implied product requirement.

| Date | Decision | Notes |
|---|---|---|
| 2026-10-11 | Use searchable multi-select for services. | Replaces pill selection with a fixed catalog of 159 services in 21 categories; service-name/category search, multiple selections, and removal. At least one service remains required. |
| 2026-10-11 | Expand business types to cover more service businesses. | BusinessProfileStep now offers 34 fixed choices, including more trades, automotive, pet care, personal care, events, IT, and professional services. Services remain a separate step. |
| 2026-10-07 | Created the onboarding outline for collaborative, step-by-step design. | Existing Screen 02 is the accepted onboarding baseline; future enhancements remain open. |
| 2026-10-07 | Keep Screen 02 as the onboarding screen after registration. | It is a solid existing flow. Do not add a separate welcome page or change Screen 02 for now. |
| 2026-10-09 | Use Owner, Admin, and Member as workspace permission roles; treat Office and Field as separate work profiles. | The account creator starts as Owner. Work profiles may tailor home content but do not grant permissions. |
| 2026-10-09 | Default teammate invitations to Member; allow an Owner/Admin to choose Admin explicitly. | A regular invitation does not grant workspace administration. |
| 2026-10-09 | Treat invitee work profile as separate from permission role; default it to Office and allow an optional Field choice. | Work profiles affect Home priorities, not permissions. |
| 2026-10-09 | Allow owners to enter the workspace before email verification; require verification before sending invitations or connecting Gmail. | Queue invitations until both workspace creation and verification are complete. |
| 2026-10-09 | Require explicit confirmation before the agent creates records, sends invitations, connects services, publishes, or activates automation. | The agent may prepare editable suggestions; consequential changes wait for user approval. |

## Related documentation

- [User journeys](user-journeys.md) — product principles and account/lead-source journeys.
- [Interactive prototype plan](interactive-prototype-plan.md) — registration, organization setup, and first-use screens.
- [Product and delivery roadmap](salesmora-product-roadmap.md) — planned product architecture and delivery phases.
