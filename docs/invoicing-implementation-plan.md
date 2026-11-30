# Customer invoicing implementation plan

Status: **Invoice creation, conversion, issuance, public links, email delivery, manual payment, voiding, reporting and the approved assistant integration are implemented and activated in Railway staging. Production readiness and activation remain unfinished.**

Implement one approved step at a time, demonstrate it and stop for feedback before proceeding. Follow the [general instructions](../.github/instructions/General%20Instructions.instructions.md) and [component conventions](component-conventions.md).

## 1. Confirmed requirements

| ID | Requirement | Confirmed behavior |
|---|---|---|
| INV-01 | Convert estimates to invoices | Convert an Accepted estimate into one linked invoice Draft. Conversion does not create a Job or change the estimate decision. |
| INV-02 | Create from existing customers | Support both customer-to-estimate and customer-to-invoice creation. Both intakes first ask whether the document is tied to a Job or Lead. If yes, select that record; otherwise continue in the document's own form with an existing-customer picker. |
| INV-03 | Pull estimate data into an invoice | Convert an accessible Accepted estimate to a Draft, then review and edit the copied data. Separate item import is not in scope. |
| INV-04 | Send invoices | Email the client a secure online invoice page. No generated PDF or PDF attachment in this release. |
| INV-05 | Payment links and payment recording | Optional user-entered external HTTPS payment link, plus staff-recorded full payment. No provider integration or automatic confirmation of payment. |
| INV-06 | Reporting | Preserve and verify existing estimate reports; add invoiced, outstanding, overdue and manually paid invoice reports. Keep quoted/accepted values distinct from invoiced values and recorded payments. |
| INV-07 | Staff-recorded invoice response | Authorized staff can record acceptance or decline from invoice Details/Review, separately from payment and delivery. The secure customer page shows payment information above the invoice, without response controls or supporting response copy. Existing response storage and payment-eligibility rules remain compatible. |

### Boundaries

- Existing customers only; inline new-customer creation is not added by this plan.
- For now, start all invoice creation, including estimate conversion, from the Invoices area only. Do not add creation entry points on customer, Lead, Job or estimate pages. Existing estimate entry points are unchanged.
- No partial payments, deposit/final invoice sequences, recurring invoices, credit notes, refunds, accounting integrations, automatic collection or bank reconciliation.
- No alternative layouts, SMS or generated PDF.
- An external payment link is navigation, not evidence that a customer paid. Clicking it never marks an invoice Paid.
- Existing estimate deposit amounts do not prove receipt of money and must not automatically reduce the invoice balance.
- Platform subscription invoices remain separate from invoices a workspace sends to its customers.
- The user selected assistant reads for invoices and reports and proposals for all invoice actions. Proposals use existing authorization and explicit browser confirmation; no assistant action commits automatically.
- Production email/public-link activation requires a separate readiness review.

## 2. Current application and reuse

These are source-inspection findings, not claims that production behavior or tests were verified during planning.

| Existing area | Evidence | Planning implication |
|---|---|---|
| Estimate intake | [Parent picker](../apps/web/src/features/estimates/estimate-parent-picker/estimate-parent-picker.tsx), [contracts](../packages/contracts/src/estimate.ts), [baseline](../packages/data/src/baseline/estimates.ts) | Current parents are Lead or Job only. Customer-only estimates are a real domain/schema change, not just another button. |
| Customer entry point | [Related estimates](../apps/web/src/features/estimates/related-estimates-card/related-estimates.tsx), [customer host](../apps/web/src/features/customers/customers-page/customers-route.tsx) | Customer profiles already start estimate creation. Preserve that estimate flow; invoice creation starts only from the Invoices area. |
| Estimate lifecycle | [Draft service](../packages/data/src/estimates/drafts.ts), [sharing](../packages/data/src/estimates/sharing.ts), [conversion to Job](../packages/data/src/estimates/conversion.ts) | Reuse authorization, review/version/hash binding, transactions and operation-receipt patterns. Invoice conversion is a new operation, not a replacement for conversion to Job. |
| Customer documents | [Estimate paper](../apps/web/src/features/estimates/estimate-preview-paper/estimate-preview-paper.tsx), [frozen-paper validation](../packages/data/src/estimates/sharing-paper.ts), [email](../packages/data/src/email/estimate.ts) | Reuse compatible primitives and frozen-document rules, not estimate-specific lifecycle semantics or disclaimers. |
| Delivery availability | [Sharing availability](../apps/web/src/server/estimates/sharing-availability.ts), [estimate rollout plan](estimates-remaining-features-plan.md) | Invoice delivery needs an explicit availability gate and verified provider/public-origin configuration. Estimate delivery code does not establish invoice production readiness. |
| Estimate reporting | [Canonical report page](../apps/web/src/features/reports/estimate-report-workspace/estimate-report-page.tsx), [data readers](../packages/data/src/reports/estimate-read.ts), [reporting plan](reporting-implementation-plan.md) | Current, first-quoted and decision reports already exist, including export integration. Verify and extend; do not rebuild. |
| Billing invoices | [Subscription invoice service](../packages/data/src/billing/invoices.ts) | Do not use subscription billing storage, permissions or provider assumptions for customer invoicing. |
| UI references | [Estimate editor prototype](../prototype/prototype-screen-33-estimate.html), [estimate list prototype](../prototype/prototype-screen-34-estimates.html), [reporting prototype](../prototype/prototype-screen-44-reporting-flow.html) | Use established layouts and the real application shell. No dedicated customer-invoice prototype was found in the inspected filenames. Review invoice-specific differences before implementation. |

## 3. User journeys

### 3.1 Shared estimate/invoice intake

1. Choose Create invoice from the Invoices area, or Create estimate from an existing estimate entry point.
2. Ask: **Is this tied to a Job or Lead?**
3. If yes, choose Job or Lead and select an authorized record. Derive and display its linked customer; block invoice issuance until an existing customer is resolved.
4. If no, choose an existing customer and continue directly, without creating a placeholder Lead or Job.
5. For estimates started from a customer profile, retain the customer context and restrict Lead/Job options to that customer.
6. Prefill contact/service details from authorized sources and allow appropriate document-level edits. Editing document contact details does not update the customer record.
7. Continue through Details -> Review -> Send, preserving estimate behavior outside the new intake branch.

Direct customer-parent estimates must work throughout creation, updates, sharing, decisions, revisions, duplication, conversion, related-record lists, exports, reporting and assistant contracts. Existing Lead/Job estimates retain their parent links and assigned-job restrictions.

### 3.2 Convert an Accepted estimate

1. From the Invoices area, start invoice creation and select an eligible Accepted estimate.
2. Show the exact accepted revision, verified frozen amount and current customer beside the Convert button. Explicitly warn when the customer association is unverified.
3. Convert with one action. Atomically recheck authorization, customer, estimate decision/version/snapshot and uniqueness; create an invoice Draft and conversion receipt from frozen customer-facing items, prices, tax, discount, scope, message and compatible terms. Retain source estimate/revision/snapshot references.
4. Open the saved Draft for editing. Explicitly review invoice dates, due date, recipient, terms and any payment link. The payment link starts blank.
5. Repeated confirmation returns the same request's result. A second conversion reports the duplicate without opening or exposing the existing invoice.
6. The original estimate remains Accepted and unchanged. The source relationship is retained internally; user-facing links in either direction are skipped.

Invoice Drafts may be edited before issuance; copying an accepted quote does not claim that all later invoice content is identical. Subsequent estimate corrections never silently rewrite an invoice; flag the source change for staff review.

### 3.3 Import estimate items into an invoice

The user removed this separate workflow in favor of one-action estimate conversion followed by Draft review. No item-import implementation is authorized.

### 3.4 Issue, send and record payment

- Review saved content before issuing/sending; show recipient, amount, due date and external payment destination.
- Issuance freezes the customer-facing document and allocates/preserves its unique invoice number according to the approved numbering policy.
- Email references the frozen document. Queue acceptance is not successful delivery; show queued, sent and failed states with explicit retry/resend review.
- Public links expose only frozen customer-facing content plus a safe current invoice/payment-status projection. Private notes and staff history never appear.
- Staff see Awaiting response, Accepted or Declined separately from payment and email status and can record a snapshot-bound response. The public page has no response controls or response-related copy; its payment panel appears above the invoice paper at every width.
- Acceptance does not record payment, and decline does not void the invoice or remove its outstanding balance. Neither response edits the frozen paper, revokes the link or changes the source estimate decision. Existing server-side payment eligibility for historical responses is unchanged.
- Staff record full payment with an actual payment date, method and optional reference/note. Amount must match the full outstanding total.
- Distinguish recorded payment from processor-verified settlement. Preserve actor, recorded-at time and effective payment date.
- Incorrect payment records require a reasoned correction/reversal with immutable history; never delete the prior evidence or imply a refund occurred.
- Hide the payment action for Paid or Void invoices; overdue invoices remain payable. Treat external URLs as potentially reusable: SalesMora cannot disable the destination itself.

## 4. Proposed domain and storage design

This section is a proposal, not an approved schema.

### Lifecycle

Use **Draft -> Issued -> Paid**, with **Void** available from an eligible unpaid Issued invoice. Treat **Overdue** as derived: issued, unpaid, non-void, and due date before workspace-local today.

Keep delivery state separate from invoice state: an issued invoice can have a failed email. A never-issued Draft can be deleted with confirmation; issued records cannot be hard-deleted or edited in place. Paid-invoice voiding, financial amendment and refund workflows are outside the initial release.

Keep the recorded response separate as **Awaiting response -> Accepted / Declined**.
Authorized staff record snapshot-bound responses from Details/Review, with
atomic persistence and rejection of conflicting concurrent decisions. Existing
issued invoices without a response remain Awaiting response. The customer page
is payment-only and does not display or submit decisions. The existing public
response HTTP/storage boundary remains for compatibility; removing the customer
controls does not remove that backend or alter historical payment eligibility.
Declined invoices remain in outstanding/overdue reporting. Staff payment
recording remains explicit; no automatic payment or void is added.

Issued invoice corrections initially require an explicitly reviewed void-and-replacement workflow. Decide whether replacement of a converted invoice is permitted before implementing the uniqueness rule; do not silently loosen one-invoice-per-estimate.

### Storage responsibilities

- **Invoices:** workspace, customer, optional Lead/Job, owner, unique workspace number, status, version, issue/due dates, USD currency, customer-facing fields, private notes, calculated integer-cent amounts and lifecycle timestamps.
- **Items:** copied descriptions, quantities, units, prices, taxability, compatible catalog references and estimate-item provenance.
- **Source/conversion linkage:** exact estimate ID/revision/snapshot/hash, conversion receipt and a database-enforced workspace-scoped uniqueness rule.
- **Snapshots:** immutable issued customer/business identity, logo reference, items, terms, totals and reviewed payment link, with content hash. Never fall back to mutable customer/profile/catalog data.
- **Sharing/delivery:** hashed, non-expiring tokens, revocation/view metadata, durable email outbox, delivery attempts and reviewed resend receipts.
- **Payment records:** full-payment event plus immutable correction/reversal records, effective date, actor, method and restricted reference/note.
- **History/operation receipts:** atomic lifecycle events and idempotency results. Keep free text/payment URLs out of generic audit payloads.
- **Number counter/settings:** follow established workspace-local numbering and optimistic-concurrency patterns.

Reuse shared money calculations where semantics match, including integer cents, rounding and input limits. Do not reuse estimate deposit logic as payment accounting. Server calculations remain authoritative.

Use workspace-scoped foreign keys, uniqueness constraints and indexes for customer/status/due-date/issue-date/payment-date queries. Design both fresh-baseline installation and an explicit upgrade path for existing databases; editing the curated baseline alone does not upgrade existing installations.

## 5. Authorization and reliability

- Propose action-specific invoice read/create/update/issue-send/payment-record/void/delete-draft/export grants. Review role ceilings/defaults before enabling them.
- Recommended initial invoice access: Owner/Admin, with explicitly granted Office access; no Field access until assigned-job invoice/money visibility is separately defined.
- Source reads require the relevant estimate/customer/Lead/Job grants in addition to invoice creation authority.
- Customer-only estimates must not accidentally become visible to assigned-job-only users.
- Apply tenant/row/money scope before list counts, related-record links, report aggregates and exports.
- Reauthorize at read, review and commit. Bind commands to current versions and source snapshot hashes; changed inputs require reload and renewed confirmation.
- Use transaction locks, database constraints and operation receipts to prevent duplicate conversion, numbering, payment recording and email enqueueing.
- Coordinate void/payment/token/delivery operations. Do not send queued payment requests after a completed Void; already submitted email cannot be recalled.
- Apply established HTTPS URL validation, output escaping, public rate limits, secure-token handling and delivery-log redaction. Do not fetch arbitrary payment URLs server-side.
- Public pages show no paper for revoked/void links. Invoice links have no time-based expiry; overdue invoices must not lose access merely because they became overdue.
- Keep rollout unavailable until the server, canonical UI, worker and tests for each operation are ready.

## 6. Reporting definitions

Extend the existing report framework, evidence tables, filters, authorization and formula-safe CSV rather than introduce a second analytics system.

| Report | Definition | Date basis |
|---|---|---|
| Existing estimates | Preserve current, first-quoted, decisions and their existing financial distinctions; add customer-only parent support and verify reconciliation | Existing view-specific semantics |
| Invoiced | Issued invoice count/value, excluding Drafts; distinguish current void exclusions and supporting void evidence | Original issuance timestamp in selected workspace-local period |
| Outstanding | Current issued, unpaid, non-void invoice count and full amount due | As of now, independent of report creation-date filters |
| Overdue | Outstanding subset whose due date is before workspace-local today | As of now and local due date |
| Manually paid | Valid, non-reversed staff-recorded full-payment count/value | Effective payment date in selected workspace-local period |

- Invoiced reports are proposed as surviving records issued in the period, with current voids excluded and separately explainable. This is not an immutable historical ledger; review the definition before coding.
- Paid reports are recorded collections, not recognized revenue, verified settlement or profitability.
- Estimate acceptance, invoice issuance and payment are separate populations. Never sum them into a single revenue total.
- Use one server-owned `asOf`, workspace timezone and inclusive calendar-date boundaries with DST-safe exclusive end timestamps.
- Every amount/count must reconcile to authorized supporting records and matching CSV predicates. Missing evidence is unavailable, not zero.
- Payment reversals change current valid-payment reporting while retaining the original history; do not invent immutable past-period totals.
- Preserve existing Financial report labels and only add invoice/payment measures with explicit distinct meanings.

## 7. Delivery sequence and review gates

**Approved delivery workflow:** work on one bounded slice at a time. The steps below are delivery areas, not permission to implement an entire area before review. Split larger steps into component-sized slices.

For every UI slice:

1. Agree on the slice's scope and resolve only the product/design decisions it needs.
   Before stories, create and review a static HTML prototype for the slice and wait for approval of its flow/layout. Prototype fixtures and simulations are not a second live-feature implementation. After prototype approval, make refinements in canonical components and stories; do not keep synchronizing the HTML prototype unless the user requests it.
2. Create or update the canonical components and their Storybook stories. Include relevant interactions, responsive layouts, accessibility and loading/error/denied states. Live-feature stories mock API responses for those same components; no parallel preview-only UI.
3. Validate and present the stories for user review. Make requested changes and **stop until the user explicitly approves the stories**.
4. Only after story approval, create or update the page composition using those exact components. Add canonical page stories, validate and present the assembled page for review.
5. After page approval, connect the approved page to application routes, persistence and actions as required by the slice. Verify the integrated behavior and stop for feedback before starting the next slice.

Story approval does not approve unrelated product decisions, later slices, customer email sends or production rollout. Do not create the invoice pages in parallel with unapproved component stories.

| Step | Delivery | Prerequisites | Review/acceptance gate |
|---|---|---|---|
| 0 | Resolve section 9; approve flows, invoice paper differences, state machine, roles and metric definitions | None | Product/design approval before implementation |
| 1 | New intake question and direct customer-parent estimates across contracts, storage, lifecycle, related lists, reporting and assistant compatibility | 0 | Customer-only creation works; Lead/Job paths and assigned-job restrictions remain intact |
| 2 | Invoice contracts/domain/storage, authorization and upgrade design; canonical intake/editor/items/totals/review components and stories | 0 | Approve components and verify calculations, state rules and scoped persistence before composing pages |
| 3 | Invoice list/new/detail pages and navigation using those components | 1, 2 | Create, save, reopen and edit a customer-only or linked invoice Draft; demonstrate denied/error/conflict states |
| 4 | Accepted-estimate conversion | 3 | Correct frozen source copied, source unchanged, repeat/concurrent confirmations cannot duplicate conversion; user-facing source links skipped |
| 5 | Issuance, frozen online invoice page, external payment link, email outbox/delivery/resend and eligible Void | 3, 4 | Demonstrate reviewed send, signed-out access, failed delivery/retry and withdrawn-link behavior in an isolated environment |
| 6 | Staff full-payment recording and reasoned reversal/correction | 5 | Correct outstanding/Paid transitions, immutable evidence and concurrent-payment protection |
| 7 | Invoice report area, estimate regression verification, evidence/CSV, personal report configuration and Financial integration | 1, 5, 6 | Exact authorized counts/values reconcile across lists, reports and CSV |
| 8 | Approved shared-assistant reads/proposals using canonical UI and explicit confirmation | 4, 5, 6, 7 | No model tool commits or sends; stale/denied proposals fail explicitly |
| 9 | End-to-end acceptance, documentation and separately approved rollout readiness | 8 | Review complete journeys before authorizing any production activation |

Steps 1 and 2 have independent technical work after design approval; the table is a review sequence, not a requirement to build a second infrastructure layer.

### Invoice assistant integration

The approved scope includes authorized invoice and report reads and proposals for invoice creation, editing, estimate conversion, issuance, sending, payment recording and reversal, and voiding. A model tool must never commit a mutation or send an email. Review must use the existing invoice UI and require an explicit browser action.

- The Reports assistant can read the authorized native invoice report and reopen its exact selection. Historical report evidence is bound to the workspace, user, permissions and captured invoice records; outstanding and overdue values are identified as current snapshots. The assistant can also read one invoice at a time by exact user-supplied ID or number, or from the selected invoice page. It returns a minimal snapshot and reauthorizes captured invoice evidence on history and replay.
- Report assistant validation under Node 22: 243 targeted tests, web/data typechecks, 11 disposable-database report rehearsal groups and 19 disposable-database chat report-evidence groups passed. The canonical connected report story rendered with mocked invoice data. Evidence retains historical facts after ordinary edits while rechecking current access, captured source existence and content integrity.
- Individual read validation under Node 22: 185 focused tests, web/data/agent/contracts typechecks, and 12 disposable-database report and invoice-read rehearsal groups passed. A signed-in browser test passed for selected-invoice reads, permission revocation, history redaction, and direct and inherited replay denial. The additive evidence migration was applied to the local development database only.
- An invoice void proposal uses the canonical review, an exact user-supplied reason, current permissions and issuance snapshot, and explicit browser confirmation. Node 22 validation passed 183 focused tests, 21 proposal-storage rehearsal groups, four typechecks, targeted lint and a signed-in disposable-database browser test covering confirmation, cancellation, tampering, another user, stale reviews and duplicate confirmation. The connected confirmation and missing-reason stories rendered. Its migration is applied locally only.
- Payment recording and reversal proposals use the canonical payment review and require an exact user-supplied full amount and ISO date, or a user-supplied reversal reason. Confirmation rechecks authority and current invoice state. Node 22 validation passed focused contract, access and replay tests, four typechecks, targeted lint, and a signed-in disposable-database browser test covering both actions, cancellation, tampering, stale, duplicate and concurrent confirmations, partial amounts and fabricated-input rejection. Record, missing-amount and reversal stories rendered. The migration is applied locally only.
- Issuance proposals use the canonical saved-Draft review, bind its version and review hash, and issue only after explicit confirmation without sending email. Sending proposals use the canonical delivery review, bind the issued snapshot and delivery state, and require either the saved destination or an email quoted in the current message. Confirmation queues email; it does not claim delivery. Node 22 typechecks, focused tests and lint passed, as did isolated browser journeys and confirm/cancel stories. Their migrations are applied locally only; no real email was sent during the sending rehearsal.
- Accepted-estimate conversion proposals reuse the existing intake review. The estimate reference must occur in the current message; confirmation rechecks the accepted snapshot, customer and parent versions and creates at most one Draft. Node 22 typechecks, targeted lint, a disposable-database service rehearsal, a signed-in browser journey and confirm/cancel stories passed. The migration is applied locally only.
- Invoice Draft creation and editing proposals use the canonical invoice details UI and existing Draft services. The request must identify the customer or linked record and supply the Draft name; changed values and removals must be explicitly requested. Prices must be user-supplied or obtained from an accessible current catalog item. Confirmation rechecks authority, source and Draft versions, and catalog state; it saves a Draft only. Under Node 22, typechecks, targeted lint, a disposable-database rehearsal, a signed-in browser journey and connected create, update and cancel stories passed. The migration is applied locally only.
- Persist bounded invoice evidence and bind proposals to the requesting user, workspace, invoice, operation and reviewed version or issuance snapshot. Reauthorize historical evidence and proposal access when permissions or source records change.
- Reuse the existing invoice services for authorization, validation, idempotency and stale-state checks. Cancellation or an interrupted assistant turn must not mutate invoices, payments, links or delivery queues.
- Keep recipient details, private notes, payment links and reasons out of model-visible evidence unless the existing access policy explicitly permits them. Do not invent dates, amounts, recipients or reasons.
- Add invoice surfaces, result and proposal contracts, canonical review stories, API integration, and tests for denied access, stale proposals, replay, concurrency and explicit confirmation.

Update estimate, reporting, authorization, navigation, assistant and email-operational documentation in the step that changes their behavior. The [reporting plan](reporting-implementation-plan.md) currently defers customer payment accounting; document this narrowly approved manual-payment scope without claiming a general ledger.

## 8. Validation plan

Run all tests and validation under **Node 22** using existing repository tooling. Use isolated databases and fictional customers; do not send real customer emails or activate production services as acceptance tests.

- **Contracts/domain:** customer-parent variants; invoice transitions; rounding/limits; due dates, overdue boundaries and timezone/DST; invalid URLs and payment dates.
- **Data/API:** tenant/role/assigned/money isolation; customer/source mismatch; missing or changed snapshots; optimistic conflicts; unique conversion and number races; repeated payment/send confirmations; fresh install and upgrade.
- **Document/delivery:** immutable customer output after profile/catalog edits; private-field exclusion; escaped text/links; token revocation; safe public payment-status projection; queue retry and void/payment races.
- **Canonical Storybook:** intake branches, list/editor/review/conversion/payment/report interactions; narrow/wide layouts; keyboard/focus/accessibility; loading, empty, failure, denied and stale states.
- **Reporting:** mixed Draft/Issued/Paid/Void and reversed-payment fixtures; customer-only estimate regression; as-of versus period separation; no double counting; exact evidence/CSV matching and formula safety.
- **Browser acceptance:** customer -> direct estimate -> Accepted -> invoice Draft -> edit/review -> issue/send -> public invoice/payment link -> manual full payment -> reports. Separately exercise linked Lead/Job intake, failed delivery, source correction and Void.
- Run the smallest relevant test/lint/typecheck commands per slice, escalating only when dependencies warrant it. Record actual verification evidence, not just planned checks.

The plan itself needs no runtime tests. Validate static prototypes with focused browser interaction and responsive checks; they do not establish application/backend readiness.

## 9. Remaining decisions before implementation

These are explicit proposals requiring approval, not gaps to fill silently during coding:

1. **Lifecycle and numbering:** approve Draft/Issued/Paid/Void, derived Overdue, immutable issuance, numbering time, zero-total behavior, allowed due dates and whether issue-without-email is available.
2. **Conversion uniqueness:** one invoice per exact accepted revision or per estimate family? Does deleting a never-issued Draft release the slot? Can a voided converted invoice have a replacement, and how is that reconciled with the one-invoice rule?
3. **Estimate item import:** Removed from scope in favor of full conversion and subsequent Draft review.
4. **Permissions:** approve role defaults and Field exclusion.
5. **Customer-linked context:** define behavior for a selected Lead with no existing customer, customer reassignment and archived customers; no silent customer creation/relinking.
6. **Payment evidence/corrections:** approve available methods, date restrictions, note/reference visibility, reversal permissions and how the public page communicates a correction.
7. **Payment URL handling:** recommend blank on converted/imported invoices unless explicitly copied and re-reviewed. Public invoice links do not expire by date; voiding or staff revocation invalidates them.
8. **Reporting and assistant:** approve section 6 definitions, invoice reporting permissions, and the exact read/proposal operations included in step 8.

**First UI slice:** the shared document-intake question and its Lead/Job versus existing-customer selection branches. First review the [static intake prototype](../prototype/prototype-screen-47-document-intake.html), then create canonical component stories after prototype approval. Includes estimate and invoice contexts, customer-profile preselection, searchable fictional records and picker states. Continue previews the handoff only; no editor, Draft, API request, persistence or email is implemented.

The approved intake prototype blocks a selected Lead without an existing customer and explains how to resolve it. Carry this into the new intake stories; it does not change existing estimate eligibility until the integration slice is separately reviewed. Customer reassignment and archived-customer policies in section 9.5 still need decisions.

Prototype verification: inline JavaScript parsed under Node 22. Browser checks passed for estimate/Job and invoice/customer handoffs, the proposed missing-customer safeguard, customer search, profile-scoped Job/Lead choices, customer preselection, empty/loading/error/denied states and retry. Layout checks found no horizontal overflow at 1440, 768, 390 and 320 pixels after correcting review-control sizing. Dialog Escape dismissal and focus restoration passed. These checks cover only fictional local prototype behavior.

**Current slice:** [DocumentIntake](../apps/web/src/features/documents/document-intake/document-intake.tsx) and its [stories](../apps/web/src/features/documents/document-intake/document-intake.stories.tsx) implement the approved intake branches with injected, abortable record search and an explicit continuation callback. They are not connected to application pages or persistence. Story fixtures exercise the canonical UI, not a second preview implementation.

Story verification: all 17 stories passed interactions, WCAG A/AA accessibility checks and horizontal-overflow checks at 1440, 768 and 320 pixels (51 cases), using Node 22. Targeted ESLint and the web typecheck passed; editor diagnostics report no errors in the three new component files. Coverage includes both document kinds, Job/Lead/customer selection, customer-profile scope/preselection, missing customer, changing/searching/resetting selection, loading, empty, retry, denied and assigned-job-only presentation. The retry fixture ignores aborted requests so React Strict Mode does not consume its simulated first failure. No live API, database or production-delivery behavior is claimed.

Review in local Storybook: [Estimates / DocumentIntake](http://127.0.0.1:6006/?path=/story/documents-documentintake--initial-question).

November 26 copy refinement: removed the unselected-record guidance below Continue and the summary's next-step and no-record-created paragraphs for both estimates and invoices. Selection validation, explicit errors and continuation behavior are unchanged. The approved HTML prototype is not being synchronized.

November 26 tabs refinement: the Job/Lead selector now uses the same MUI Tabs/Tab components and accessible tab-panel wiring as the existing estimate parent picker. Tabs remain permission-filtered; changing tabs clears the query and selected record. A focused keyboard story verifies arrow-key/Enter navigation, focus, selected-tab state and selection reset. Seven affected stories passed interactions, WCAG A/AA and overflow checks at 1440, 768 and 320 pixels (21 cases), with targeted ESLint and web TypeScript checks passing under Node 22. There are now 18 intake stories. Further refinements will update components/stories only, not the approved HTML prototype, unless requested.

November 26 review refinement: the user clarified that radio, name and details should be grouped together on the left with small gaps, not spread across equal-width columns. Customer and Job/Lead rows now use natural-width text with a 12-pixel gap on desktop, a predictable name/details stack on narrow screens, status separately on the right and the radio centered against the text block. The static prototype matches. Story assertions verify the gap from actual rendered title text to details (not just element boxes), horizontal placement, radio/status centering and a minimum 44-pixel selection target, including both customer and Job rows. Four affected stories passed interactions, accessibility and overflow checks at 1440, 768, 414 and 320 pixels (16 cases); targeted ESLint and web TypeScript checks passed under Node 22. Stories remain awaiting approval.

**Page composition slice:** [DocumentIntakePage](../apps/web/src/features/documents/document-intake-page/document-intake-page.tsx) adds the create-document heading and existing shared ProgressSteps to the approved DocumentIntake component. Its [canonical page stories](../apps/web/src/features/documents/document-intake-page/document-intake-page.stories.tsx) mock the same injected search boundary and verify the continuation callback. This is page content for the existing workspace shell, not another shell or preview-only implementation. Details remains the active step; Review/Send are not available from intake. Continue only hands off selected context through the host callback; no editor, route, API, Draft or email is introduced in this slice.

Page verification: eight canonical page stories plus two representative intake regressions passed interaction, WCAG A/AA and overflow checks at 1440, 768 and 320 pixels (30 cases) under Node 22. Targeted ESLint and web TypeScript checks passed. Review [Estimates / DocumentIntakePage](http://127.0.0.1:6006/?path=/story/documents-documentintakepage--estimate-initial).

November 26 page approval: the user approved the assembled intake page ("approved"). The page and its canonical stories are approved; this does not approve unresolved invoice policies, customer email sends or production rollout.

**Integration scope agreed:** the user selected "Estimate intake integration first (recommended)." Connect the approved intake to estimate creation, including direct customer-parent support and preserving existing Lead/Job flows. Invoice creation stays unavailable until its editor and storage are implemented.

### Estimate intake integration checkpoints

1. **Backend compatibility:** add the customer parent variant to contracts and storage, with fresh-install and existing-database safety. Update creation, reads, duplication/revisions, sharing, decisions, related lists, exports, reporting and existing assistant paths so no customer parent is mistaken for a Job or Lead. Preserve assignment restrictions and existing lifecycle rules. Do not add new assistant operations or expand conversion-to-Job eligibility.
2. **Page integration:** connect authorized, abortable record search to the approved DocumentIntakePage; replace the initial estimate picker rather than create another flow. Preserve customer-profile scope and existing contextual Job/Lead entry points. Continue opens the existing estimate editor with server-validated context; selection alone creates no Draft.
3. **Integrated verification and review:** test customer-only creation/save/reopen and dependent lifecycle/read paths, existing Job/Lead behavior, assigned-job exclusion, stale/customer-mismatch and denied/error states. Validate canonical stories and types under Node 22. Demonstrate the integration and stop for feedback before another feature slice.

Review each checkpoint before proceeding to the next. No real customer email, production migration or invoice activation is part of these checks.

**Approved customer rules:** new customer-only estimates require an active existing customer plus workspace-scoped estimates read/create and customers read access, using existing grants without changing role defaults. Assigned-job-only users retain their Job paths and cannot create or read customer-only estimates. Block new intake for records missing a linked customer. Reauthorize and check the selected customer relationship at editor load and save; changed relationships require reselection, never silent relinking. Archiving a customer blocks new creation; existing estimates retain their saved customer association and frozen customer-facing content, with actions subject to existing lifecycle/permission rules.

November 26 integration approval: the user selected "Approve—start backend compatibility" for the staged plan and customer rules.

**Backend storage substep:** added the forward [customer-parent migration](../packages/data/src/baseline-migrations/202611260001_estimate_customer_parent.ts). It permits a customer parent only with an existing same-workspace customer and no Lead/Job parent. Existing Lead/Job constraint branches, foreign keys and grants remain intact; no records are rewritten. A customer-context index supports the later read paths. The historical fresh baseline remains unchanged; the normal migration runner applies this additional migration on fresh installs and recognized fresh-baseline databases. Historical/unknown ledgers still fail explicitly rather than being reset.

Storage verification: `pnpm --filter @salesmora/data run test:baseline-schema` passed under Node 22 using uniquely named disposable local databases, which were cleaned up afterward. Checks cover fresh install, populated upgrade, repeat migration, valid legacy Lead/Job parents, customer-only persistence, missing/mixed/unknown parent rejection, missing/cross-workspace customer rejection and protection against deleting the referenced customer. Existing estimate records and frozen snapshots were unchanged across upgrade; historical baseline schema/seed/privilege checks also passed. Targeted ESLint and data TypeScript checks passed. No development or production migration was applied.

The user accepted the storage substep ("go").

**Backend compatibility:** contracts and services now support customer-parent estimates, with workspace and customer authorization, active-customer checks and relationship revalidation for new creation. Existing estimate editor, list, related reads, lifecycle actions, sharing, notifications, exports, reports and existing assistant bindings recognize customer parents. Existing Lead/Job paths and assigned-job restrictions remain in place; customer-parent estimates do not gain Lead-to-Job conversion eligibility. This adds backend/API support, not a live customer-only creation entry point. The approved intake page and real search are not yet wired into application routes.

Verification under Node 22: 196 isolated estimate database journeys, 446 unit tests across 28 files, and 24 Storybook interaction/accessibility/overflow cases across 1440, 768 and 320px passed. The isolated administrative workspace export rehearsal verified customer-parent CSV output; targeted ESLint and data, web, worker, domain and contracts TypeScript checks passed. No development or production migration was applied and no real customer email was sent.

The user approved backend compatibility and proceeding to intake integration.

**Intake integration prerequisite:** assigned-job-scoped users can confirm the existing customer of an authorized, creatable Job without a workspace-wide customer-read grant. The confirmation checks the customer is active and still linked at editor seed and Draft creation; it does not grant customer browsing or customer-only creation. A focused permission and stale-context rehearsal passed alongside the existing suite: 197 estimate database journeys under Node 22. Data TypeScript and targeted ESLint passed. The intake page is not yet wired.

The user approved this permission prerequisite and continuation.

**Estimate intake integration:** the approved intake now replaces the initial estimate picker. Its abortable search uses an authorized, workspace-scoped endpoint; customer-profile entry retains its customer scope and still asks the connection question. Continue opens the existing editor without creating a Draft. Explicit direct-customer selection is distinct from customer-profile context; existing contextual Job and Lead URLs remain supported. Selected customer relationships are rechecked when loading the editor and creating the Draft. Unavailable selections require reselection, and an unavailable selection at save is reported without discarding editor input. Customer-profile creation availability includes the direct-customer path.

Verification under Node 22: 198 isolated estimate database journeys; 21 focused route, API and contract unit tests; 21 connected-story interaction/accessibility/overflow cases across 1440, 768 and 320px; nine affected intake-story regression cases; targeted ESLint and web, data and contracts TypeScript checks passed. Three browser-to-database journeys passed against a disposable migrated database using the least-privilege app role: linked-customer creation, stale/unlinked selection rejection, and customer-only creation/save/reopen. Stories use mocked API responses. No production migration or real customer email was sent.

The user approved the integration and separately approved the local development migration. A private backup was created and checked before applying the migration to the local `salesmora` development database. The migration ledger, validated parent constraint and customer index were verified afterward; production was not changed.

The user approved the estimate progress-indicator alignment and selected the invoice Details prototype as the next slice. The approved prototype scope includes customer/optional linked work, invoice name, dates, items, discount, tax, message, terms and an optional payment link. [Invoice Details prototype](../prototype/prototype-screen-48-invoice-details.html) uses fictional data and simulated interactions; its date defaults, numbering and calculation policy are not product decisions. Review the prototype before creating canonical stories. Import, sending, payment recording and backend work remain separate slices.

The user requested closer reuse of the estimate workflow and confirmed both direct invoice creation and estimate conversion. The revised Details prototype mirrors the live estimate editor's card order and Details → Review → Send structure, with invoice-specific dates and no estimate deposit accounting. Conversion will be a separate reviewed slice that opens the same invoice workflow; it does not replace direct creation. No canonical invoice UI or backend has been added.

The user noted the Details prototype did not actually provide the starting choices and approved adding Customer, Job/Lead and Accepted estimate paths. The prototype now includes searchable fictional selection, a simulated estimate conversion review, and a shared editor populated from the chosen record. Conversion prefill leaves dates and the payment link blank; no invoice or conversion is persisted. This prototype does not approve the implementation or unresolved conversion policies.

Prototype verification under Node 22: customer, Job, Lead and two estimate paths; search and empty results; conversion review and sample prefill; simulated save; WCAG axe checks and horizontal overflow checks passed at 1440, 768, 414 and 320px. Earlier editor checks covered line items, sample totals and invalid discounts. Resolve the remaining section 9 decisions before their dependent slices.

The user approved the prototype and requested the exact estimate layout and matching components. The first component-story slice extends the existing [DocumentIntake](../apps/web/src/features/documents/document-intake/document-intake.tsx), rather than duplicating its markup, with an invoice-only optional Accepted-estimate search and selection callback. Direct-customer and Job/Lead choices use the same component, picker styling, controls and error handling as estimates. Stories use fictional mocked results; selecting an estimate only hands it to a host for future review and does not create, convert or send anything. Server authorization, accepted snapshot verification, duplicate handling, conversion review and the invoice editor remain unimplemented and require their own gates.

Verification under Node 22: 30 intake stories passed interactions, WCAG axe and overflow checks at 1440, 768 and 320px (90 cases), including customer/Lead paths, scoped and stale estimate searches, loading/error/denied/invalid results and unchanged estimate intake behavior. Targeted ESLint and web TypeScript passed.

Review refinement: the three invoice starting choices appear in one row at 640px and wider, and stack below that width. The existing estimate choices are unchanged. Three focused stories passed interactions, accessibility and overflow checks at 1440, 768, 640, 639 and 320px; targeted ESLint and web TypeScript passed under Node 22.

The user approved the component stories. The existing [DocumentIntakePage](../apps/web/src/features/documents/document-intake-page/document-intake-page.tsx) already composes the same shared component and forwards its optional conversion boundary, so no duplicate page implementation was added. New [page stories](../apps/web/src/features/documents/document-intake-page/document-intake-page.stories.tsx) demonstrate the three starting paths and invoice progress with mocked searches and callbacks; they do not create an invoice or perform conversion. Four new stories and two estimate regressions passed interactions, WCAG axe and overflow checks at 1440, 768, 640, 639 and 320px (30 cases). Targeted ESLint and web TypeScript passed under Node 22. **Next checkpoint:** review the assembled page stories before any integration or subsequent slice.

Storybook navigation was reorganized at the user's request into separate Estimates and Invoices groups; both still exercise the same canonical components and story implementations. Estimate story IDs are preserved; invoice story URLs have moved. All 49 reorganized story interactions, targeted ESLint and web TypeScript passed under Node 22. The user approved the [invoice starting-choices page story](http://127.0.0.1:6006/?path=/story/invoices-documentintakepage--invoice-starting-choices).

**Invoice Details card story slice:** the user selected this as the next step because invoice storage and authorization are not yet designed. [InvoiceDetailsCard](../apps/web/src/features/invoices/invoice-details-card/invoice-details-card.tsx) and [EstimateDetailsCard](../apps/web/src/features/estimates/estimate-details-card/estimate-details-card.tsx) compose the same [DocumentDetailsCard](../apps/web/src/features/documents/document-details-card/document-details-card.tsx), retaining estimate editability and copy while allowing invoice-specific copy and a neutral unassigned-number label. The invoice host supplies editability, owner grants and errors; the story does not decide numbering, lifecycle, server validation or permissions, and does not persist data.

Verification under Node 22: 24 estimate and seven invoice details stories passed interactions, WCAG axe and overflow checks at 1440, 768 and 320px (93 cases). Computed panel and field styling matched across invoice and estimate stories at those widths; six estimate editor Details/Review regression cases passed. Targeted ESLint and web TypeScript passed. The user approved the [invoice Details card stories](http://127.0.0.1:6006/?path=/story/invoices-invoicedetailscard--new-invoice).

**Invoice scope card story slice:** [InvoiceScopeCard](../apps/web/src/features/invoices/invoice-scope-card/invoice-scope-card.tsx) and [EstimateScopeCard](../apps/web/src/features/estimates/estimate-scope-card/estimate-scope-card.tsx) use the same [DocumentScopeCard](../apps/web/src/features/documents/document-scope-card/document-scope-card.tsx). The invoice copy identifies the scope as customer-facing; editability and error feedback are supplied by the host. The 5,000-character UI limit matches the estimate component, not an approved invoice server contract. No persistence or authorization was added.

Verification under Node 22: eight invoice and 24 estimate scope stories passed interactions, WCAG axe and overflow checks at 1440, 768 and 320px (96 cases). Targeted ESLint, web TypeScript and `git diff --check` passed. The user approved the [invoice scope card stories](http://127.0.0.1:6006/?path=/story/invoices-invoicescopecard--editable).

**Invoice payment-option editor story slice:** [InvoicePaymentOption](../apps/web/src/features/invoices/invoice-payment-option/invoice-payment-option.tsx) shares the [payment-option presentation](../apps/web/src/features/documents/document-payment-option/document-payment-option.tsx) and HTTPS review used by [EstimatePaymentOption](../apps/web/src/features/estimates/estimate-payment-option/estimate-payment-option.tsx). Invoice copy clarifies that opening a link does not mark the invoice paid. This slice is only for the editable field; without an edit grant or handler it renders no payment link or action. Customer payment display, status eligibility, persistence, authorization and conversion link-copy rules remain future decisions. The shared estimate URL contract is used for UI review, not an approved invoice server contract.

Verification under Node 22: six invoice and eight estimate payment-option stories passed interactions, WCAG axe and overflow checks at 1440, 768 and 320px (42 cases); 16 existing URL validation tests passed. Targeted ESLint, web TypeScript and `git diff --check` passed. The user approved the [invoice payment-option stories](http://127.0.0.1:6006/?path=/story/invoices-invoicepaymentoption--optional-field).

For invoice line items, the user approved using the same estimate rules: per-line half-up cent rounding, up to 100 lines, quantities up to three decimals, prices up to two decimals and $1 million, $10 million line/subtotal limits, and explicit inclusion for zero-priced items. Tax and discount calculation rules remain separate decisions.

**Invoice line-item editor story slice:** [InvoiceItemsEditor](../apps/web/src/features/invoices/invoice-items-editor/invoice-items-editor.tsx) composes the existing [EstimateItemsEditor](../apps/web/src/features/estimates/estimate-items-editor/estimate-items-editor.tsx) with invoice-specific copy, retaining the same layout, line calculations, catalog selection and interaction behavior. The invoice host is responsible for edit and catalog grants; stories use fictional data and no persistence. This slice does not implement tax/discount totals, invoice storage or server authorization.

Verification under Node 22: nine invoice and 45 estimate line-item stories passed interactions, WCAG axe and overflow checks at 1440, 768 and 320px (162 cases); 63 existing line-calculation and Materials conversion tests passed. Targeted ESLint, web TypeScript and `git diff --check` passed. The user approved the [invoice line-item stories](http://127.0.0.1:6006/?path=/story/invoices-invoiceitemseditor--draft).

The user approved using estimate tax and discount calculations for invoices: fixed or percentage discount before tax, allocated proportionally across taxable and non-taxable items, with half-up rounding of the taxable share and tax; discounts cannot exceed the subtotal, and percentage discounts and tax rates are 0–100% with up to three decimals. Estimate deposits are not shown or deducted.

**Invoice totals story slice:** [InvoiceTotals](../apps/web/src/features/invoices/invoice-totals/invoice-totals.tsx) composes the existing [EstimateTotals](../apps/web/src/features/estimates/estimate-totals/estimate-totals.tsx) with invoice wording and no deposit or balance presentation. The host supplies current items and editability; no invoice persistence, server authorization or payment accounting is implemented.

Verification under Node 22: eight invoice and 39 estimate totals stories passed interactions, WCAG axe and overflow checks at 1440, 768 and 320px (141 cases); 56 existing totals calculation tests passed. Targeted ESLint, web TypeScript and `git diff --check` passed. The user approved the [invoice totals stories](http://127.0.0.1:6006/?path=/story/invoices-invoicetotals--draft).

**Invoice internal-notes story slice:** [InvoiceInternalNotesCard](../apps/web/src/features/invoices/invoice-internal-notes-card/invoice-internal-notes-card.tsx) composes the existing [EstimateInternalNotesCard](../apps/web/src/features/estimates/estimate-internal-notes-card/estimate-internal-notes-card.tsx), using the same staff-only labeling and print-hidden presentation. The 5,000-character UI limit matches estimates, not an approved invoice server contract. The future host and server must enforce staff access and exclude notes from customer data, email and document output; CSS hiding alone is not authorization. Nothing is persisted or shared.

Verification under Node 22: eight invoice and 26 estimate notes stories passed interactions, WCAG axe and overflow checks at 1440, 768 and 320px (102 cases). Both cards were hidden under print media; 10 existing estimate notes validation tests passed. Targeted ESLint, web TypeScript and `git diff --check` passed. The user approved the [invoice internal-notes stories](http://127.0.0.1:6006/?path=/story/invoices-invoiceinternalnotescard--draft).

**Invoice message-and-terms story slice:** [InvoiceTermsCard](../apps/web/src/features/invoices/invoice-terms-card/invoice-terms-card.tsx) and [EstimateTermsCard](../apps/web/src/features/estimates/estimate-terms-card/estimate-terms-card.tsx) compose the same [DocumentTermsCard](../apps/web/src/features/documents/document-terms-card/document-terms-card.tsx). Invoice dates are host-provided and initially blank in the story; requiredness, defaults, validation, lifecycle and issuance rules remain unapproved. Invoice terms have no estimate deposit controls. Text-field UI limits match estimates and are not an invoice server contract; the host supplies errors and editability.

Verification under Node 22: eight invoice and 40 estimate terms stories passed interactions, WCAG axe and overflow checks at 1440, 768 and 320px (144 cases); 38 existing estimate terms validation tests passed. Targeted ESLint, web TypeScript and `git diff --check` passed. Six assembled estimate Details/Review story runs reported Storybook accessibility failures for `label-content-name-mismatch` on the existing progress buttons at all three widths, with no overflow or play exceptions reported; the progress issue was subsequently resolved in the creation-flow slice below. The user approved the [invoice terms stories](http://127.0.0.1:6006/?path=/story/invoices-invoicetermscard--draft).

**Invoice linked-record story slice:** [InvoiceLinkedRecord](../apps/web/src/features/invoices/invoice-linked-record/invoice-linked-record.tsx) composes the existing [EstimateLinkedRecord](../apps/web/src/features/estimates/estimate-linked-record/estimate-linked-record.tsx) with invoice wording and optional selected-estimate context. Stories cover customer, Job, Lead, source revision, unavailable/loading/error and navigation states. The host must authorize the parent and source and verify the accepted revision; the component neither creates nor converts an invoice. A Lead without a customer is displayed without assuming how it becomes eligible.

Verification under Node 22: 12 invoice and 22 estimate linked-record stories passed interactions, WCAG axe and overflow checks at 1440, 768 and 320px (102 cases). Targeted ESLint, web TypeScript and `git diff --check` passed. The user approved the [invoice linked-record stories](http://127.0.0.1:6006/?path=/story/invoices-invoicelinkedrecord--customer).

**Invoice conversion-review story slice (superseded):** The earlier standalone conversion review presented the accepted estimate, revision, customer and total from a host-supplied record. Its separate screen and stories were retired when the approved single-action intake replaced them.

Verification under Node 22: ten conversion-review stories passed interactions, WCAG axe and overflow checks at 1440, 768 and 320px (30 cases). Targeted ESLint, web TypeScript and `git diff --check` passed. The user approved the [invoice conversion-review stories](http://127.0.0.1:6006/?path=/story/invoices-invoiceconversionreview--accepted-estimate).

**Invoice creation-flow story slice:** [InvoiceCreationFlow](../apps/web/src/features/invoices/invoice-creation-flow/invoice-creation-flow.tsx) adapts the canonical [EstimateCreationFlow](../apps/web/src/features/estimates/estimate-creation-flow/estimate-creation-flow.tsx) for the Details stage, with invoice wording and a return to selection. Seven stories cover navigation, draft-save callback, disabled and pending states, and host errors. These callbacks are mocked; no invoice save, conversion, sending or publishing is connected. The host remains responsible for validation, unsaved edits and transitions.

The shared [ProgressSteps](../packages/ui/src/data-display/progress-steps/progress-steps.tsx) now separates visible step numbers and labels with whitespace, resolving the earlier accessible-name mismatch while preserving accessible names and layout. Its story includes a focused regression assertion.

Verification under Node 22: 34 invoice and estimate workflow, invoice intake, shared progress, and assembled estimate Details/Review stories passed interactions, WCAG axe and overflow checks at 1440, 768 and 320px (102 cases). Progress indicator geometry was unchanged at all three widths. Targeted ESLint, web and UI TypeScript checks, and `git diff --check` passed. The user approved the [invoice creation-flow stories](http://127.0.0.1:6006/?path=/story/invoices-invoicecreationflow--details).

**Invoice Details page story slice:** The user approved assembling the Details page from the approved components. [InvoiceDetailsPage](../apps/web/src/features/invoices/invoice-details-page/invoice-details-page.tsx) composes them in the estimate creation layout, sharing edited line items with totals. Eight stories use fictional data and mocked callbacks for customer, Lead and selected-estimate contexts, field edits, actions, read-only, pending and error states. This page is not integrated into a route and does not save, convert or send invoices. The future host must authorize the record, grants and data before supplying them, omit private notes from unauthorized clients, validate transitions and handle unsaved edits; UI visibility is not authorization. Invoice date and conversion policies remain unapproved.

Verification under Node 22: all eight page stories passed interaction, WCAG axe and overflow checks at 1440, 768 and 320px (24 cases). The Details/payment and totals/terms columns were checked as side-by-side at 1440px and stacked at 768 and 320px. Targeted ESLint, web TypeScript and `git diff --check` passed. The user approved the [invoice Details page stories](http://127.0.0.1:6006/?path=/story/invoices-invoicedetailspage--customer).

**Approved initial Draft rules:** Invoice Draft access is workspace-scoped for Owner/Admin and explicitly granted Office users; Field access is excluded. Private notes are restricted to authorized staff. A new Draft requires an active existing customer; any selected Lead/Job relationship must be rechecked at save, without creating or silently relinking a customer. If its customer is archived or its linked Lead/Job is reassigned, an existing Draft remains viewable but cannot be edited until the customer is active and the link matches again. Drafts may have no line items and blank dates; supplied values are validated using the approved estimate line-item and totals rules. A Draft has no invoice number. Saves use the last-read version and report conflicts instead of silently overwriting changes. Issuance, final date and numbering rules, and conversion remain separate decisions. Migration execution outside disposable test databases requires separate approval.

Anyone authorized to create or edit a Draft may change its Prepared-by teammate, who must be a current workspace member.

The user approved a Draft backend slice covering contracts, workspace-scoped storage, action-specific permissions, validation and version conflicts, with fresh-install and upgrade migration design. The page remains disconnected; the user separately authorized migrations only in disposable local test databases. Work proceeds one step at a time for review.

**Draft contracts and amount-validation step:** [Invoice Draft contracts](../packages/contracts/src/invoice-draft.ts) reuse estimate field, line, discount, tax and payment-link schemas while replacing estimate dates and deposits with optional blank invoice dates. Create requires a customer and parent context, a matching customer parent for direct-customer Drafts, and a submission ID; update requires the invoice ID and expected version. The [Draft amount review](../packages/domain/src/invoices/draft.ts) uses the estimate calculation with no deposit, permits empty items and rejects invalid provided line or amount values. Like estimates, an empty item list has no subtotal, so a fixed discount cannot be compared against a subtotal until items are supplied. These contracts and calculations do not enforce permissions, validate live customer relationships or persist anything; a future server must do so.

Verification under Node 22: 112 focused contract, invoice amount and estimate calculation regression tests passed across five files. Contracts and domain typechecks, targeted ESLint and `git diff --check` passed. The user approved this step; no database or migration was touched.

**Draft permission definitions step:** The [permission catalog](../packages/contracts/src/authorization/catalog.ts) defines workspace-scoped invoice read, create and update actions, with Owner/Admin defaults in the code-owned policy, Office explicit opt-in and a Field role ceiling. Create/update depend on invoice read; the authorization resource checks workspace identity. The deployed feature-permission list does not enable these actions, and the permissions page does not yet expose an invoice group. Existing stored policies and the frozen new-workspace seed are unchanged; their rollout/upgrade must be designed and reviewed before activation. These definitions alone do not authorize customer/Lead/Job reads, protect notes at the data boundary or implement invoice storage.

Verification under Node 22: 445 authorization and Draft tests passed across three files, including Office opt-in, Field denial, read dependencies, feature disablement and cross-workspace denial. Contracts, domain, web and data typechecks, targeted ESLint and `git diff --check` passed. The user approved this step; no database or migration was touched.

**Draft storage schema step:** [The forward-only migration](../packages/data/src/baseline-migrations/202611270001_invoice_drafts.ts) adds workspace-scoped invoice and item tables, parent/customer foreign keys, version and submission binding, bounded monetary fields and item positions. It does not allocate invoice numbers or implement issuance, conversion, permissions, live relationship checks or a Draft service. Existing stored permission policies and new-workspace grants are unchanged and still need a separately reviewed upgrade before activation.

Verification under Node 22: the [baseline rehearsal](../packages/data/src/baseline/schema.rehearsal.ts) passed on isolated disposable fresh and upgraded databases, including parent constraints, customer and item tenant boundaries, submission and item uniqueness, and zero-price/line-count limits; existing estimate and snapshot preservation checks also passed. Data typecheck, targeted ESLint and `git diff --check` passed. Disposable databases were removed by the rehearsal; no development or production migration was run. The user approved this schema step.

**Draft service step:** [The Draft service](../packages/data/src/invoices/drafts.ts) creates, reads and updates Drafts with current server authorization, workspace boundaries, authoritative amount checks, version conflicts and actor-bound idempotent creation. It checks customer and Lead/Job read access and locks and rechecks the active customer and original work relationship on writes. An existing Draft remains readable but is not editable when context is changed or inaccessible; a stale save fails explicitly. Prepared-by changes require a current workspace teammate. Catalog snapshots require material-read authority and use server-loaded metadata; omitting a payment link on update preserves the existing value. No route, UI, issuance, conversion or email is connected. The service assumes its invoice-read grant authorizes staff Draft contents, including internal notes; future customer-facing data, email and document boundaries must exclude those notes.

Verification under Node 22: [service rehearsals](../packages/data/src/invoices/drafts.rehearsal.ts) passed on disposable fresh and upgraded databases, including create/retry, concurrent updates, stale request authority, Office/Field and source denials, changed/archived customer context, material validation, rollback, private notes and least-privilege web-role create/read/update. The baseline regression rehearsal passed, as did 545 focused Draft, authorization and shared calculation tests. Data and web typechecks, targeted ESLint and `git diff --check` passed. The application still does not enable invoice permissions, existing/new-workspace stored grants remain unchanged, and no development or production migration ran. The user approved this service step.

**Draft permission provisioning step:** The [forward-only policy migration](../packages/data/src/baseline-migrations/202611270002_invoice_draft_permissions.ts) adds workspace-scoped invoice read/create/update grants for Owner and Admin to existing policies with no invoice grants. It preserves all other grants, increments each changed policy revision once and records before/after snapshots with a system migration actor. A policy with any existing invoice grant is left entirely unchanged, including any explicit Office grant; it requires separate review if incomplete. No Field or Office grant is added automatically. [New-workspace initialization](../packages/data/src/authorization/store.ts) adds the same Owner/Admin grants without modifying the frozen historical seed.

Rollout must ensure older workspace-creation processes are drained or updated before the migration: an old process creating a workspace after the migration's workspace scan could otherwise create a policy without these grants. This change does not enable the application feature or add the permissions UI; Office opt-in remains a future integration step. Migration outside disposable test databases requires separate approval.

Verification under Node 22: the [baseline rehearsal](../packages/data/src/baseline/schema.rehearsal.ts) passed on disposable fresh and upgraded databases, including the actual migration runner, preserved customized grants, audit snapshots and revisions, fresh defaults, existing invoice-grant preservation and repeat-run behavior. Data typecheck, targeted ESLint and `git diff --check` passed. No development or production migration ran. This step awaits review.

The user approved the Draft permission provisioning step.

**Draft API boundary:** The user approved an API-only step and chose the user's default workspace rather than a caller-selected workspace. The session identifies the user; [workspace lookup](../apps/web/src/server/workspaces/store.ts) selects their first active workspace by creation order, falling back to a suspended workspace only when no active workspace exists. [Invoice routes](../apps/web/src/app/api/invoices/route.ts) use that workspace and the authenticated actor; the service reauthorizes membership and permissions. Request-supplied workspace or invoice IDs cannot override server-selected context. Writes require the configured same origin and a bounded JSON body; read, create and update return private, no-store responses. Invalid inputs, unavailable access, stale relationships and version conflicts are reported explicitly. The deployed enabled-permissions list is unchanged, so these routes remain unavailable until a separately approved activation; no UI, conversion or sending is connected.

Verification under Node 22: 449 API, contract and authorization tests passed, including an opt-in [disposable database rehearsal](../apps/web/src/server/invoices/http.rehearsal.test.ts) exercising the real service, feature and role denials, retry, version conflicts, and archived-customer read-only behavior. Run it from the repository root with `INVOICE_HTTP_REHEARSAL=1 NODE_OPTIONS='--import=./packages/data/node_modules/tsx/dist/loader.mjs' pnpm exec vitest run apps/web/src/server/invoices/http.test.ts apps/web/src/server/invoices/http.rehearsal.test.ts`; normal test runs skip the database rehearsal. Web typecheck, targeted ESLint and `git diff --check` passed. No development or production migration ran. This step awaits review.

The user approved the Draft API boundary.

**Draft editor host stories:** The user approved a mocked-story step and chose to freeze submitted values after an uncertain first-save result until the exact request is retried. [InvoiceDraftEditor](../apps/web/src/features/invoices/invoice-draft-editor/invoice-draft-editor.tsx) composes the approved Details page, validates Draft input and response shapes, creates or reopens Drafts through the API, preserves edits on failures and protects unsaved navigation. After creation it reloads server editability rather than assuming create permission implies update permission. Relationship changes and version conflicts block saving; linked display data must match the saved parent. Review, Send and estimate conversion remain disabled.

The uncertain-save retry is held only in the current page. Leaving or reloading warns that the Draft may already exist, but cannot recover the request automatically. A durable, authorized recovery/reconciliation design must be reviewed before live activation; no invoice list or recovery flow is implemented here. The host requires authorized parent and member display data and remains disconnected from live routes and navigation.

Verification under Node 22: nine [mocked API stories](../apps/web/src/features/invoices/invoice-draft-editor/invoice-draft-editor.stories.tsx) passed interactions, WCAG axe and overflow checks at 1440, 768 and 320px (27 cases), including customer and Job creation, create-without-update, reopening, validation, exact uncertain retry, conflicts and unsaved navigation. Eleven focused contract, calculation and API tests passed; web/contracts typechecks, targeted ESLint and `git diff --check` passed. No development or production migration ran. This step awaits review.

The user approved the Draft editor host stories.

### Durable first-save recovery design for review

The user chose recovery across reloads and closed tabs, and approved keeping the exact pending submission on the browser device until it is resolved. This copy includes private notes and payment links. Browser storage is accessible to scripts on the same origin and to people with access to the browser profile; it is not protected from a compromised device or shared browser. Do not log or send it to third parties.

**Approved contracts and storage design** (no recovery service or UI is active):

- Before sending a new Draft, validate and persist one versioned record per submission in durable browser storage: the authenticated user and selected workspace identifiers, submission ID and exact validated creation input. Do not send if storage fails. Treat stored records as untrusted input, keep different users and workspaces separate in the UI, and never rely on browser storage for authorization. Do not overwrite another tab's pending operation. Clear a record only after confirmed creation or a confirmed server cancellation barrier.
- Keep the existing invoice submission ID/hash and actor-bound idempotency. Add a forward-only cancellation-tombstone table containing only a workspace, nullable actor reference, submission ID and creation time; it stores no invoice contents. Uniqueness is scoped to workspace, actor and submission ID, so another actor cannot cancel a known identifier on the original actor's behalf. Preserve tombstones until workspace deletion; on account deletion remove the actor reference without removing the tombstone. This depends on deleted identities and sessions being non-reusable and must be verified against account deletion before implementation.
- Create and resolve/cancel use the same exclusive workspace lock and reauthorize the current actor. Create checks that actor's tombstone before inserting. The resolver accepts the validated original submission, recomputes its server-side hash and, under that lock, returns either the matching already-created invoice or records a cancellation tombstone. An existing row with a different actor or hash fails closed. A late create after cancellation is rejected; a create that wins first is returned as created. An absent row alone is never reported as proof that no request can still arrive.
- Recovery returns only the outcome and, when authorized, the existing invoice identity; normal invoice read supplies current contents and permissions. If access or workspace membership is lost, the operation cannot be resolved and its device copy must not be silently erased. Automatic expiry or deletion of unresolved tombstones is unsafe without a separately designed bounded request lifetime.
- Runtime privileges must permit only the necessary tombstone reads/inserts, not ordinary updates or deletes; account/workspace deletion behavior and least-privilege role provisioning need explicit rehearsal. Strict request and response schemas must distinguish `created` from `cancelled`, reject malformed or mismatched inputs and preserve the existing no-store and same-origin HTTP boundaries.
- Implement in reviewed substeps: contracts and storage; service and race-safe resolution; HTTP boundary; canonical host/recovery stories; integrated verification. Test delayed create versus cancellation in both lock orders, duplicate retries, changed customer context, mismatched actor/hash, revoked access, browser storage failure, reload/closed-tab recovery, multi-tab behavior and deletion. Migrations remain limited to disposable local databases until separate approval. The existing editor and application stay gated until recovery is complete.

The user approved this design.

**Recovery contracts and storage step:** [Draft contracts](../packages/contracts/src/invoice-draft.ts) now define a versioned actor-bound browser record, the original-submission resolution input and strictly distinct created/cancelled outcomes. The [forward-only migration](../packages/data/src/baseline-migrations/202611270003_invoice_creation_cancellations.ts) adds workspace/actor/submission-scoped cancellation tombstones without invoice contents. Actor deletion nulls the actor reference; workspace deletion removes its tombstones. Runtime roles receive read/insert, but not update/delete/truncate privileges, including after [role reprovisioning](../packages/data/src/runtime-roles.ts).

Verification under Node 22: five focused contract tests and the disposable [fresh/upgrade rehearsal](../packages/data/src/baseline/schema.rehearsal.ts) passed, including uniqueness, workspace boundaries, actor deletion, workspace deletion and least-privilege web-role operations before and after reprovisioning. Data/contracts typechecks, targeted ESLint and `git diff --check` passed. No development or production migration ran. The service, cancellation barrier, browser storage and recovery UI do not yet exist; this storage step awaits review.

The user approved the recovery contracts and storage step.

**Recovery service step:** [The Draft service](../packages/data/src/invoices/drafts.ts) now rejects a creation whose actor-scoped cancellation tombstone exists. Resolution reauthorizes invoice read under the same exclusive workspace lock, recomputes the original submission hash and either returns the matching actor's existing invoice or records a cancellation tombstone. Existing invoices can be resolved even after their customer relationship changes; mismatched actors or payloads fail closed. A cancelled create maps to an explicit 409 in the existing HTTP boundary. There is still no resolution endpoint or browser recovery.

Verification under Node 22: the disposable fresh/upgrade rehearsal passed, covering both create-versus-cancel lock orders, duplicate resolution, late creation, actor isolation, mismatched hash, revoked read, changed customer context and least-privilege web-role operations. The existing disposable invoice HTTP integration, ten focused HTTP/contract tests, data/web typechecks, targeted ESLint and `git diff --check` passed. No development or production migration ran. Deleted-identity non-reuse and session invalidation remain a rollout prerequisite. This service step awaits review.

The user approved the recovery service step.

**Recovery HTTP boundary:** The [resolution route](../apps/web/src/app/api/invoices/creation-operations/%5BsubmissionId%5D/resolve/route.ts) accepts the original submission, binds it to the authenticated actor's default workspace and requires the path and body submission IDs to match. It uses the existing same-origin, bounded-body and private no-store boundary, then delegates authorization and resolution to the Draft service. It returns only the created invoice identity or the cancellation outcome. Browser recovery and live activation remain unimplemented.

Verification under Node 22: 12 targeted HTTP and contract tests passed, including the disposable real-service rehearsal for created and cancelled outcomes, late create rejection, mismatched payload, role denial and disabled permission. Web typecheck, targeted ESLint and `git diff --check` passed. No development or production migration ran. This step awaits review.

The user approved the recovery HTTP boundary.

**Browser recovery and editor stories:** The user approved listing pending submissions for the current actor and workspace, with exact retry or explicit resolution. The [canonical Draft editor](../apps/web/src/features/invoices/invoice-draft-editor/invoice-draft-editor.tsx) now stores each validated submission in [IndexedDB](../apps/web/src/features/invoices/invoice-draft-editor/invoice-draft-recovery.ts) before sending. New saves are blocked when storage is unavailable or pending submissions need attention. Records use atomic unique keys, are validated when read and are removed only after confirmed creation or cancellation; cleanup failures and lost access retain the record. Other tabs receive change notifications, with a focus refresh fallback. The list shows submission IDs rather than stored invoice content, since browser storage cannot establish current authorization.

The host must supply the authenticated user and server-selected workspace identity and remount on identity change. Create and resolution requests now also include the expected actor ID; their HTTP boundary compares it with the current session before invoking the service, preventing an old tab from submitting a stored operation under a different signed-in actor. This is a consistency check, not authorization: the service still reauthorizes every operation. A recovered invoice is identified through the existing `onSaved` callback; editing requires reopening it. Browser data includes private notes and payment links and remains subject to device/profile access and browser data clearing.

Verification under Node 22: 54 interaction, WCAG axe and overflow checks passed across 18 editor stories at 1440, 768 and 320px, including storage/write/cleanup failures, invalid stored records, revoked access, exact retry and both resolution outcomes. A real-browser check verified cross-tab notification and editor refresh, unique-key collision protection, reload and closed-tab persistence, actor isolation and removal using fictional fixtures. The 12 targeted contract and HTTP tests passed, including the disposable real-service database rehearsal and actor mismatch; web typecheck, targeted ESLint and `git diff --check` passed. No development or production migration ran. The editor remains disconnected from live navigation; deleted-identity non-reuse and session invalidation remain rollout prerequisites. This step awaits review.

The user approved the browser recovery and editor stories step.

**Integrated recovery verification:** An opt-in [browser/HTTP rehearsal](../apps/web/src/server/invoices/http.rehearsal.test.ts) now drives the canonical editor in an isolated browser while routing invoice requests through the actual HTTP handlers and Draft service against a disposable migrated database. Session, workspace lookup and the enabled-permissions list are test fixtures; this does not exercise production authentication or live routing. It verifies a lost response after creation followed by resolution or exact retry, a delayed create after cancellation, account switching, retained browser data, closed-tab recovery, cross-tab refresh and cleanup across reloads. It checks that private notes and the fictional payment link reach the one saved invoice.

The rehearsal also exposed an invoice-related deletion dependency: a workspace with a lead-linked invoice could not delete its leads before deleting the invoice. [Account deletion](../packages/data/src/account-deletion.ts) now removes that workspace's invoices before its leads when the invoice table exists, preserving compatibility with databases that have not yet applied the invoice migration. Disposable database tests verify owner workspace deletion, teammate deletion, session revocation, shared invoice retention and cancellation-tombstone behavior. These deletion tests run as the database owner.

**Rollout blockers:** A separate least-privilege rehearsal under `salesmora_worker` reached an existing permission failure deleting `workspaceAITokenBudgets`; account deletion remained pending. The existing [runtime grants](../packages/data/src/runtime-roles.ts) restrict deletion of that table. This pre-existing worker issue was not changed and must be resolved and retested before rollout. Account deletion removes sessions and [session lookup](../apps/web/src/server/auth/session.ts) rejects users marked for deletion, but permanent non-reuse of deleted user IDs has not been established; the cancellation design still depends on it.

Verification under Node 22: 15 targeted contract, HTTP and disposable-database tests passed, including the browser/service and deletion rehearsals. Run the integrated check from the repository root with Storybook already running on port 6006: `INVOICE_HTTP_REHEARSAL=1 INVOICE_BROWSER_REHEARSAL=1 NODE_OPTIONS='--import=./packages/data/node_modules/tsx/dist/loader.mjs' pnpm exec vitest run apps/web/src/server/invoices/http.test.ts apps/web/src/server/invoices/http.rehearsal.test.ts packages/contracts/src/invoice-draft.test.ts`. The new reload story passed interaction, WCAG axe and overflow checks at 1440, 768 and 320px. Web/data typechecks, targeted ESLint and `git diff --check` passed. No development or production migration ran. The editor remains gated and disconnected from live navigation; this verification step awaits review.

The user approved the integrated verification step and requested investigation of the rollout blockers.

**Blocker investigation:** The worker's explicit budget deletion conflicts with intentionally read-only worker grants; [budget storage](../packages/data/src/baseline/knowledge.ts) has no workspace foreign key, so simply removing the deletion would leave orphaned budgets. A fix needs a separately reviewed cleanup/cascade or narrowly scoped privileged deletion design, including upgrade behavior for existing orphaned rows; do not broaden worker privileges casually.

Account deletion atomically marks the user and deletes their sessions, and session lookup disables cookie caching and excludes deletion-requested users. Completed deletion requests retain a unique user ID, but the users table does not enforce that a newly inserted ID differs from retained deletion records; the current authentication library generates IDs, which makes accidental reuse unlikely but is not a permanent non-reuse constraint. A reviewed identity-lifecycle design must cover concurrent deletion/recreation, all supported deletion paths, data-retention/privacy implications and upgrades before treating that assumption as verified.

**Approved recovery rollout safeguards:** The user approved permanently retaining one-way user-ID fingerprints and deleting orphan AI budget rows during the migration. The [forward-only migration](../packages/data/src/baseline-migrations/202611270004_identity_and_budget_cleanup.ts) backfills SHA-256 fingerprints for existing users and retained account-deletion request IDs, then uses a security-definer trigger to reserve IDs on user insertion or ID change. Reservations survive user deletion and roll back with failed transactions. Fingerprints are deterministic pseudonymous data retained permanently, not anonymous data. Runtime and admin application roles cannot access the registry, including after [role reprovisioning](../packages/data/src/runtime-roles.ts); reprovisioning applies its grants and revocations atomically.

IDs deleted before migration without a retained deletion request cannot be backfilled, so historical non-reuse cannot be guaranteed for those identities. This limitation requires explicit rollout review; the safeguard does not establish complete historical non-reuse. Database-owner access and backup/restore procedures also require appropriate controls.

The migration deletes budget rows without a matching workspace and adds a workspace foreign key with cascading deletion. [Account deletion](../packages/data/src/account-deletion.ts) relies on that cascade when present and retains its previous explicit budget deletion before the migration. This avoids granting direct budget deletion to the worker. Before migration, the existing worker privilege failure remains; deploy and migrate only after separate authorization and an operational review.

Verification under Node 22 passed the disposable fresh/upgrade schema rehearsal, 16 targeted HTTP, contract, browser, worker-deletion and identity-race tests, web/data typechecks, targeted ESLint and `git diff --check`. This includes the atomic role reprovisioning and identity-update and rollback cases. No development or production migration was run. Invoice activation remains gated and requires a separate rollout review and migration approval.

**Invoice intake and creation-seed backend:** The user approved a gated backend-only slice. [Invoice intake](../packages/data/src/invoices/intake.ts) reuses the established document search and authorized parent display loaders without requiring estimate permissions. It requires workspace-scoped invoice read, invoice creation and customer read, plus the relevant Lead or Job read permission. Search respects source scope, customer preselection and active customers; a missing or archived linked customer is not selectable. The creation seed rechecks the selected parent and customer, rejects changed or archived context, and returns authorized parent and current-member display data. Save continues to reauthorize and recheck relationships independently.

The [intake endpoint](../apps/web/src/app/api/invoices/intake/route.ts) and [creation-seed endpoint](../apps/web/src/app/api/invoices/creation-seed/route.ts) use the existing authenticated default-workspace invoice boundary and private, no-store responses. They do not create an invoice or enable invoice permissions. The approved intake/editor UI is not connected, and conversion, import, invoice lists and navigation remain separate work.

Verification under Node 22: the disposable fresh/upgrade baseline rehearsal passed, including Owner/Office/Field, source permissions, disabled invoice grants, stale and archived context, literal search and least-privilege web-role reads. The existing estimate rehearsal passed 198 database journeys after sharing the search loader. Focused HTTP and contract tests passed, including real HTTP/service integration without estimate grants. Web, data and contracts typechecks, targeted ESLint and `git diff --check` passed. No development or production migration was run. This backend slice awaits review.

The user approved the invoice intake and creation-seed backend.

**Invoice intake integration stories:** The user approved a mocked-story slice connecting the approved intake page to invoice search. [InvoiceIntakeRoute](../apps/web/src/features/documents/document-intake-page/invoice-intake-route.tsx) composes the canonical [DocumentIntakePage](../apps/web/src/features/documents/document-intake-page/document-intake-page.tsx), uses the invoice intake endpoint and hands the chosen customer, Job or Lead to its host callback. The shared [search hook](../apps/web/src/features/documents/document-intake-page/document-intake-search.ts) keeps request validation and cancellation consistent with estimate intake. The host must provide server-authorized identity, allowed kinds and any customer context; the endpoint and creation seed independently reauthorize selections. Conversion is unavailable in this slice. No live route, navigation, Draft creation or migration was added.

Verification under Node 22: nine [invoice intake integration stories](../apps/web/src/features/documents/document-intake-page/invoice-intake-route.stories.tsx) and seven existing estimate intake stories passed interactions, WCAG A/AA checks and horizontal-overflow checks at 1440, 768 and 320px (48 cases). Coverage includes customer and linked-work selection, customer-profile scope, missing customer, access loss, retry, malformed responses, cancellation and changed selection. Web typecheck, targeted ESLint and `git diff --check` passed. Review [Invoices / InvoiceIntakeRoute](http://127.0.0.1:6006/?path=/story/invoices-invoiceintakeroute--direct-customer); this slice awaits approval.

The user approved the invoice intake integration stories.

**Recovery before invoice selection:** The user chose to make pending saves accessible at the start of invoice intake, without requiring an available customer or Job. [InvoiceRecoveryPanel](../apps/web/src/features/invoices/invoice-recovery/invoice-recovery.tsx) and its shared recovery state are used by both the intake and the existing Draft editor. Intake checks this browser's actor/workspace-bound records before permitting a new selection. Pending saves, unavailable storage and a recovered invoice block a new selection; a confirmed cancellation allows intake to continue. Only submission IDs are displayed, not locally stored invoice content. A recovered invoice ID is handed to the host for reopening; the eventual live host must implement that navigation.

Verification under Node 22: 39 recovery, intake and editor stories passed interaction, WCAG A/AA and overflow checks at 1440, 768 and 320px (117 cases). The [browser/HTTP rehearsal](../apps/web/src/server/invoices/http.rehearsal.test.ts) verified a lost create response, closed editor, subsequently archived customer, recovery from intake without selectable sources, and removal after confirmed creation; 20 targeted HTTP, browser and contract tests passed. Web typecheck, targeted ESLint and `git diff --check` passed. Stories use mocked responses. The UI remains disconnected from live navigation, and no development or production migration was run. The recovery case is retained in [InvoiceIntakeRoute](http://127.0.0.1:6006/?path=/story/invoices-invoiceintakeroute--pending-without-available-sources); this slice awaits approval.

The user approved recovery before selection and requested a combined intake-to-editor integration slice rather than another intermediate story-only step.

**Invoice creation page integration:** [InvoiceCreatePage](../apps/web/src/features/invoices/invoice-create-page/invoice-create-page.tsx) composes the canonical intake and Draft editor. It rechecks the selected Customer, Job or Lead against the authorized creation-seed endpoint, validates the returned identity and parent, initializes invoice-specific empty terms and routes stale selections back to intake. Failed and cancelled seed requests do not create an invoice. The editor retains its unsaved-navigation guard and independently reauthorizes saves.

Recovered Drafts reopen within the same page rather than navigating to a nonexistent invoice route. The [editor-context endpoint](../apps/web/src/app/api/invoices/%5BinvoiceId%5D/editor-context/route.ts) requires invoice read access but not creation access; it returns linked-record data only when the current parent and customer remain authorized and valid. The existing Draft read determines current editability. An archived or inaccessible parent produces a read-only editor without its linked-record details. Reopen failures retain the invoice ID on screen and offer retry. Draft updates bind the expected actor and workspace to the authenticated session to prevent an old editor from saving under a different account.

Verification under Node 22: 52 page, intake, recovery and editor stories passed interaction, WCAG A/AA and overflow checks at 1440, 768 and 320px (156 cases). Focused mocked page stories cover Customer, Job and Lead handoff, stale and invalid seeds, request cancellation, unsaved navigation, first save, recovery, archived context and reopen failures. The disposable browser/HTTP/database rehearsal creates from intake, loses the save response, archives the customer, removes creation permission and reopens the recovered Draft read-only using real handlers. Twenty-three targeted HTTP, browser and contract tests passed; web, data and contracts typechecks, targeted ESLint and `git diff --check` passed. No development or production migration ran. The page and API remain gated and are not connected to live navigation; a live host must supply server-authorized identity, allowed source kinds and any customer context. Invoice list/navigation and rollout approval remain separate work. The stories are available at [Invoices / InvoiceCreatePage](http://127.0.0.1:6006/?path=/story/invoices-invoicecreatepage--customer-to-saved-draft).

The user approved the combined intake-to-editor page integration slice. This approval does not authorize live activation or a development or production migration.

**Invoice Draft list prototype:** A durable list and reopen destination are needed before the approved creation page can be integrated safely. The [Draft list prototype](../prototype/prototype-screen-49-invoice-drafts.html) adapts the existing estimate list and approved invoice styling for review. It shows fictional Drafts, search and linked-record filtering, first-run, loading, failure, read-only and denied states. Opening a Draft is simulated; the prototype saves nothing. Drafts have no invoice number, and the prototype does not decide later numbering, issuance, payment or reporting behavior.

Before implementation, review the prototype. The eventual list and detail routes must reauthorize invoice and linked-record access, support recovery without creation permission, and allow existing Drafts to remain viewable when their customer or linked record is unavailable. Do not expose unauthorized parent/customer data or claim Draft totals are issued or outstanding amounts. Keep live navigation and non-disposable migrations gated.

Prototype verification under Node 22: search, filtering, clearing, simulated opening and retry passed; six states passed WCAG A/AA and horizontal-overflow checks at 1440, 768 and 320px (18 cases). No application route or migration was added.

The user approved the Draft list prototype and proceeding to implementation.

**Invoice Draft list stories:** [InvoiceDraftList](../apps/web/src/features/invoices/invoice-draft-list/invoice-draft-list.tsx) is the canonical controlled list, using shared table, money and pagination primitives. It presents search, linked-record filtering, Drafts, first-run, no-match, loading, failure, read-only and denied states. It also exposes a separate recovery action for users who can read invoices but cannot create them, preserving the approved recovery-before-selection behavior. The host supplies authorized rows, counts and callbacks; neither the component nor its fictional stories implements persistence or authorizes data. Unavailable customer and parent display data are represented explicitly rather than inferred from the Draft.

The future list service must apply permissions before returning rows, filtering or counts, avoid leaking inaccessible linked-record information through filters, support bounded pagination, and reauthorize the opened Draft. A real route must compose this same component and use mocked API responses in its integration stories. Live navigation and non-disposable migrations remain gated.

Verification under Node 22: 10 [Draft list stories](http://127.0.0.1:6006/?path=/story/invoices-invoicedraftlist--drafts) passed interaction, WCAG A/AA and overflow checks at 1440, 768 and 320px (30 cases), including long names and recovery without create permission. Web typecheck, targeted ESLint and `git diff --check` passed.

The user approved the Draft list stories.

**Invoice Draft list page stories:** [InvoiceDraftListPage](../apps/web/src/features/invoices/invoice-draft-list-page/invoice-draft-list-page.tsx) composes the approved list and reads a bounded, validated list response. It binds the requested and returned workspace and filters, cancels superseded requests, does not render late results, handles authorization and retry states, and moves back to a valid page if records disappear. Its stories mock the proposed list API; the list endpoint and live routes do not yet exist. Create, recover and open remain host callbacks. The eventual server must enforce the same workspace, permission and linked-record redaction rules independently.

Verification under Node 22: 20 component and page stories passed interaction, WCAG A/AA and overflow checks at 1440, 768 and 320px (60 cases); seven Draft contract tests passed. Web and contracts typechecks, targeted ESLint and `git diff --check` passed. No live navigation or non-disposable migration was added. The page stories are at [Invoices / InvoiceDraftListPage](http://127.0.0.1:6006/?path=/story/invoices-invoicedraftlistpage--drafts).

At the user's request, overlapping component and page stories were consolidated: one component story remains for documentation, while page stories exercise the same component with mocked API responses. The consolidated 13 stories passed interaction, WCAG A/AA and overflow checks at 1440, 768 and 320px (39 cases); web typecheck, targeted ESLint and `git diff --check` passed.

The user approved the consolidated Draft list page stories and proceeding to integration.

**Invoice Draft list integration:** [The list service](../packages/data/src/invoices/list.ts) and [GET endpoint](../apps/web/src/app/api/invoices/route.ts) enforce workspace-scoped invoice read access and bounded pagination. Search treats punctuation literally; ordering is stable. Customer and linked-record details are shown only when the customer and source remain authorized, active and related. Parent filters apply those same checks before counting or pagination, while unfiltered results keep otherwise readable Drafts with unavailable context redacted.

The gated [list](../apps/web/src/app/%28auth%29/invoices/page.tsx), [new](../apps/web/src/app/%28auth%29/invoices/new/page.tsx) and [detail](../apps/web/src/app/%28auth%29/invoices/%5BinvoiceId%5D/page.tsx) routes compose the approved pages using the signed-in user's default workspace. Creation options reflect current permissions; existing and recovered Drafts can reopen without creation permission. The canonical editor rechecks context and editability, and first save navigates to the Draft's detail route. The shell does not advertise an invoice navigation item. Invoice permissions remain disabled, so these routes and APIs are not yet available to live users; rollout and non-disposable migrations still require separate approval.

Verification under Node 22: the disposable fresh/upgrade schema rehearsal passed, including list access under the least-privilege web role. Focused HTTP, page, contract and browser/service tests cover default-workspace binding, assigned-source filtering and counts, tenant isolation, literal search, pagination, archived and changed relationships, creation denial and recovery. The browser/service rehearsal uses fixture authentication and workspace lookup, not production authentication. Five route and creation stories passed interactions, WCAG A/AA and overflow checks at 1440, 768 and 320px (15 cases). Data and web typechecks, targeted ESLint and `git diff --check` passed. No development or production migration was run.

The duplicate route story was removed; the [Draft list page stories](http://127.0.0.1:6006/?path=/story/invoices-invoicedraftlistpage--drafts) now exercise the live route composition with mocked API responses, including route navigation, instead of presenting a second copy of the same list. All 12 stories passed interaction, WCAG A/AA and overflow checks at 1440, 768 and 320px (36 cases); the disposable browser/HTTP/database list rehearsal, web typecheck and targeted ESLint passed under Node 22.

The user approved the Draft list integration. Live activation and non-disposable migrations still require separate approval.

**Invoice Storybook consolidation:** The five exact recovery re-exports were removed. The sidebar now emphasizes the canonical Draft list and creation pages, one example per supporting component, and the separately approved conversion previews. Intermediate intake, flow, details and editor scenarios remain available as test-tagged stories but are hidden from the review sidebar; their direct story IDs, including the browser-rehearsal fixtures, remain available. This reduces the invoice sidebar from 180 to 36 stories while retaining 175 test-tagged stories. It does not activate conversion or invoice permissions.

Under Node 22, 30 representative visible and test-only story cases passed interactions, WCAG A/AA and overflow checks at 1440, 768 and 320px. The disposable HTTP/browser rehearsal passed 13 tests, including the hidden recovery fixtures. The Storybook index retained all 175 test tags, and web typecheck, targeted ESLint and `git diff --check` passed. A subsequent manager check exposed stale recipient selectors and an asynchronous callback assertion in the creation story; these were corrected, and the creation and recovered-Draft stories passed in the manager at all three widths.

The user approved the Storybook consolidation. This does not authorize live activation or non-disposable migrations.

**Invoice entry-point decision:** The user chose the Invoices area as the only invoice creation entry point for now. Customer, Lead, Job and estimate pages will not offer separate invoice-creation shortcuts. Selecting an existing customer, linked work or an Accepted estimate remains part of the invoice flow. Earlier prototype and story coverage for customer-profile context is historical and does not authorize a new invoice entry point; existing estimate entry points are unchanged.

**Invoice navigation component stories:** The user approved proceeding with navigation using the [Draft-list prototype](../prototype/prototype-screen-49-invoice-drafts.html), which places Invoices between Estimates and Jobs. The shared [WorkspaceNavigation](../packages/ui/src/layout/workspace-navigation/workspace-navigation.tsx) supports an Invoices destination using the existing authorized and available page inputs. The visible [Invoices story](http://127.0.0.1:6006/?path=/story/workspace-workspacenavigation--invoices) exercises the active link and keyboard navigation; denied and unavailable cases remain test-only. This is presentation, not authorization: routes must still enforce access.

Under Node 22, five navigation stories passed interaction, WCAG A/AA axe and horizontal-overflow checks at 1440, 768 and 320px (15 cases), including denied and unavailable Invoices and existing custom destinations and Estimates. Shared UI and web typechecks, targeted ESLint and `git diff --check` passed. At this stage the server authorization projection and application shell were unchanged. The user approved the component stories.

**Invoice navigation integration:** The [workspace shell](../apps/web/src/features/workspace/workspace-shell/workspace-shell.tsx) now supplies the workspace-bound invoice destination and marks the invoice routes active. The server [navigation projection](../apps/web/src/server/authorization/permissions.ts) includes Invoices only when workspace-scoped invoice read is authorized and the current workspace is the user's active default. Other workspace pages await this projection; the default-workspace lookup is skipped when invoice read is unavailable. The destination includes the current workspace ID, and the invoice route independently rejects a mismatched workspace and reauthorizes access. This prevents a navigation link on one workspace from silently opening another. It does not change the default-workspace invoice boundary.

Under Node 22, 159 targeted navigation, invoice, estimate and report page tests passed, including disabled permissions, role denial, explicit Office access, default/non-default and suspended workspaces, lookup failure and invoice-page binding. Three shell/navigation stories passed interactions, WCAG A/AA axe and overflow checks at 1440, 768 and 320px (nine cases). Shared UI and web typechecks, targeted ESLint and `git diff --check` passed. The story fixtures do not exercise production authentication. Invoice permissions remain disabled, so the link is not exposed to live users; no non-disposable migration ran. The user approved this integration; activation and migrations require separate approval.

**Conversion decisions:** The user chose at most one converted invoice per estimate number across its revisions. Converted Drafts start with a blank payment link; staff can enter an invoice link separately. Confirming the estimate review creates the Draft immediately and then opens it for editing, rather than waiting for Save Draft as in the earlier prototype. Deletion of a converted Draft and replacement of a voided converted invoice remain separate decisions, not authorization to release the conversion slot. Conversion must begin in the Invoices area and remains unimplemented.

The user approved this staged plan: update and review the conversion-review component stories first; then add gated storage and service support for verified snapshots, family uniqueness and safe retries; finally connect and test the Invoices flow, including concurrent confirmations and recovery. Each stage remains subject to review. Live activation and non-disposable migrations require separate approval.

**Customer association clarification:** The application is not live, so the user does not require legacy estimate customer IDs to be preserved. When an older Accepted estimate has no recorded customer ID but its linked Lead or Job currently has a customer, staff should be able to review the current customer association before confirming conversion. The frozen estimate snapshot does not verify that association. The conversion service must recheck the reviewed association and authorization at confirmation; the eventual integration must make the review explicit. This does not authorize automatically choosing an inaccessible or missing customer.

**Duplicate confirmation clarification:** When an estimate family has already been converted, report the duplicate rather than opening the existing Draft. A lost duplicate response must still be recoverable as that outcome without creating another Draft or exposing an unauthorized invoice.

**Conversion-review update (superseded):** The earlier standalone review described immediate Draft creation, the unchanged estimate and the blank payment link. Its confirmation used a host-supplied callback and mocked stories; it has since been replaced by the single-action intake.

Under Node 22, all 11 conversion-review stories passed interaction, WCAG A/AA axe and overflow checks at 1440, 768 and 320px (33 cases). Web typecheck, targeted ESLint and `git diff --check` passed. The [review story](http://127.0.0.1:6006/?path=/story/invoices-invoiceconversionreview--accepted-estimate) is visible; pending and error cases remain test-only. The user approved this component-story slice.

**Gated conversion storage and service:** [The conversion service](../packages/data/src/invoices/conversion.ts) reauthorizes the Accepted estimate, its current parent and customer, verifies the frozen snapshot and accepted decision, and binds confirmation to the reviewed versions, customer and snapshot hash. If the estimate's recorded customer is missing or differs from the current linked customer, review reports the association as unverified. The future UI must explicitly communicate that state before confirmation; missing, archived or inaccessible customers are not automatically chosen.

The created Draft copies frozen customer-facing details, line items and amounts without mutable catalog references, internal notes, an owner, dates, deposit or payment link. The estimate is unchanged. [Conversion storage](../packages/data/src/baseline-migrations/202611270005_invoice_conversions.ts) records estimate number, revision, version and snapshot hash, with a unique workspace/estimate-number reservation. Deleting a Draft does not release the reservation; the lifecycle of deletion and void remains a separate decision.

Actor-bound, exact-request receipts distinguish created, duplicate and cancelled outcomes, including lost responses and concurrent confirmations. A duplicate does not expose or open the first invoice. Cancellation is isolated between actors; completed submission IDs cannot be repurposed for ordinary Draft creation. Recovery requires current invoice-read access, not continued creation access. The ordinary Draft service also checks conversion receipts, so the conversion migration must be applied before deploying this version of that service, even when conversion itself is not exposed.

The worker's workspace deletion now lets workspace cascades remove Leads instead of deleting them first, because Accepted estimates reference their Leads. Disposable worker rehearsals verified deletion of a teammate and of a workspace containing converted estimates and receipts; conversion reservations survive teammate deletion and are removed with the workspace.

Under Node 22, the disposable fresh and upgrade baseline rehearsals passed conversion, idempotency, family uniqueness, stale and unavailable context, permission revocation, snapshot verification, duplicate and cancellation recovery, concurrent confirmations, rollback, runtime grants and deletion checks. Eight contract tests and nine existing HTTP/worker tests passed; four browser tests were not run in this backend-only slice. Data, contracts and web typechecks, targeted ESLint and `git diff --check` passed. No non-disposable migration ran, no permissions were activated, and no conversion HTTP or UI integration was added. This service slice awaits review.

The user approved proceeding from the gated conversion service to the next slice.

**Unverified customer review story (superseded):** The earlier standalone review required the host to supply whether the customer association was unverified, labeled the current linked customer and blocked confirmation when the flag was missing. The equivalent [single-action intake story](http://127.0.0.1:6006/?path=/story/invoices-documentintake--direct-conversion-unverified-customer) retains that warning.

Under Node 22, all 12 conversion review stories passed interaction, WCAG A/AA and horizontal-overflow checks at 1440, 768 and 320px (36 cases). Web typecheck, targeted ESLint and `git diff --check` passed. The user approved this story update.

**Gated conversion HTTP boundary:** Authenticated endpoints now expose estimate review, conversion confirmation and submission resolution through the existing default-workspace invoice boundary. Commands bind the signed-in actor, workspace and submission ID, validate strict request and response contracts, enforce same-origin writes and return private no-store responses. The service reauthorizes each operation; resolution requires invoice-read access even if creation access has been removed. Duplicate and cancelled outcomes do not expose an invoice ID. The Invoices page and estimate search are not yet connected, and invoice permissions remain disabled.

Under Node 22, the HTTP unit tests passed (12 tests), as did the disposable real-service HTTP rehearsal (10 tests; four browser tests skipped). The rehearsal covers concurrent confirmation, stale review, duplicate and cancelled outcomes, recovery after create permission loss, and authorization denial. Web typecheck, targeted ESLint and `git diff --check` passed. The user approved this HTTP boundary.

**Gated Accepted-estimate search:** A bounded search endpoint returns at most 50 active Accepted estimates, scoped to the signed-in user's estimate, parent and customer read permissions and invoice-creation access. Inaccessible parents and archived or missing customers are excluded before filtering and limiting; no total count is exposed. Displayed estimate names, numbers, revisions and totals come from verified frozen snapshots and accepted decisions. Invalid snapshot evidence fails explicitly, and selection still requires a fresh review and confirmation. Search is not yet connected to the Invoices page.

Under Node 22, the HTTP tests and disposable database rehearsal passed (24 tests; four browser tests skipped), including assigned-parent visibility, customer filtering, missing snapshot evidence, permission loss and the 50-result limit. Contracts, data and web typechecks, targeted ESLint and `git diff --check` passed. The user approved this search step.

**Conversion recovery:** The existing browser recovery store now accepts a strictly validated version-2 conversion command alongside unchanged version-1 Draft submissions, using the same actor/workspace/submission keys, collision rejection, exact-record removal and cross-tab refresh. The shared recovery panel retries or resolves conversions through their dedicated endpoints, reopens a created Draft, reports a duplicate without opening an invoice, and retains unresolved records when access or storage fails. The [duplicate recovery story](http://127.0.0.1:6006/?path=/story/invoices-invoiceintakeroute--conversion-duplicate-recovery) exercises the actual shared panel with mocked responses. Conversion confirmation is not yet wired to save a pending record; that remains part of page integration.

Under Node 22, eight recovery stories passed interactions, WCAG A/AA and overflow checks at 1440, 768 and 320px (24 cases), including ordinary Draft compatibility, actor isolation, exact-record protection, conversion retry, cancellation, duplicate and denied access. Twenty-one targeted contract and HTTP tests passed, as did web typecheck, targeted ESLint and `git diff --check`. The user approved this recovery step.

**Gated Invoices-flow conversion:** The canonical [InvoiceCreatePage](../apps/web/src/features/invoices/invoice-create-page/invoice-create-page.tsx) now connects Accepted-estimate search to the approved conversion review and confirms only the freshly reviewed server versions, customer and snapshot. The current-customer warning is shown when required. A conversion command is stored before it is sent; uncertain responses return to the shared recovery gate. Created and recovered Drafts reopen in the existing editor, while duplicates and cancellations are reported without opening an invoice. Presentation requires invoice creation, customer read and estimate read access; each endpoint independently reauthorizes. Existing Draft recovery remains available without creation access.

The [canonical conversion page story](http://127.0.0.1:6006/?path=/story/invoices-invoicecreatepage--convert-accepted-estimate) uses mocked API responses. Under Node 22, ten relevant page stories passed interactions, WCAG A/AA and overflow checks at 1440, 768 and 320px (30 cases), including existing direct creation, unverified customer, lost responses, duplicates, stale or invalid reviews, permission loss, storage failure and in-flight confirmation. The disposable real HTTP/browser rehearsal passed all 16 cases, including recovery after a lost response, reload, cross-tab notification and loss of creation permission. Targeted contract, page and HTTP tests, web typecheck, ESLint and `git diff --check` passed. No non-disposable migration ran and invoice permissions remain disabled. The user approved this integration.

**Superseded estimate-item import plan and prototype:** The user initially chose Accepted-only estimates, retaining invoice-wide tax and discount, and blocking reimported source items within the same invoice even after their removal. The block was scoped to the exact estimate revision and line position. Confirmation would have immediately saved to an existing Draft.

The [import prototype](../prototype/prototype-screen-50-invoice-estimate-items.html) used fictional data and browser-only state; nothing was persisted. The user subsequently rejected this extra workflow. It is superseded and is not approved for implementation.

**Simplified conversion direction:** The user chose to drop separate item import and create the Draft with one Convert action, followed by review. When the current customer association is unverified, show the current customer and warning beside that action; clicking it confirms both. The user approved a staged plan to update the prototype, then review canonical stories and integrate with the existing secure conversion and recovery services. Fresh verified details must be shown before conversion, and changed or inaccessible details must block it. Existing uniqueness, authorization and recovery safeguards remain.

The [updated invoice creation prototype](../prototype/prototype-screen-48-invoice-details.html) shows the selected estimate, current customer and applicable warning beside one Convert button; it then opens a simulated Draft for review. It uses fictional data and persists nothing. Under Node 22, both customer-association states, converted items and totals, blank payment link, existing direct creation, WCAG A/AA and overflow checks passed at 1440, 768, 414 and 320px. The user approved this prototype.

The canonical intake component's direct-conversion stories show the current customer and applicable warning beside the single Convert action. Changed selection details, invalid review data and denied access block the action; switching selection ignores late review responses, and pending conversion locks the controls. Seven new stories and four existing intake stories passed WCAG A/AA and overflow checks at exact widths of 1440, 768, 414 and 320px; Storybook interaction assertions passed at 1440, 768 and 414px, and pending controls were also checked at 320px. Web typecheck and targeted lint passed under Node 22. The user approved integration.

**Simplified conversion integration:** The gated [InvoiceCreatePage](../apps/web/src/features/invoices/invoice-create-page/invoice-create-page.tsx) now loads the authorized review immediately upon estimate selection and passes that exact review to the existing durable conversion flow. The [shared intake](../apps/web/src/features/documents/document-intake/document-intake.tsx) blocks conversion when the reviewed selection differs, cannot be loaded or is invalid. The intake stays locked while its own conversion is in flight; on completion or uncertainty the recovery gate refreshes before another start is possible. The obsolete standalone review and its stories have been removed, and existing intake stories use the canonical single-action UI.

Under Node 22, 33 component, page and integration stories passed their interactions; 11 integrated stories also passed WCAG A/AA and overflow checks at exact widths of 1440, 768, 414 and 320px. The disposable real HTTP/browser rehearsal passed 16 tests, including lost-response recovery across reload and tabs after creation permission is removed. Twenty-five contract, page and HTTP tests passed, as did web typecheck and targeted lint. Invoice permissions remain disabled, and no non-disposable migration ran. The user approved the integration.

The user chose to skip user-facing links between converted invoices and estimates. The internal conversion relationship and existing uniqueness and authorization safeguards remain unchanged.

The user wants complete invoicing, including sending and payment recording, before application activation and subsequent reporting. Draft list, creation, editing and conversion are already connected behind disabled permissions; issuance, sending and payment recording remain separate unfinished work. Any activation and non-disposable migrations still require separate approval.

For issuance, the user chose to allow issuing without email; a Draft may also be issued and sent in one action. Invoice numbers are assigned at issuance, not during Draft creation. Remaining payment and lifecycle rules still require review.

The user approved an issuance-and-sending prototype scope: review a saved Draft, issue without email or issue and queue an email in one action, and show separate queued, sent and failed delivery states. The [static prototype](../prototype/prototype-screen-51-invoice-issue-send.html) uses fictional data and browser-only state; no invoice or email is created. Its sample dates and number format do not establish date or numbering policies. Under Node 22, issue-only, send-and-issue, sending after issuance, missing/invalid email, all eight review states, WCAG A/AA and overflow checks passed at 1440, 768, 414 and 320px. The prototype awaits review before component stories.

The user requested the label “Save without emailing” and clarified that this action still issues the invoice, assigns its number and freezes customer-facing content. The prototype states those effects beside the action.

The user approved the updated issuance-and-sending prototype. The next step is canonical component stories; no issuance, sending, payment recording or activation has been implemented by the prototype.

**Delivery component story slice:** [InvoiceDeliveryReview](../apps/web/src/features/invoices/invoice-delivery-review/invoice-delivery-review.tsx) presents the approved actions and distinct email states. A host-supplied current-review flag, permissions, valid delivery email and connected callbacks gate the applicable actions; pending locks the controls. The component never claims that a callback means issuance or delivery succeeded. The host must authorize, validate and bind reviewed invoice data and implement durable outcomes; this story slice has no API or persistence.

Under Node 22, 15 mocked component stories passed interactions at 1440, 768 and 414px and WCAG A/AA and overflow checks at exact widths of 1440, 768, 414 and 320px (60 cases). Web typecheck and targeted ESLint passed. The user approved the component stories; invoice paper, page composition and live integration are later steps.

**Invoice paper component story slice:** The user approved a standalone customer-facing paper, then requested that its layout match the estimate preview and include company information and logo. [InvoicePaper](../apps/web/src/features/invoices/invoice-paper/invoice-paper.tsx) now shares the business header and item layout with the estimate paper, including contact details, logo, quantity and unit price. It uses a customer-facing field allowlist, shared amount calculations, date formatting and payment-link presentation. Draft amounts remain unavailable when inputs are invalid; issued mock amounts are checked for consistency rather than silently replaced. This presentation check is not authorization, issuance validation or a finalized issued-snapshot contract. No live invoice data, page, issuance or sending is connected.

Under Node 22, the invoice and estimate paper unit suites passed, along with web typecheck and targeted lint. Fourteen invoice-paper stories passed their applicable interaction assertions, WCAG A/AA and overflow checks at 1440, 768, 414 and 320px; 37 estimate-paper stories passed the same checks at 1440, 768 and 320px. Temporary multi-page browser print inspections showed Letter pages and repeating table headers, with no trailing blank page. The user approved the revised stories.

**Invoice review page story slice:** The user approved composing the paper and delivery controls into a review page before live integration. [InvoiceReviewPage](../apps/web/src/features/invoices/invoice-review-page/invoice-review-page.tsx) combines the canonical components, progress indicator and review guidance. It blocks delivery actions when the host marks review stale or the displayed paper has inconsistent amounts, an unsafe payment link or logo, or invalid nonempty dates. The host remains responsible for authorization, all issuance rules and version binding; loading, access loss and failures do not expose paper content. Stories use fictional data and mock callbacks; they do not issue or send invoices.

Under Node 22, 17 page stories passed their applicable interactions, WCAG A/AA and overflow checks at 1440, 768, 414 and 320px. Web typecheck, targeted lint and the invoice/estimate paper unit suites passed. A temporary browser print inspection confirmed the paper printed without the delivery controls or staff review guidance. The user approved the page stories.

**Issuance decisions:** The user chose the workspace-local date at issuance as the issue date, a required due date on or after the issue date, permission to issue zero-total invoices, and a separate sequential invoice number per workspace. A zero-total invoice is Issued with no payment required; no payment is recorded. Owner/Admin receive issuance permission by default; Office requires an explicit grant and Field is excluded. These decisions do not activate permissions, run a non-disposable migration or authorize real email. Delivery rules still need review.

Issuance completeness follows estimate sharing: business name, address, phone and valid business email; recipient name; service address when required by workspace settings; and at least one valid line item. Recipient email and a payment link are optional when issuing without email.

**Issuance storage and service stage:** The [issuance service](../packages/data/src/invoices/issuance.ts) reauthorizes under the workspace mutation lock, checks the customer/parent relationship, binds the confirmed version and reviewed customer paper, and captures the workspace-local issue date. It allocates a separate workspace sequence and stores the customer-facing snapshot and actor-bound retry receipt in one transaction. Invalid or altered snapshots are unavailable rather than reconstructed. Zero-total snapshots contain no payment record. The service excludes issued invoices from Draft reads, writes, listing and creation/conversion recovery; a conflicting recovery fails explicitly. Business logos are verified before issuance, retained when settings change, and read through invoice-authorized service methods. Saved business logos cannot be removed through the generic file store.

The [forward-only issuance migration](../packages/data/src/baseline-migrations/202611270006_invoice_issuance.ts) provisions counters, append-only snapshots/receipts and eligible default permissions. It preserves custom Office grants and does not add issuance authority for roles lacking invoice read. Runtime-role reprovisioning preserves append-only restrictions. Deploy the conversion migration and then this issuance migration before deploying the modified Draft service; otherwise its new issuance-table checks cannot run. Non-disposable migrations and invoice permission activation still require separate approval.

Verification under Node 22: fresh and upgraded disposable database rehearsals exercised numbering, rollback, concurrent issuance/update, retries, stale content and local dates, current permissions and tenant boundaries, immutable and zero-total snapshots, retained/review-bound logos, conversion recovery, account purge, and role reprovisioning. Focused issuance/authorization tests, affected package typechecks and targeted lint passed. No non-disposable migration ran.

At this stage there was no live issuance route, review-page integration or email. Staff paper reads project invoice-authorized logo URLs; page integration must update the invoice paper's logo-path validation. The reviewed-paper hash binds the original captured logo reference, not the projected URL. Durable delivery and payment recording remain later steps.

The user approved the issuance storage and service stage. The next stage is review-page integration; this does not authorize activation or non-disposable migrations.

**Review integration recovery prerequisite:** An ambiguous issuance request needs an authoritative resolution before the browser can discard its pending command. The issuance resolver uses the same workspace lock as issuance: it returns an actor-bound receipt if issuance won, or records an actor- and request-bound cancellation that fences a delayed request. Resolution requires current invoice-read authority, not issuance authority. Browser persistence and page integration remain unfinished; sending remains disconnected. The forward-only [cancellation migration](../packages/data/src/baseline-migrations/202611270007_invoice_issuance_cancellations.ts) must follow the conversion and issuance migrations before deploying code that queries its table. No non-disposable migration or permission activation is authorized.

Node 22 verification passed for fresh and upgraded disposable database rehearsals, including both lock orderings, retries, identity and request binding, permission changes, cancellation rollback, deletion cascades and runtime grants before and after reprovisioning. Contracts, data and web typechecks, targeted lint and the existing invoice HTTP boundary tests also passed.

The user approved this prerequisite. Authenticated, no-store endpoints now expose review, issuance, resolution, issued-paper and invoice-authorized logo reads. Commands bind the signed-in actor, default workspace and route invoice; reviewed logos additionally bind the reviewed version and hash. These endpoints remain behind disabled invoice permissions and are not connected to the page or email.

Node 22 verification passed 16 HTTP boundary tests and two targeted disposable HTTP/service rehearsals, including issuance, recovery after permission removal and worker-driven workspace purge. Web typecheck and targeted lint passed. The rehearsal uses fixture authentication, not production authentication.

The user approved the HTTP step. A separate [browser issuance recovery store](../apps/web/src/features/invoices/invoice-review-page/invoice-issuance-recovery.ts) reserves one pending command per user, workspace and invoice with an atomic IndexedDB insert. It validates stored identity and refuses to remove a changed record; cross-tab notifications and focus refresh support coordination. At that step it was not yet connected to a page or network request. Under Node 22, an isolated browser rehearsal against the existing Storybook server verified competing tabs, reload persistence, identity isolation, stale cleanup protection and cross-tab notification. Web typecheck and targeted lint passed.

The user approved browser recovery and its integration. The [live review route](../apps/web/src/features/invoices/invoice-review-page/invoice-review-route.tsx) now composes the approved review page, loads authoritative completeness issues and reviewed or issued paper, and records the pending command before issuance. It retains uncertain commands for resolution, including after reload and permission removal; pending issuances are discoverable from the Draft list. Logo display must succeed before issuance. A confirmed zero-total issuance shows “Issued — no payment required” without recording payment. Email remains explicitly unavailable. Draft Continue opens review only after a confirmed save, or for an unchanged saved Draft.

**Issued-invoice discovery blocker (service/API complete; live page still Draft-only):** Once an issuance is resolved and its recovery record removed, an issued invoice can be reopened by its review URL. The approved tabbed component/page is not enabled on the live page yet. Email, payment recording and reporting remain unfinished. Invoice permissions remain disabled, and no non-disposable migration has run.

Node 22 verification passed 107 invoice/estimate paper, HTTP and page tests; the disposable HTTP/browser rehearsal covered a lost issuance response, closed page, revoked issue permission, recovery and reload. Twelve live-component stories passed interaction, WCAG A/AA and overflow checks at 1440, 768 and 320px. Web typecheck, targeted lint and `git diff --check` passed. Browser tests used fixture authentication and the existing user-owned Storybook server.

**Tabbed invoice list prototype:** The user requested All, Drafts, Sent, Unpaid and Paid tabs and approved the [static prototype](../prototype/prototype-screen-52-invoice-list.html). It keeps email delivery separate from payment status: Sent and Unpaid can overlap, Unpaid includes overdue invoices, and a zero-total issued invoice requires no payment rather than being marked Paid. Sent represents confirmed provider acceptance, not queue acceptance or confirmed client receipt. Issued invoices not sent are visible in All and, when payment is due, Unpaid. This uses fictional data only; sending, payment recording and the issued list are not yet implemented. Under Node 22, tabs, keyboard navigation, search, filters, empty/loading/error/read-only/denied states, WCAG A/AA and overflow checks passed at 1440, 768, 414 and 320px.

**Tabbed list component stories:** The [canonical invoice list](../apps/web/src/features/invoices/invoice-draft-list/invoice-draft-list.tsx) now supports a controlled tabbed mode alongside its existing Draft-only mode. The [stories](../apps/web/src/features/invoices/invoice-draft-list/invoice-list.stories.tsx) use fictional, host-filtered and paginated results; they do not activate the new mode in the live page or implement delivery and payment. They cover each tab, overlapping statuses, overdue and zero-total invoices, keyboard navigation, search and filters, pagination, opening Draft versus issued rows, empty, loading, error, read-only and denied states.

Under Node 22, all 15 tabbed stories passed interaction, automated WCAG A/AA and page-overflow checks at 1440, 768 and 320px; web typecheck and targeted lint passed. The existing Draft-only story's interactions passed, but automated accessibility checks flagged its pre-existing “Open Draft” buttons because their accessible names omit “Draft.” This remains a separate existing issue; the new tabbed buttons passed. The user approved the tabbed component-story stage.

**Tabbed invoice list page stories:** The existing [list page host](../apps/web/src/features/invoices/invoice-draft-list-page/invoice-draft-list-page.tsx) now supports an opt-in tabbed mode, uses the shared invoice-list contract, requests the selected view and preserves the Draft-list behavior by default. [Page stories](../apps/web/src/features/invoices/invoice-draft-list-page/invoice-list-page.stories.tsx) exercise the canonical list through `InvoiceAppRoute` with mocked API responses. They cover draft and issued reopening, Sent/Unpaid overlap, server-backed search/filtering, empty view, read-only access, retries, authorization denial, malformed results and workspace binding. The live route does not select the new mode; the existing endpoint and service still provide Drafts only, so no issued-invoice listing is live.

The shared response contract rejects payment-status/amount inconsistencies, unauthorized fields and rows that do not match the selected view. Under Node 22, all ten new page stories passed interaction, WCAG A/AA and overflow checks at 1440, 768 and 320px. The focused contract tests, web typecheck, targeted lint and `git diff --check` passed. A separate rerun of the older Draft-only page stories still reports duplicate-text selectors and the previously noted accessible-name mismatch; these failures are in unchanged Draft-only story expectations. The user approved the page stories and authorized the issued-list service integration.

**Issued-invoice list service/API:** [readInvoiceList](../packages/data/src/invoices/list.ts) now provides an authorized, workspace-scoped view over Draft and issued invoices. It applies visibility and search filters before counting/pagination, verifies issued snapshots before projection, and restricts customer-name search to the same visible parent/customer relationship used for row details. The API uses this service only when a `view` query parameter is supplied; requests without it continue to use the existing Draft-list service. Issued invoices project payment status separately from durable email-delivery status. The Sent view includes invoices with at least one provider-accepted message; Paid remains empty until payment recording exists. The live page remains in Draft-only mode, and no non-disposable migration has run.

Under Node 22, the disposable `test:baseline-schema` rehearsal passed, including issued/zero-total/customer-search views and access denial. The real HTTP/database rehearsal passed 12 tests (6 browser-only cases skipped), verifying issued rows, view filters, cache headers and unchanged default Draft-list behavior. Data and web typechecks, 26 focused contract/HTTP unit tests, targeted ESLint and `git diff --check` passed. The six skipped cases are optional browser rehearsals; prior tabbed component/page story verification remains as recorded above.

**Invoice email delivery decisions:** The user chose no time-based expiry for the secure invoice page; voiding or staff revocation invalidates access, and due dates do not expire links. Reuse the estimate delivery worker's retry policy (up to five attempts with exponential backoff and one queued delivery per invoice) and allow a reviewed resend after either provider acceptance or terminal failure. Owner/Admin may send by default, Office requires an explicit grant, and Field remains excluded. These decisions do not enable permissions, activate delivery or authorize sending real customer email.

**Approved prototype refinement:** The [issue/send prototype](../prototype/prototype-screen-51-invoice-issue-send.html) now demonstrates a reviewed resend after provider acceptance, retry after failure, and link availability until void/revocation. It continues to distinguish provider acceptance from customer receipt and does not send or save anything. The user approved this refinement after prototype interaction and responsive checks passed at 1440, 768, 414 and 320px.

**Canonical delivery story refinement:** The [InvoiceDeliveryReview component](../apps/web/src/features/invoices/invoice-delivery-review/invoice-delivery-review.tsx) now offers “Send again” after provider acceptance and “Retry email” after terminal failure, while keeping queued sends locked and preserving permission/review checks. The [review page](../apps/web/src/features/invoices/invoice-review-page/invoice-review-page.tsx) explains the approved public-link lifetime only when delivery is available; the currently connected issue-only route does not claim that a public page exists. Component, page and route stories cover resend, retry, missing send permission and link-policy visibility.

Under Node 22, focused Storybook interactions passed for the changed component, page and route stories; the sent page reported zero accessibility violations and 35 passes, and the page had no horizontal overflow at 1440, 768, 414 and 320px. Web typecheck, targeted ESLint and editor diagnostics passed. The user approved this story refinement. No outbox, send API, worker, public route, permission grant or real email delivery has been implemented.

**Approved public invoice prototype and component stories:** [The prototype](../prototype/prototype-screen-53-public-invoice.html) follows the approved non-expiring-until-void/revocation link policy and uses fictional data. It presents frozen customer-facing invoice content, Unpaid/Overdue/Paid/No payment required states and an external payment option; overdue invoices remain payable, and paid/zero-total invoices have no payment action. Voided and revoked links share a generic unavailable state with no invoice content. The user approved the [PublicInvoiceView component](../apps/web/src/features/invoices/public-invoice-view/public-invoice-view.tsx) and [component stories](../apps/web/src/features/invoices/public-invoice-view/public-invoice-view.stories.tsx). The component composes the existing invoice paper and shared safe external-payment control, verifies status/total consistency, excludes staff-only fields, and marks the page noindex with no referrer.

Under Node 22, all 14 component interaction stories passed. Accessibility scans reported zero violations for Unpaid, Overdue, Paid, No payment required, Loading, Temporary error and Unavailable. The public view had no horizontal overflow at 1440, 768, 414 and 320px; four focused snapshot/status tests, web typecheck, targeted ESLint and `git diff --check` passed.

**Mocked public invoice page orchestration:** The user chose to build page orchestration and mocked API stories first, deferring persistent public-link tokens and the real public route/read endpoint to a later backend stage. The new [PublicInvoicePage component](../apps/web/src/features/invoices/public-invoice-page/public-invoice-page.tsx) loads a typed source through an injected loader, aborts stale work when the token changes or the page unmounts, and composes the approved `PublicInvoiceView` without duplicating markup. Its [page stories](../apps/web/src/features/invoices/public-invoice-page/public-invoice-page.stories.tsx) cover mocked Unpaid/Paid/zero-total responses, pending load, unavailable link and sanitized load failure. No real API request, token generation, public route, database migration or live data access was added; the page stories are ready for review.

Under Node 22, all six page interaction stories passed. Accessibility scans reported zero violations for all six states, and responsive overflow checks passed at 1440, 768, 414 and 320px. Web typecheck, targeted ESLint and `git diff --check` passed. The mock page orchestration and stories now await review before implementing the secure public-link backend.

**Secure public invoice links and route:** The invoice public-link migration stores token hashes and encrypted recoverable tokens without time-based expiry, seeds sharing disabled, and revokes broad admin table access until least-privilege grants are reapplied. Authorized create/revoke services preserve link versions; public reads rate-limit requests, lock and verify the workspace/link/immutable issuance snapshot, and return an allowlisted customer view with no-store privacy headers. The real `/i/[token]` page, JSON endpoint and token-bound logo endpoint use the approved public invoice component. Voiding is not implemented; any future void operation must call the transactional revocation helper.

Under Node 22, the disposable fresh/upgrade `test:baseline-schema` rehearsal passed, including invoice issuance/link lifecycle and role-grant checks. Focused public invoice tests passed (36 tests), and contracts, domain, data, web and admin typechecks passed. The first rehearsal exposed inherited admin `SELECT` on the new table; the migration now revokes it, and the rehearsal verifies both before and after the normal grants are applied. No non-disposable migration ran, sharing remains disabled, and no email delivery, payment recording, reporting or production activation was added. This backend slice awaits review.

**Invoice email delivery integration:** The [delivery service](../packages/data/src/invoices/delivery.ts) queues idempotent sends only for issued invoices, rechecks sender authorization and the frozen invoice before delivery, recovers the secure-link token from encrypted storage, and retries transient failures up to five times with backoff. Link revocation or permission loss prevents a queued message from being sent. The [worker](../apps/worker/src/invoice-emails.ts) renders the invoice email, attaches the inline brand logo and uses stable provider idempotency; provider errors and worker logs exclude recipient and token-bearing details. The new `invoices.send` grant defaults to Owner/Admin and requires an explicit Office grant. The [delivery API](../apps/web/src/app/api/invoices/%5BinvoiceId%5D/delivery/route.ts) exposes authorized status and queue requests. The [review route](../apps/web/src/features/invoices/invoice-review-page/invoice-review-route.tsx) now supports issuing without email, issue-and-queue, resend and retry; the invoice list now reflects delivered status and populates Sent. `INVOICE_EMAIL_ENABLED` is false in the example environment, and email delivery remains additionally gated by secure-link configuration, workspace sharing and provider configuration.

Under Node 22, 70 focused renderer, local Mailpit, staging transport, worker, contract and estimate-email regression tests passed. The 19 invoice HTTP-boundary tests passed, including authenticated workspace/actor binding, origin checks, malformed input, invalid invoice IDs and service error mapping. The disposable fresh/upgrade `test:baseline-schema` rehearsal passed, including idempotent queuing, explicit Office send access, authorization loss, token recovery, retry/backoff through the five-attempt limit, manual retry, link revocation, Sent filtering, migration grants and admin data isolation. Data, worker and web typechecks and targeted ESLint passed. The mocked IssueAndQueueEmail Storybook interaction passed through issuance and queued-state rendering. No real email was sent, no non-disposable migration ran, and production delivery remains disabled. The user approved this slice; payment recording and reporting had not started at that point.

**Invoice payment-recording prototype:** The user confirmed full-payment-only recording, with no processor integration; the payment date is the only captured field. Owner/Admin may record by default, Office requires an explicit payment-record grant, and Field is excluded. Correcting a record requires a reason and retains the original event in history; reversing a record changes SalesMora's payment status only and does not issue a refund. The new [payment-recording prototype](../prototype/prototype-screen-54-invoice-payment-recording.html) demonstrates unpaid/overdue/paid/zero-total, loading/unavailable and access states, plus recording and audited reversal interactions. At the user's request, the prototype omits the payment-access, correction-history and external-payment-link information cards. It uses fictional data and does not save, charge or refund anything. Browser interactions verified full-payment recording, required reversal reason/history, denied access, zero-total behavior, safe rendering of a reason containing markup, and no horizontal overflow at 1440, 768, 414 and 320px. The user approved this prototype.

**Invoice payment-recording component stories:** [InvoicePaymentRecording](../apps/web/src/features/invoices/invoice-payment-recording/invoice-payment-recording.tsx) is the canonical UI for the approved manual full-payment-only flow. Its 11 stories cover unpaid and overdue invoices, recording a full payment, paid and reversed history, zero-total invoices, read-only and pending states, action errors, loading and unavailable data. The zero-total state keeps the amount label as “Total” while showing that payment is not required. The host supplies permissions and action callbacks; this component does not authorize users or persist payments. No payment API, processor, refund behavior or payment persistence has been added.

Review refinement: removed the separate funds-received notice, date helper and full-balance disclaimer; the amount and “Amount to record” label now share one line. The submit action says “Record payment,” describing the manual record rather than a transaction confirmation.

Verification under Node 22: all 11 Storybook interaction stories passed after the refinement. The recording and zero-total states had no horizontal overflow at 1440, 768, 414 and 320px. Web typecheck, targeted ESLint and `git diff --check` passed. The user approved the component stories; payment persistence remains unstarted.

The user approved the component stories and chose a standalone page matching the approved prototype. [InvoicePaymentRecordingPage](../apps/web/src/features/invoices/invoice-payment-recording-page/invoice-payment-recording-page.tsx) composes the canonical payment-recording component without adding UI or duplicating its markup. Its [page stories](../apps/web/src/features/invoices/invoice-payment-recording-page/invoice-payment-recording-page.stories.tsx) verify that the standalone composition invokes its mocked action callbacks; they do not persist a payment. Application routing, payment APIs and persistence remain out of scope until page-story approval.

Verification under Node 22: both standalone page stories passed interactions and WCAG A/AA checks with zero violations. No horizontal overflow was found for both states at 1440, 768, 414 and 320px. After the “Record payment” label refinement, the component's full-payment recording story and the page's unpaid-invoice story passed again. Web typecheck, targeted ESLint and `git diff --check` passed. The user approved the page stories; live routing and payment persistence are the next separately implemented integration slice.

**Payment model/storage/service slice:** The user approved the updated standalone page stories after the submit label changed to “Record payment.” Added strict payment read/command contracts; the amount is always derived from the verified immutable issuance snapshot. The append-only `invoicePaymentEvents` table stores recorded and reasoned reversal events, event actor IDs (not actor-name snapshots), and effective payment dates. Reads resolve current workspace members and use “Former member” if the actor no longer belongs to the workspace. Mutations lock the issuance row, allow one active full payment, require reversals to reference the currently active record, and permit a new record after reversal. Draft and zero-total invoices cannot be recorded as paid.

The `invoices.paymentRecord` permission depends on invoice read, defaults to Owner/Admin, permits an explicit Office grant, and excludes Field. The event table grants only SELECT/INSERT to the web role; runtime group/worker roles and the admin app receive no access. This does not add invoice permissions to the server-owned enabled-permission surface or activate invoice routes.

Under Node 22, contract tests (3) and authorization tests (453) passed; contracts and data typechecks passed. The disposable fresh/upgrade `test:baseline-schema` rehearsal passed, covering payment recording/reversal, stale and concurrent writes, full-snapshot amounts, zero totals, role checks, permission migration/audit, append-only grants and admin isolation. Only disposable test databases were migrated. This records the model slice before the HTTP/page integration below.

**Payment recording HTTP and app integration:** Added the authenticated, origin-checked `GET`/`POST /api/invoices/[invoiceId]/payment` boundary, binding the submitted actor to the current session and using the issued snapshot hash for stale-write checks. A dedicated payment page route loads the current event history and composes the approved `InvoicePaymentRecordingPage`; it refreshes after success and after a conflict. The issued-invoice Unpaid view now shows “Record payment” only for unpaid/overdue rows when `invoices.paymentRecord` is authorized, in both table and responsive-card layouts. The current server-owned invoice permission activation gate remains unchanged.

The route/list Storybook stories use mocked API responses and cover recording, reversal, reload, unavailable access and the Unpaid-only permission-gated entry point. Under Node 22, the focused contract tests (3) and HTTP/service rehearsal (13 passed; 6 optional browser cases skipped), contracts/data/web typechecks, targeted ESLint, `git diff --check` and the Storybook production build passed. Browser smoke checks confirmed the mocked record and reversal flows and the responsive card action. The HTTP rehearsal used the package-local TS loader and a disposable local test database, which was dropped after the run. No non-disposable migration ran, invoice permissions remain inactive, and reporting remains the next separate slice.

**Invoice reporting component:** The approved reporting prototype excludes currently void invoices from invoiced totals and shows them separately; this is a current-survivor view, not a historical ledger. The user chose to require both report read and invoice read access, financial-report access for amounts, and report export access for CSV. The manually paid view uses invoice read rather than payment-recording permission. Invoice activation and non-disposable migrations remain separately gated.

**Invoice reporting access refinement:** The user chose to deny invoice reports when the Reports grant is assigned-only; workspace-wide Reports and invoice-read grants are required. The dedicated authorization resolver checks those grants independently of unrelated Lead and Job source access. It is preparatory and is not yet connected to a report endpoint. Aggregate amounts may exceed the per-invoice limit but must remain safe integers.

The canonical [invoice report workspace](../apps/web/src/features/reports/invoice-report-workspace/invoice-report-workspace.tsx) and its [stories](../apps/web/src/features/reports/invoice-report-workspace/invoice-report-workspace.stories.tsx) show fictional projections only. Under Node 22, the ten stories passed their interactions without horizontal page overflow at 1440, 768 and 320px. Four focused validation tests, web typecheck, targeted lint and `git diff --check` passed. Report page composition and live data, permissions and CSV integration remain unimplemented.

**Invoice reporting page:** The user approved the component stories. [InvoiceReportPage](../apps/web/src/features/reports/invoice-report-workspace/invoice-report-page.tsx) composes the same workspace inside the report page layout; its [stories](../apps/web/src/features/reports/invoice-report-workspace/invoice-report-page.stories.tsx) use fictional data and callbacks. Both page stories passed interaction and horizontal-overflow checks at 1440, 768 and 320px under Node 22; web typecheck and targeted lint also passed. At page review, routing, data, authorization and CSV were not yet connected.

**Invoice reporting integration:** The approved page is now connected through the [report reader](../packages/data/src/reports/invoice-read.ts), [report route](../apps/web/src/features/reports/invoice-report-workspace/invoice-report-read-page.tsx), and authenticated report and CSV endpoints. Invoiced results classify current voids separately by workspace-local issuance date; outstanding and overdue are current snapshots; manually paid uses active, non-reversed payment events by effective date. Frozen issuance snapshots are verified before values or evidence are used. Evidence is bounded and amounts remain withheld without `reports.financial.read`. CSV previews and downloads require `reports.export`, use the same report predicates and financial access, and use bounded formula-safe streaming with durable export audits. In keeping with the existing invoice API and detail pages, report access and export are restricted to the signed-in user's default workspace. Assigned-only Reports access is denied.

The report catalog opens the invoice report directly. Invoice permissions remain disabled in the server-owned activation gate; this integration does not authorize rollout or non-disposable migrations. The [mocked route stories](../apps/web/src/features/reports/invoice-report-workspace/invoice-report-read-page.stories.tsx) are available for review without live invoice access.

Integration verification under Node 22: 640 focused tests, web/data/contracts/domain typechecks and targeted ESLint passed. The disposable fresh/upgrade database rehearsal covered report authorization, local issuance dates including DST, payment and void changes, redaction, pagination, snapshot verification, summary and evidence CSV, export audits, and restricted web-role reads. Four mocked stories passed interaction, horizontal-overflow and automated WCAG A/AA axe checks at 1440, 768 and 320px; console checks filtered React `act(...)` warnings. No non-disposable migration ran.

Review refinement: the invoice evidence table no longer displays the explanatory context paragraph. The evidence heading and existing date controls remain; report calculations, permissions and CSV are unchanged. Three route stories passed interactions, overflow and automated WCAG A/AA axe checks at 1440, 768 and 320px under Node 22; console checks filtered React `act(...)` warnings. Web typecheck and targeted ESLint passed.

The user approved this refinement and requested main-app integration unless blocked. The application routes and navigation are connected. Wider rollout requires reviewing the historical identity non-reuse limitation, deploying migrations in order and coordinating older workspace-creation processes. Customer email and public links also require a separately reviewed environment and provider configuration; the current non-local sharing policy permits staging only. Reports navigation and permissions are currently development-only.

For local development, `INVOICE_APP_ENABLED=true` enables the implemented invoice permissions only in development with a loopback application origin; existing workspace role policies still apply. The switch defaults off and does not enable public sharing or email. With explicit user approval and local workspace-creation processes stopped, the twelve pending forward-only invoice and identity/budget migrations were applied to the local `salesmora` database. The local configuration enables the switch; no staging or production database was migrated. All existing local workspaces have owner invoice-read grants, and restricted web-role invoice reads and fingerprint isolation were verified.

Invoice public paths are excluded from Next request logging and configured with private/no-referrer headers, matching estimate links. A Node 22 development-server check verified unauthenticated route redirects and that test invoice tokens did not appear in the Next request log. The public API returned `private, no-store`; the development server overrode that header on the rendered public page with `no-cache, must-revalidate`. Public sharing remains disabled; verify an effective no-store policy and infrastructure log redaction before enabling it.

Local activation verification under Node 22: 165 focused permission, navigation, report-page and public-route configuration tests, web typecheck, targeted ESLint and `git diff --check` passed. A disposable-database signed-in browser journey passed creation, issuance, Mailpit delivery, public viewing, payment, financial-report access control, reversal and voiding. It used the restricted web and worker roles and confirmed neither can update immutable issuance records. No real customer messages were sent. The live invoice list now uses the full invoice view rather than the Draft-only default.

Lifecycle operations now coordinate through workspace locks rather than locking immutable issuance rows, which the restricted runtime roles cannot update. The fresh/upgrade baseline and concurrency rehearsals passed under Node 22.

The production-mode public page and API returned `private, no-store` in an isolated local check, but Next development mode overrides the page header to `no-cache, must-revalidate` and includes the token in the HTML. After reviewing that limitation, the user requested local sharing to be enabled. The local database flag and environment switches are enabled; email is restricted to local Mailpit and is not delivered to real clients. Run `pnpm worker:start` under Node 22 (default `WORKER_TASKS=all`) for local Estimate and invoice delivery. `WORKER_TASKS=invoice pnpm worker:start` is intentionally invoice-only and leaves Estimate email deliveries queued. Invoice-only mode requires the local worker database credentials and rejects non-local email delivery and production mode. Do not treat the production-mode check as authorization for staging or production rollout.

**Void prerequisite:** The invoice model has no void state or history, so it cannot produce the approved report's current-void population. The user chose to implement voiding first and approved permanent, reasoned voids for unpaid, overdue and zero-total issued invoices; a recorded payment must be reversed first. Owner/Admin may void, Office requires an explicit grant and Field is excluded. Voiding revokes the public link and prevents queued emails from being sent; sent email cannot be recalled. The [void prototype](../prototype/prototype-screen-56-invoice-void.html) uses fictional data and saves nothing. Its interaction and overflow checks passed at 1440 and 320px under Node 22. Void implementation and report integration remain unfinished.

The user approved the prototype. The canonical [void review component](../apps/web/src/features/invoices/invoice-void-review/invoice-void-review.tsx) and [stories](../apps/web/src/features/invoices/invoice-void-review/invoice-void-review.stories.tsx) show confirmation, eligibility and access states without performing a void. Five stories passed interaction and horizontal-overflow checks at 1440, 768 and 320px under Node 22; web typecheck, targeted lint and `git diff --check` passed. No page, void persistence or report integration is connected.

The user approved the void review stories. The standalone [void page](../apps/web/src/features/invoices/invoice-void-page/invoice-void-page.tsx) composes the same review component, and both [page stories](../apps/web/src/features/invoices/invoice-void-page/invoice-void-page.stories.tsx) passed interaction and horizontal-overflow checks at 1440, 768 and 320px under Node 22. Web typecheck and targeted lint passed. The page is not connected to a route or persistent void action.

The user approved the void page. Integration inspection found that the invoice list and public invoice did not reflect recorded payments; those projections needed reconciliation with void and payment state.

**Void integration:** The forward-only [void migration](../packages/data/src/baseline-migrations/202611280001_invoice_voids.ts) adds one reasoned, append-only record per issued invoice and an action-specific permission. The [void service](../packages/data/src/invoices/void.ts) reauthorizes under the workspace mutation lock, verifies the issued snapshot and rejects paid or already-void invoices. It revokes the customer link and fails queued delivery atomically. Payment recording, link creation and email queuing reject void invoices. The email worker and void mutations coordinate through the workspace lock: an in-flight send completes before voiding; a queued send cannot start after the void completes. Sent email cannot be recalled. The list, payment page and delivery controls reflect void state; the list and public invoice now also reflect recorded and reversed payments.

The authenticated [void endpoint](../apps/web/src/app/api/invoices/%5BinvoiceId%5D/void/route.ts) and [void route](../apps/web/src/features/invoices/invoice-void-page/invoice-void-route.tsx) compose the approved page. The route refreshes after actions and does not claim success until the current state is read. The permissions gate is unchanged: invoice access is not activated for live users. Only disposable test databases were migrated.

Under Node 22, the fresh/upgrade database rehearsal covered permissions, paid and zero-total eligibility, payment-versus-void and email-versus-void races, link revocation and regeneration denial, queued and sent email, and runtime grants. Focused HTTP, contract and authorization tests passed; web and data typechecks and targeted lint passed. The mocked void route story completed at 1440, 768 and 320px with no horizontal overflow or browser errors; this was not an accessibility audit. Report data, authorization, navigation and CSV remain unimplemented.

**Manual invoice-link publishing:** Publishing without email now issues the invoice, creates or reuses its secure customer link, and advances the review progress to Send. Authorized staff can copy the absolute customer URL or create a missing link for an already-issued invoice. Link paths are returned only to users with invoice-issue permission. The originally implemented public page only supported viewing and payment; that limitation is superseded by INV-07.

**Customer invoice response correction (prototype review):** The user clarified
that publishing without sending must enable acceptance and decline just like
estimates, not merely provide a customer link. They chose to hide customer
payment options on decline while retaining the outstanding invoice until staff
void it. Acceptance is not payment. The updated
[issue/send](../prototype/prototype-screen-51-invoice-issue-send.html),
[public invoice](../prototype/prototype-screen-53-public-invoice.html) and
[invoice list](../prototype/prototype-screen-52-invoice-list.html) prototypes show
both responses, confirmation, pending/failure states and separate response,
delivery and payment status. These prototypes persist nothing; the live
accept/decline workflow is not yet implemented. Prototype approval precedes
canonical component stories, page composition, persisted decision services and
HTTP integration. An upgrade migration and runtime-role grants must be verified
on a disposable database before requesting approval to migrate local data.

The user approved the response prototypes. The canonical
[InvoiceCustomerResponse](../apps/web/src/features/invoices/invoice-customer-response/invoice-customer-response.tsx)
component and its colocated stories implement the confirmed Accept/Decline
controls, optional decline reason, pending locks, retry feedback and recorded
response states. A completed callback does not imply a recorded response; the
host must provide the authoritative status. This is a component-story slice,
not public-page or backend integration. Existing optional payment-link behavior
is unchanged; no payment link is created by this work.

Under Node 22, all 14 customer-response stories passed their interaction
assertions, automated WCAG A/AA checks and horizontal-overflow checks at 1440,
768 and 320px (42 cases). Web TypeScript validation, targeted ESLint and
`git diff --check` passed. The stories await approval before public-page
composition and persisted response integration.

The user approved the customer-response component stories. The existing
[PublicInvoiceView](../apps/web/src/features/invoices/public-invoice-view/public-invoice-view.tsx)
now composes that same component when its host supplies a customer response.
Canonical page stories show acceptance without payment, decline without
voiding, hidden configured payment links, overdue declined invoices, invoices
without a payment link and response failures. Existing public-page hosts keep
their previous behavior until the persisted response integration is connected.
Public-page story approval is required before backend and route integration.

Under Node 22, all 23 public-invoice page stories (including the existing
payment, privacy and unavailable-state regressions) passed interactions,
automated WCAG A/AA checks and horizontal-overflow checks at 1440, 768 and
320px (69 cases). Fourteen focused public-invoice and invoice-paper tests,
web TypeScript validation, targeted ESLint and `git diff --check` passed.
The assembled page remains story-only for customer responses pending approval
and persistent integration.

The user subsequently approved public-page stories and persistent integration.
Customer response contracts, append-only storage, public submission and read
projection, the canonical public-page host, and staff review/list projections
are now connected. The fresh/upgrade baseline rehearsal passed under Node 22,
including exact retries, conflicting concurrent decisions, declined payment
redaction and unchanged invoice snapshots, payment events and reporting.
Remaining HTTP/browser, story and final type/lint validation is not yet complete;
the user requested stopping background services and validation jobs.

The local review initially regressed because the new read projection was deployed
before the local response-storage migration. With explicit user approval,
`pnpm db:migrate` applied the single pending
`202611290001_invoice_customer_responses.ts` migration. The affected issued-invoice
review was then verified in an authenticated browser under Node 22: delivery and
issued-paper reads returned 200, the page displayed "Invoice issued" and
"Awaiting response", and its draft-review 404 correctly selected issued-paper
loading. No invoice response or payment was recorded by this verification, and
the user's manually started server was not restarted.

Deployments must apply the response-storage migration before deploying these
read projections. Do not interpret a missing table as an Awaiting response;
existing issued invoices default to Awaiting only when the table exists and no
decision has been recorded.

#### Staff recording of customer invoice responses

The user clarified that staff must be able to record acceptance or decline
directly on the issued invoice details/review page, not only open the customer
page. The approved plan adds confirmed "Record acceptance" and "Record decline"
actions to the existing Customer response panel, with an optional decline
reason. Persist the staff actor and timestamp against the issued snapshot;
staff and public submissions compete for the same immutable response, and an
existing response cannot be overwritten. Acceptance is not payment; decline
hides customer payment destinations without voiding or clearing outstanding
balances. A separate `invoices.decide` permission is planned, with Owner/Admin
defaults and configurable Office access.

The existing staff issue/send prototype now previews these actions, recorded
staff identity/reason, read-only permission, pending locks, save failure and a
customer response winning a concurrent submission. This step persists nothing;
prototype approval precedes canonical stories and staff API integration.
Under Node 22, staff-response prototype interactions, permission states, pending
locks, save failure/retry guidance, concurrent-response handling, automated
WCAG A/AA checks and horizontal-overflow checks passed at 1440, 768 and 320px.
The prototype is open for review; no background application service was started.

The user directed reuse of the existing invoice customer-response component
instead of creating another component. `InvoiceCustomerResponse` now supports
staff wording while sharing its existing confirmation, reason, pending and
recorded-state behavior. The issued invoice page replaces its passive response
markup with this same canonical component; action availability and persistence
remain host-owned. Existing customer wording is unchanged. Staff component
stories and the assembled staff-page story use the same UI, not a separate
preview implementation.

Under Node 22, 20 shared response/staff-page stories passed interactions,
automated WCAG A/AA and horizontal-overflow checks at 1440, 768 and 320px
(60 cases). Web TypeScript, targeted ESLint and whitespace checks passed.
The staff write API, actor storage and `invoices.decide` permission migration
are not yet connected; the live staff panel remains read-only pending approval
of these shared stories.

The user approved connecting the live staff actions. The authenticated response
endpoint and existing invoice review route now use the shared component, with
snapshot-bound decisions, staff attribution and one immutable response shared
with the customer link. A forward migration adds staff provenance and
`invoices.decide` grants for Owner/Admin; Office can be delegated this permission
through the existing permissions page. Applying this migration locally still
requires separate approval. No application services were restarted.

During integration, an incorrectly nested route handler caused a runtime
ReferenceError. Its scope is corrected and the web typecheck passes. The running
development server subsequently retained the old data-module exports, confirmed
by its development log (`readInvoiceCustomerDecision is not a function`).
Restarting that user-managed server is required after activation; live-page
verification and remaining migration/HTTP/story checks are not yet complete.

The user approved applying the staff-response migration locally after checks.
Fresh and upgraded disposable-database rehearsals passed, including immutable
staff/customer races, exact retries, denied permissions, actor binding,
declined payment redaction, runtime grants and unchanged financial evidence.
The enabled real staff HTTP and public HTTP/browser response tests passed.
All 506 focused contract, authorization and HTTP boundary tests passed, as did
contracts/data/web typechecks, targeted ESLint and whitespace validation.
Both live staff action stories passed interactions, automated WCAG A/AA and
layout checks at 1440, 768 and 320px (six cases).

The broader route-story sweep exposed an existing `LogoLoaded` fixture failure:
its review-logo request returns 404 and leaves issuance disabled. That unrelated
fixture was not changed; the complete route-story sweep is not claimed to pass.

`pnpm db:migrate` applied the approved staff-response migration locally.
Authenticated verification of the affected invoice now confirms "Invoice
issued", enabled "Record acceptance" and "Record decline" controls, and no
runtime errors. The previous read-only message was caused by the missing
`invoices.decide` grants. No invoice response, payment or email was recorded
during verification, and no application service was restarted by the agent.

#### Invoice actions menu and dedicated print preview

The user approved cloning the estimate's existing three-dot menu and print
preview directly, without another prototype: "yes, no need to create prototypes,
just clone the functionality and let me review when you're done".

Saved invoice Details and Review now reuse `EstimateActionsMenu`, with Preview
in the upper-right menu. Unsaved/new invoices do not offer Preview; saved Drafts
disable it for unsaved changes, conflicts and unresolved saves. Issued Review
moves "Void invoice" into that menu, preserving its server-derived permission,
pending lock and existing reason/confirmation workflow.

The authenticated invoice preview route composes the canonical `InvoicePaper`,
with estimate-matching Back and browser Print controls. It displays either the
saved Draft, including incomplete Drafts, or the verified immutable issued
snapshot. Preview does not issue, publish, send, respond to, pay or void an
invoice. The paper projection excludes internal notes and catalog identities.
Draft logos use an invoice-authorized endpoint; invoice-only readers do not
need estimate or business-settings permissions. Application chrome, staff
controls and preview navigation are hidden when printing.

Under Node 22, all 12 focused contract/server-page tests passed, as did
contracts/data/web typechecks, targeted ESLint and whitespace checks. Fresh and
upgraded disposable-database rehearsals passed, covering saved/incomplete Draft
previews, immutable issued content, corrupt snapshot rejection, invoice-only
logo access, denied/revoked/cross-workspace access and the existing issuance
workflow. All 13 new preview/menu stories passed interactions, automated
WCAG A/AA and horizontal-overflow checks at 1440, 768 and 320px (39 cases).
Print-media checks confirmed that issued paper remains visible while Back and
Print controls are hidden.

Live verification of the affected issued invoice confirmed the three-dot menu,
dedicated Preview, browser Print invocation, Letter-format PDF generated only
in memory, return to Review, and the existing Void confirmation/cancel flow.
No invoice writes, customer responses, payments, emails or voids were submitted.
No editable saved Draft was available in the sampled workspace for a live
edit/unsaved check; those cases passed through the canonical mocked-API stories
and disposable-database rehearsal. User-managed application services were not
started or restarted.

#### Customer invoice payment-first presentation

The user requested removing acceptance/decline controls and all response-related
copy from the customer invoice page, while leaving staff response controls
unchanged. The public page no longer composes response controls or submits
decisions. Existing response storage, staff workflows and server-side payment
eligibility remain unchanged.

Payment status and the configured payment link now appear above the invoice
paper at every screen size, not in a desktop sidebar. The user also requested
removing the link-lifetime explanation, recorded-payment disclaimer and
customer-facing-information footer; those paragraphs are removed. Print output
continues to show the invoice paper without the screen-only payment panel.

Canonical public-page stories now cover the payment-only presentation,
previously recorded response states without response copy, and payment-panel
placement above the paper. The real HTTP/browser rehearsal checks the same
read-only page rather than submitting a decision through removed controls.
Live checks of the supplied customer invoice passed at 1440, 768 and 320px:
payment above paper, configured payment link present, no response controls or
supporting text, no horizontal overflow and no invoice writes.

All seven focused public-loader/paper tests and the web typecheck passed under
Node 22. All 24 public-page/view stories passed interactions, automated WCAG
A/AA and layout checks at three widths (72 cases). Targeted ESLint reported no
errors and one existing unused fixture-destructuring warning. The supplied live
invoice also confirms all three requested informational paragraphs are absent
and its payment link is still visible. The adjusted real HTTP/browser rehearsal
was not rerun for this presentation-only change.

#### Regression and logo-fixture correction

The user approved the customer presentation and requested regression before
staging. The standalone LogoLoaded story failed because native image requests
bypass mocked `fetch`; the browser test's image interception had masked that
failure. Storybook now serves the existing branding PNG for the exact fictional
review-logo route and emits the same asset in static builds. The unavailable-logo
story uses a different fictional invoice, so it still exercises a genuine load
failure. The loaded story requires a decoded image and enabled issuance without
performing writes; the browser runner no longer supplies the image itself and
rejects Storybook interaction/JavaScript errors.

Regression also corrected stale test assumptions: customer-parent Financial
filters, shared invoice counts/numbering, JSON settings restoration, current
issuance copy and supporting HTTP routes, linked-record labels and dialog
transitions. The native-HTTP recovery story preserves pending issuance across
reopening instead of clearing the real rehearsal invoice's IndexedDB record.
Signed-in tests reset only their test database's signup-rate-limit fixtures,
following the estimate suites. The selected-invoice browser test checks the
actual streamed UI and completed persisted evidence rather than asking
Chromium's debugging protocol to retrieve an unavailable SSE response body.
API-level stream/schema and revoked-history assertions remain.

Verified under Node 22:

- 2,199 selected invoice, estimate, report, authorization, email and assistant
  unit tests passed across 150 files. Three cases were skipped, including the
  known unrelated workflow-prompt snapshot test; this is not an all-green
  repository-suite claim.
- All 21 enabled invoice HTTP/service/browser integration cases passed,
  including uncertain creation/issuance recovery and payment-only public reads.
  The separate two-test issuance recovery/browser suite also passed.
- All 345 selected canonical story interaction, WCAG A/AA and horizontal-overflow
  cases passed at 1440, 768 and 320px. This includes invoice creation/conversion,
  materials, review/logo, staff responses, preview, public payment, reporting,
  assistant proposals, payment/void pages and shared estimate intake.
- Static Storybook built successfully. All six built LogoLoaded/LogoUnavailable
  cases passed at the three widths without test-only image interception.
- All five signed-in browser journeys passed together: confirmed Draft
  creation/editing, Accepted-estimate conversion, selected-invoice evidence and
  access revocation, confirmed issuance/send/payment/reversal/void proposals,
  and the customer lifecycle. The latter includes saved-Draft and issued
  preview/Back, dirty-Draft preview prevention, Print invocation/media,
  payment-above-paper at all widths, Mailpit email, reporting and voided-link
  denial. These use fictional accounts, a disposable fresh-baseline database and
  a temporary port-3002 server, not the user-managed app.
- The report assistant rehearsal passed 12 database groups; persisted report
  evidence passed 19 database/runtime groups, both with fixtures rolled back.
  Fresh/upgrade baseline and invoice service rehearsals passed.
- Contracts, domain, data, agent, web and worker typechecks passed. The final
  canonical web typecheck passed after removing two corrupt generated dev-type
  cache files; no source-type workaround was required. Targeted ESLint and
  whitespace checks passed.

The configured shared local test database has an old/unknown migration ledger
and lacks current report columns. It was not rebuilt or modified to force the
tests through: signed-in and report rehearsals used fresh disposable databases,
which were dropped afterward. The user-managed app and Storybook were not
started or restarted. Email remained local to Mailpit; no real client email
was sent during that local regression run. The separate staging release and
its limits are recorded below and in the [staging guide](railway-staging.md).

### Railway staging deployment — December 2, 2026

The workflow snapshot mismatch was corrected in
`packages/agent/src/__snapshots__/openai-model.test.ts.snap`; 119
adapter/workflow tests passed. The frozen staging source built and deployed
successfully. Web deployment `f4f79a37-32ff-4d38-b5f9-1ff43702e382` and worker
deployment `5d4312af-84d7-4756-9aa8-6706a7c1a986` both reached SUCCESS. The
web build uses a 4 GiB Node heap only during image compilation; the production
runtime is unchanged.

The staging migration ledger contains all 25 expected migration files, with no
missing or unknown entries; web pre-deploy reported `Migrations complete
(deployment)`. No database reset or rollback was used. Invoice and reports
server gates and invoice sharing/email runtime gates are enabled in staging
only. The shared `invoice.sharing.enabled` flag is enabled with
`defaultEnabled=false`; invoice grants cover Owner/Admin, not Field. The worker
is ready in retention-only mode.

HTTPS smoke checks passed for `/api/health` and `/login`; health is `no-store`.
Unauthenticated `/reports` redirects to login. A synthetic nonexistent public
invoice API token returns 404; the public invoice page shell itself returns
200 while client-side data loads. No real invoice/customer flow or invoice
email was exercised, and no production deployment occurred. See the
[Railway staging deployment record](railway-staging.md) for the source digest,
backup/restore evidence and limitations.
