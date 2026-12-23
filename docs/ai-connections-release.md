# AI Connections release checklist

Use the [progress tracker](ai-connections-progress.md) for sign-off. Keep public access off during local review. These checks use a synthetic workspace and disposable PostgreSQL databases. Never point the rehearsals at a shared server.

## Local verification

Run from the repository root with Node 22, pnpm, OpenSSL, Chrome, Codex and the local web database role. The scripts require a local `TEST_DATABASE_URL` ending in `_test` and `DB_WEB_PASSWORD`. They create separate databases and remove them after testing.

```sh
pnpm --filter @salesmora/data test:ai-connections:storage
pnpm --filter @salesmora/data test:ai-connections:baseline
pnpm --filter @salesmora/data test:ai-connections:codex
SALESMORA_TEST_SERVER=1 SALESMORA_E2E_DIST_DIR=.next-e2e-ai-release AI_CONNECTIONS_MCP_ENABLED=false AI_CONNECTIONS_OAUTH_ENABLED=false pnpm --filter @salesmora/web build
pnpm --filter @salesmora/data test:ai-connections:browser
```

The [browser rehearsal](../apps/web/src/server/ai-connections/release.rehearsal.ts) starts the compiled web application behind a local HTTPS proxy. Chrome intercepts external callbacks. Only the child process enables the routes. The test checks for planted credentials and account data in application output, then restarts with both switches disabled. Installed Codex uses a separate temporary profile and a local test adapter.

## Before enabling a hosted environment

The existing temporary service `ai-connections-verify-1217` is approved to keep both AI Connections flags enabled for synthetic testing throughout the project. It uses the isolated `ai-connections-db-1217` database. The staged rollout and cleanup steps below apply to new environments and end-of-project cleanup as appropriate. Production rollout requires separate approval.

1. Obtain approval for a dedicated staging environment and synthetic data. Confirm backups and review pending migrations. Apply the repository's forward-only database migrations with the migration role before deploying the management page. Verify the three AI connection migrations from December 16 and web runtime grants. Keep the migration role out of the running app.
2. Set `BETTER_AUTH_URL` to the canonical HTTPS origin, with no path or credentials. Preserve its Host header at the proxy. Keep `BETTER_AUTH_SECRET` stable across instances. Leave both AI switches off during the initial rollout.
3. Confirm the proxy, application monitoring and error reporting omit request and response bodies, query strings, authorization headers, cookies and redirect destinations. In the approved isolated service, send a rejected authorization request with dummy query values and a rejected token POST with distinct dummy header and form values. Correlate the edge events by `X-Railway-Request-Id` or route, time and status. Inspect the full events, including `path`, and scan application output and error reporting for the same time window. An absent application request line is expected for redacted routes. Verify the dummy values are absent before using live client credentials. Record only route names, status codes, request IDs and approved error codes. [Railway logging](https://docs.railway.com/observability/logs) · [RailQL HTTP fields](https://docs.railway.com/observability/railql/data-sources)
4. Use the [approved pilot benchmark](ai-connections-progress.md#6--release-checks--platform-sign-off-pending) to plan the first cohort. The installed OAuth provider allows 5 registration requests, 30 authorization requests and 20 token requests per 60 seconds. Each path shares one database-backed counter across all workspaces. The isolated token probe already confirmed HTTP 429 on request 21 and a numeric `Retry-After`. Keep both flags off pending separate rollout approval and retain the current limits and client IP settings. After approval, onboard two devices at a time. Count registration attempts, authorizations and login continuations, and token exchanges and renewals, including retries. Review the busiest 60 seconds by route and status before expanding. Include requests still counted from preceding traffic and use provider counts where available for login continuations that the public edge cannot see. If repeated HTTP 429 responses interfere with setup or renewal, use the observed demand to size a proposed limit increase. Before considering `X-Real-IP`, verify ingress replaces caller-supplied values and address direct private-network access. Registration and login continuation rebuild requests with selected headers and also need review before a per-IP change. [Better Auth rate limiting](https://better-auth.com/docs/concepts/rate-limit) · [Railway ingress headers](https://docs.railway.com/networking/public-networking/specs-and-limits)
5. Enable `AI_CONNECTIONS_OAUTH_ENABLED` only in the approved staging service. Check discovery, key retrieval and consent. The setup URL and tools stay unavailable until `AI_CONNECTIONS_MCP_ENABLED` is also true. Restart all instances after changing flags.
6. Test the current staging URL in each real client. Use AI Connections to enable the test member and copy the setup URL. Confirm the correct app and account on consent. Verify the Codex local confirmation. Search for a synthetic lead, edit one field, check the change in SalesMora and open the CSV handoff. Confirm the browser requires current web permissions. Verify a Field user cannot access another member's lead.
7. Verify two devices for the same member and app share one slot. Test an idle client after 15 minutes, a permission change, removal, disconnect and denied refresh. Confirm Starter is blocked, Standard stops at two and a downgrade disconnects everyone. Review [query measurements](ai-connections-compatibility.md) and monitor errors without logging customer data.
8. Disconnect test grants, remove temporary staging resources and record results. Obtain separate release approval before production.

## Production availability

AI Connections is available in production for all eligible workspaces. Workspace owners and admins enable individual members on the [AI Connections page](https://salesmora.ai/ai-connections). Each enabled member authorizes their own connection in Claude, ChatGPT, or Codex. The Standard plan allows two connections per workspace, Premium has no workspace connection cap, and Starter does not include AI Connections.

Production onboarding is self-service. The earlier staging benchmark remains useful for monitoring registration, authorization, and token traffic against the shared limits. Review sustained HTTP 429 responses before proposing changes to the existing limits or ingress configuration. Record release evidence in the [progress tracker](ai-connections-progress.md#production-promotion-preflight).

## Phase 7 Intake Review verification

After private code upload is approved, deploy the scoped change to `ai-connections-verify-1217` using `ai-connections-db-1217`. Keep OAuth, MCP, the shared limits and ingress settings in place. Use synthetic data and obtain separate approval for fixture edits.

1. Check that consent describes Intake Review for an eligible member. With an authorized token, compare `list_pending_intake` and `get_pending_intake` to the signed-in queue. Check ordering, pagination, review flags, allowed fields and the signed-in links. Confirm source evidence and contact details stay in SalesMora.
2. Verify default and custom `intake.read` grants, direct denial without permission, and denial for a known item from another workspace. Confirm a resolved item leaves the pending list and cannot be read by the pending detail tool. Check that intake decisions remain in the signed-in workflow.
3. Record the hosted evidence in the Phase 7 tracker before marking Intake Review verified. Reuse the completed Phase 6 evidence for existing connection behavior.

## Phase 7 Customers verification

After private code upload is approved, deploy the scoped change to `ai-connections-verify-1217` using `ai-connections-db-1217`. Keep OAuth, MCP, the shared limits and ingress settings in place. Obtain separate approval for any synthetic fixture edits.

1. Check the Customers disclosure at consent and the read-only `search_customers` tool. Use authorized synthetic records with duplicate names, a business name, distinct customer numbers, and enough matches to check paging. Open a returned link in a signed-in browser and check the corresponding record.
2. Verify exact customer-number matching, archive exclusion, and isolation with a similar record in a second workspace. Search for known fixture contact details that occur only in private fields and confirm they produce no matches. Confirm the response contains only the approved summary fields and a signed-in link.
3. Verify the default directory roles, a workspace policy without directory access, and a Field member with assigned-work customer access only. Check a direct tool call after current directory permission has been removed. Record results in the [Phase 7 tracker](ai-connections-progress.md#7--expansion).

## Phase 7 Estimates verification

After private code upload is approved, deploy the scoped change to `ai-connections-verify-1217` using `ai-connections-db-1217`. Keep OAuth, MCP, the shared limits and ingress settings in place. Obtain separate approval for any synthetic fixture edits.

1. Check the Estimates disclosure at consent and the read-only `get_estimate_status` tool. Compare a known estimate's current revision, effective status, USD total and valid-through date with signed-in SalesMora. Include a revision family, a currently valid estimate and a sent or published estimate whose valid-through date has passed in the workspace timezone. Open the returned signed-in link.
2. Check that archived, superseded and cross-workspace records are unavailable through the lookup. Confirm the response excludes recipient details, line items, sharing links and revision history.
3. Verify workspace and assigned-job grants, including both primary owner and job team access. After reassignment, verify the previously authorized member loses access. Exercise overlap between a signed scope and a narrower current scope. Record results in the [Phase 7 tracker](ai-connections-progress.md#7--expansion).

## Phase 7 Invoices verification

Obtain approval to upload the scoped change, enable `INVOICE_APP_ENABLED` on `ai-connections-verify-1217`, and edit synthetic fixtures in `ai-connections-db-1217`. Keep OAuth, MCP, the shared limits and ingress settings in place. Use signed-in invoice operations and synthetic data for issuance, payment records and reversal.

1. Check the Invoices consent disclosure and the read-only `get_invoice_status` tool for an exact issued `INV-` number. Compare payment status, issued total, outstanding amount and due date with signed-in SalesMora. Check due today, overdue, paid, reversed, void and zero-total cases. Confirm the link requires sign-in and opens the matching invoice.
2. Check the default Owner and Admin access, a custom Office grant and Field denial. Verify that a signed grant cannot override missing current permission, that invoice IDs and Drafts are unavailable through the tool, and that identical invoice numbers stay scoped to their authorized workspaces. Check the signed-in primary workspace restriction for a member of both workspaces.
3. Confirm the response omits recipient details, line items, payment history, payment or public links and payment actions. Record the hosted evidence in the [Phase 7 tracker](ai-connections-progress.md#7--expansion).

## Phase 7 Jobs verification

Obtain approval for the scoped private-code upload to `ai-connections-verify-1217`. Use a snapshot based on verified deployment `8fb5ad27` with the Jobs changes overlaid. Use only `ai-connections-db-1217` and retain OAuth, MCP, `INVOICE_APP_ENABLED`, shared limits and ingress settings. Reuse applicable synthetic jobs from Estimates verification and obtain separate approval for any Jobs fixture edits.

1. Check workspace and assigned Jobs disclosures at consent. Call the read-only `get_job_status` tool with exact `J-` numbers and compare results with signed-in Jobs for open, completed and canceled records. Include a number over four digits. Check the response contains only the displayed number, status and link. Verify the link requires sign-in and opens the corresponding job in its workspace.
2. Verify Owner, Admin and Office workspace scope and Field access through both primary ownership and current job team membership. Check an unrelated job and access after assignment or permission removal. Exercise both directions of signed and current scope overlap with a custom policy.
3. Verify identical job numbers in different workspaces return only the connected workspace's record and a known number available only in the other workspace is unavailable. Check that arbitrary IDs, partial numbers and workspace overrides fail. Record the hosted evidence in the [Phase 7 tracker](ai-connections-progress.md#7--expansion).

## Phase 7 Calendar verification

Obtain approval for the scoped private-code upload to `ai-connections-verify-1217`. Overlay the Calendar changes on the verified Jobs snapshot for deployment `3a67d3cd`. Use only `ai-connections-db-1217` and retain OAuth, MCP, `INVOICE_APP_ENABLED`, shared limits and ingress settings. Obtain separate approval for any Calendar fixture edits.

1. Check the personal Calendar disclosure for both Calendar scopes and discover `list_my_job_visits_today` with both signed read grants. Verify the tool takes no arguments. Compare its results with the assigned Job portion of signed-in Calendar for the workspace's date and timezone, including a case when the UTC date differs. Check ordering, nullable arrival windows, shared visits, the 10-visit limit and the sign-in requirement for both visit and overflow links.
2. Verify that only active Job visits where the member is primary owner or a current teammate contribute results. Include an unassigned visit in the same workspace, a similar visit in another workspace, and unscheduled, ended, closed and Work Order-only examples. Remove assignment or either current read permission and check the previous signed grant cannot retain access.
3. Verify the tool returns only the approved schedule fields and links. Record the hosted evidence in the [Phase 7 tracker](ai-connections-progress.md#7--expansion).

## Phase 7 Work Orders verification

Obtain approval for the scoped private-code upload to `ai-connections-verify-1217`. Overlay the Work Orders changes on the verified Calendar snapshot for deployment `c0403007`. Use only `ai-connections-db-1217` and retain OAuth, MCP, `INVOICE_APP_ENABLED`, shared limits and ingress settings. Obtain separate approval for any fixture edits.

1. Check the Work Orders disclosures at consent and the read-only `get_work_order_status` tool. Compare exact `WO-` number lookup with the signed-in Work Orders list for Issued, In Progress, Completed and Canceled records. Include a number over four digits. Verify the link requires sign-in and opens the matching work order. Reject Drafts, archived records, partial numbers, UUIDs and workspace overrides. Confirm the response includes only the number, status and link.
2. Verify workspace access for Owner, Admin and Office, and assigned access for Field. Check primary work-order assignee, work-order crew, parent Job owner and parent Job team separately. Remove the parent Job read permission and check that only direct work-order assignments retain access. Check denial after removing an assignment or Work Orders read permission, and test both directions of signed and current scope overlap.
3. Confirm identical numbers stay scoped to the connected workspace and an other-workspace-only number is unavailable. Record the hosted evidence in the [Phase 7 tracker](ai-connections-progress.md#7--expansion).

## Phase 7 Materials verification

Obtain approval for the scoped private-code upload to `ai-connections-verify-1217`. Overlay only the Materials runtime changes on the verified snapshot for deployment `35313001-7d75-4154-a955-ed587181587a`. Use only `ai-connections-db-1217`. Retain OAuth, MCP, `INVOICE_APP_ENABLED`, shared limits and ingress settings. Obtain separate approval for fixture edits, including rollback-only edits. Reuse the completed Phase 6 and Work Orders evidence.

1. Check the Materials consent disclosure and read-only discovery of `get_material_by_sku`. Compare the name, stored SKU and unit with the signed-in catalog or picker. Check full case-insensitive matching, surrounding whitespace and literal wildcard characters. Reject blank and overlong inputs and workspace overrides. Verify that a partial SKU without an exact match is unavailable and that SKU-less items, archived items, proposals and rejected items stay outside the tool's results. Confirm the response contains only the three approved fields.
2. Verify Owner, Admin, Office and Field access where current policy allows it. Check that both discovery and direct invocation require the signed grant and that policy removal prevents reads under an existing signed grant. Use identical SKUs across two workspaces and a known SKU unique to the other workspace to verify isolation. Record the hosted evidence in the [Phase 7 tracker](ai-connections-progress.md#7--expansion).

## Phase 7 Workflows verification

Obtain approval for the scoped private-code upload to `ai-connections-verify-1217`. Overlay only the Workflows runtime changes on the verified snapshot for deployment `8f9eaf9d-117e-4b12-9590-d8698f3824ae`. Use only `ai-connections-db-1217`. Retain OAuth, MCP, `INVOICE_APP_ENABLED`, shared limits and ingress settings. Obtain separate approval for fixture edits, including rollback-only edits. Reuse existing release evidence for shared connection behavior.

1. Check the Workflows consent disclosure and read-only discovery of `list_paused_workflows`. Compare with paused entries in the signed-in Workflows list. Check an empty result, duplicate names, stable ordering, the 10-name cap, the overflow flag, and the exclusion of active, deleted and other-workspace workflows. Verify that workspace overrides and other arguments are rejected. Confirm the result contains only workflow names, the overflow flag and the link. Check that the link requires sign-in, opens the Workflows list for the connected workspace and enforces current read permission.
2. Verify Owner, Admin and Office access where allowed and Field denial. Check discovery and direct invocation without a signed grant. Remove current Workflows read access in an approved rollback-only check and verify denial under the prior signed grant. Record the hosted evidence in the [Phase 7 tracker](ai-connections-progress.md#7--expansion).

## Phase 7 Reports verification

Obtain approval for the scoped private-code upload to `ai-connections-verify-1217`. Overlay only the Reports runtime changes on verified deployment `6d2acd55-256f-4f06-94c5-6abfe431dfc3`. Use only `ai-connections-db-1217`. Retain OAuth, MCP, `INVOICE_APP_ENABLED`, shared limits and ingress settings. Read `REPORTS_APP_ENABLED` before hosted verification. If the gate is off, obtain separate approval before enabling it on the temporary service. Obtain separate approval for fixture edits, including rollback-only edits, and for any temporary connection allowance. Reuse existing release evidence for shared connection behavior.

1. Check the Leads report disclosure and read-only discovery of `get_lead_intake_total` for workspace and assigned access. Verify the disabled Reports gate and absent signed grants prevent discovery and invocation. Verify the no-argument input rejects date, workspace and filter overrides.
2. Compare the result with the signed-in Leads report intake total for the same 30 workspace-local dates under matching permissions. Include both date boundaries, a workspace date different from UTC, empty results, records in another workspace, assigned and unassigned records, and an archived lead. Check both directions of signed and current Reports and Leads scope overlap, current permission removal, loss of assignment, and archive inclusion only with both signed and current archive access.
3. Confirm the tool returns only the total, date range, effective scope, archive visibility and report link. Open the link to the same date range in the signed-in Leads report. Verify it requires sign-in and rechecks Reports and Lead-source access. Record the evidence in the [Phase 7 tracker](ai-connections-progress.md#7--expansion).

## Phase 7 Lead Capture verification

Obtain approval for a Lead Capture-only upload to `ai-connections-verify-1217` using the verified Reports snapshot for same-image deployment `36fe424a`. Use only `ai-connections-db-1217`. Retain OAuth, MCP, `INVOICE_APP_ENABLED`, the shared limits and ingress settings. Obtain separate approval for fixture edits, including rollback-only edits, and any temporary connection allowance. Use synthetic source records without publishing forms or contacting external providers.

1. Check the Lead Capture consent disclosure and discover read-only `list_website_capture_sources` under a signed workspace read grant. Compare names, configured statuses and order with the website-filtered signed-in list. Check draft, active, paused and scheduled sources, tied update times, an empty result, the ten-row cap and the overflow flag. Check that Gmail, archived and other-workspace rows are excluded.
2. Verify Owner, Admin and Office access, default Field denial and access for a custom Field read grant. Check discovery and invocation without the signed grant, and stale-grant denial after removal of current access. Reject all arguments and confirm the response contains only the source names and statuses, overflow flag and link. Verify the link requires sign-in and rechecks access to the website-filtered list. Record results in the [Phase 7 tracker](ai-connections-progress.md#7--expansion).

## Phase 7 Integrations verification

Use only the existing `ai-connections-verify-1217` service and `ai-connections-db-1217` database. Overlay the Integrations changes on verified deployment `1dad276a`. Retain service flags, rate limits and ingress settings. Use synthetic Slack records inside a rollback-only transaction to exercise stored status. Leave provider configuration and deliveries untouched. Use a temporary synthetic workspace allowance if needed for the browser check, then remove it and disconnect the client.

1. Verify Owner and Admin access, default Office and Field denial, a custom read grant and stale-grant denial. Compare the deployed status with the native Slack state rules. Cover availability, missing configuration, paid-plan restrictions, enabled, disabled and reconnect, and verify that another workspace’s row is unavailable.
2. Verify consent, discovery of read-only `get_slack_integration_status`, the two-field response and rejection of arguments. Open the signed-in Integrations link for the connected workspace. Record evidence in the [Phase 7 tracker](ai-connections-progress.md#7--expansion).

## Phase 7 Home verification

Overlay only the Home changes on verified deployment `9866b799` after scoped upload approval. Use only `ai-connections-verify-1217` and `ai-connections-db-1217`. Retain the service flags, rate limits and ingress settings. Reuse completed shared release evidence. Obtain separate approval for fixture edits, including rollback-only edits, and any temporary connection allowance.

1. Compare `get_home_job_attention_count` with the signed-in Home Jobs card for the same workspace-local date. Check an empty count, a job due today, an overdue job, Waiting and Needs scheduling, overlapping reasons, a date differing from UTC, completed and canceled jobs, and jobs from another workspace.
2. Check signed and current Home and Jobs access, both directions of signed and current workspace and assigned scopes, primary-owner and team assignment, Field’s assigned-only Home rule and loss of assignment. Check consent and read-only discovery, rejection of arguments, the four-field response and the signed-in workspace link. Record evidence in the [Phase 7 tracker](ai-connections-progress.md#7--expansion).

## Phase 7 Settings verification

Overlay only the Settings changes on verified deployment `b1f11b15` after scoped upload approval. Use only `ai-connections-verify-1217` and `ai-connections-db-1217`. Retain service flags, rate limits and ingress settings. Reuse shared release evidence. Obtain separate approval for fixture edits, including rollback-only edits, and any temporary connection allowance.

1. Compare the deployed `list_active_services` result with the signed-in Services list. Check name order, archive exclusion, an empty result, the ten-result cap, the overflow flag and isolation between workspaces. Confirm the response includes only the names, overflow flag and signed-in link.
2. Verify Owner and Admin defaults, Office and Field default denial, permitted custom roles and denial after current permission removal. Check consent and read-only discovery, calls without a signed grant, rejection of arguments and the signed-in Services Settings link. Record the evidence in the [Phase 7 tracker](ai-connections-progress.md#7--expansion).

## Phase 8 Customers verification

Reuse Phase 6, Phase 7, and the completed normal staging checks for shared connection behavior. Run the focused Customers, MCP, authorization and consent tests, then run the local AI Connections storage rehearsal against disposable PostgreSQL. The rehearsal covers the consent migration, authorization and renewal, native Customers commands and concurrent retries.

For hosted verification, obtain separate approval before uploading private code, editing fixtures (including rollback-only edits), or changing a temporary allowance. Overlay only approved changes on the source snapshot for deployment `ab1a3abc-7610-4658-a0b8-8a667073b2f3` and use `ai-connections-verify-1217` with `ai-connections-db-1217`. Apply `202612160004_ai_customer_consent` before starting the new application. Retain OAuth, MCP and Invoices, leave Reports unset, and keep existing allowances, rate limits and ingress settings. Preserve the existing synthetic fixtures.

For the approved normal staging rollout, use the source of deployment `83e3e208-2144-4936-b957-79f5c66a87fa` and overlay only the Customers runtime changes and consent migration. Deploy only the existing staging web service. Verify the migration, health, discovery and MCP authentication challenge. Retain the already-enabled OAuth, MCP, Invoices and Reports settings. Fresh consent and signed-in CSV handoff checks can use the existing demo workspace within its current allowance. Business record changes require separate fixture approval.

1. Confirm that a legacy client can still search Customers after renewal. Reconnect with fresh consent and verify one Customers bullet that describes the granted detail, create, edit, archive and restore, and signed-in CSV actions. Verify OAuth renewal keeps the new capabilities within that client's accepted grants and current permissions.
2. Compare the exact-number detail to the native record. Check workspace isolation, archived access, independently granted tools, and denial after current permission removal or when a signed grant is absent. Verify the CSV handoff requires sign-in and the Customers export dialog enforces current permissions.
3. With approved disposable fixtures, compare create, partial edit, archive and restore with SalesMora. Check duplicate handling, stale versions, identical retries, omission of untouched fields and revocation of prior consent when an email changes. Confirm permanent deletion, notes, direct marketing consent actions and lead relinking are unavailable. Record results in the [Phase 8 tracker](ai-connections-progress.md#8--direct-module-management-proposal).

## Phase 8 Estimates draft verification

Reuse the completed Phase 6 and Phase 7 evidence, the Customers staging smoke test and the local draft command and consent checks. Batch this hosted verification with the remaining Customers writes. Before the batch, obtain approval for the private-code upload and any hosted fixture edits, including rollback-only edits. Apply `202612200001_ai_estimate_drafts` before starting the new web deployment. Keep the existing staging services, flags, allowances, rate limits and ingress settings.

1. Verify that the existing estimate status lookup still works with a legacy grant. With fresh consent, check that the Estimates bullet and tool discovery reflect granted workspace or assigned-job draft actions. Check that the exact draft read returns the native version and permitted fields and excludes archived estimates, revisions and published estimates.
2. On approved fixtures, create an estimate draft for an eligible parent and compare defaults and totals with the editor. Patch a draft and verify omitted fields and line items remain intact. Verify identical retries, stale-version rejection, denial after loss of current permission or assignment, and workspace isolation.
3. Record the comparison in the [Phase 8 tracker](ai-connections-progress.md#8--direct-module-management-proposal). Repeat live client checks only where the batch changes client behavior.

## Phase 8 Invoice and Work Order draft batch verification

Use the prepared normal staging overlay for deployment `0c0d3c55-3d69-476c-a61a-55663db49869` once the private-code upload is approved. Deploy only the existing web service and run `202612200001_ai_estimate_drafts` and `202612200002_ai_invoice_draft_update_receipts` before activation. Retain OAuth, MCP, Invoices and Reports, current allowances, rate limits and ingress. Obtain separate fixture approval before any hosted writes or rollback-only changes.

1. Check consent and discovery for granted draft tools in one approved client. Reuse the prior client and OAuth evidence and the disposable database rehearsal for retry and permission cases. Verify the native read or editor link for each new module.
2. Verify Invoice draft search by name, create for an existing synthetic customer and apply a partial edit. Confirm the result stays unissued and omitted line items remain intact. Verify Work Order draft detail, blank creation for an open synthetic Job and a partial edit while the draft remains unscheduled. Confirm no Work Order notifications are queued.
3. Run the Estimates draft smoke and the outstanding Customers write checks using approved fixtures. Record results and any remaining coverage in the [Phase 8 tracker](ai-connections-progress.md#8--direct-module-management-proposal).

## Phase 8 Jobs and Materials batch verification

Overlay only the approved runtime changes on the verified normal staging source for deployment `3e48969f-7939-49ca-9489-9617f9a0cbdc` after upload approval. This batch has no migrations. Retain existing flags, allowances, limits and ingress. Obtain separate approval for hosted fixture edits and for a fresh external client connection.

1. Reuse the four-module Claude smoke test and local authorization and replay evidence. Check the new Jobs and Materials consent text and discovery in one approved client.
2. Compare Job title search and exact-number detail with the signed-in Job. With an approved open synthetic fixture, edit only an ordinary summary field and verify the service, address, assignments and scheduling stay as expected.
3. Search the active Materials catalog and open an approved synthetic item by ID. Create and partially edit a disposable catalog item, archive and restore it, then compare the visible fields and version. Verify the lookup omits money and links and that the archive transition affects the active search results. Reuse local duplicate, stale-version and retry checks.

## Phase 8 Services Settings and Lead Capture batch verification

Use the prepared runtime overlay on verified normal staging deployment `57a1d973-31bf-4b75-ac41-1d4f4274df5e` after approval for the private-code upload. Deploy the existing web service. There are no migrations. Retain OAuth, MCP, Invoices, Reports, current allowances, rate limits and ingress. Obtain separate approval for hosted fixture edits and a fresh external client connection.

1. In one approved client, confirm fresh consent shows Services and Lead Capture actions on their respective bullets. Confirm the new tools appear alongside the existing lists. Reuse the earlier OAuth evidence and local permission, duplicate and replay coverage.
2. With approved synthetic data, add and rename a service, verify its UUID and catalog version, then archive and restore it. Check that a separate existing synthetic service tied to an active workflow blocks archive if a suitable approved fixture exists. Reuse the local archive guard evidence if the check would require changing workflows.
3. Create and partially edit one synthetic unpublished website draft. Read both versions and confirm omitted form copy stays intact. Compare with the signed-in draft and verify no approved publication, scheduled transition or delivery. Disconnect the test connection and record the results and remaining fixtures in the [Phase 8 tracker](ai-connections-progress.md#8--direct-module-management-proposal).

## Phase 8 Calendar and Workflows batch verification

After approval for the private-code upload, deploy the scoped overlay on verified normal staging deployment `5a124a68-31a3-4516-b99e-314098591ffa`. The web pre-deploy migration `202612200003_ai_workflow_pause_receipts` adds the receipt table. Verify the ledger advances from 60 to 61 and that the table is writable by the web role for inserts and inaccessible to worker and Admin roles. Retain OAuth, MCP, Invoices, Reports, existing allowances, shared limits and ingress settings. Obtain separate approval for staging fixture edits and a fresh client connection.

1. With one approved connection, verify the Calendar and Workflows consent bullets and tool discovery. Compare a Calendar date range against the personal schedule in signed-in SalesMora using existing authorized synthetic Job visits, and open one signed-in visit link if the range is populated. Reuse local assignment, range, and cap coverage.
2. With explicit fixture approval, use a disposable active synthetic workflow without customer delivery. Search and read it, then pause it through Claude and verify the returned version and native audit and receipt. Reuse the local queued-to-held, stale-version and retry coverage. Leave the approved fixture paused and disconnect the connection after checking the result. Record the approved fixture and evidence in the [Phase 8 tracker](ai-connections-progress.md#8--direct-module-management-proposal).

## Phase 8 Reports and Home batch verification

Use the verified normal-staging source for deployment `99351fa1-8d82-4b73-b79a-bac82cec9336` and the prepared runtime overlay after approval for the private-code upload. This batch has no migrations. The expected ledger remains at 61. Retain OAuth, MCP, Invoices, Reports and current permissions, allowances, rate limits and ingress settings.

1. After separate approval for a fresh test connection, confirm the Reports and Home consent bullets and tool discovery. In one approved client, run a filtered Leads intake count with existing synthetic data. Check the report link and compare the same date and filters against the native report data. Reuse local workspace and assigned scope, archive, and date-boundary checks. Carry forward the earlier rendered-metric caveat when assessing the report page.
2. Check Home awaiting and flagged Intake Review counts against the signed-in Home card and open the signed-in queue link. Use existing data. Reuse the local positive and negative report-export permission tests, and check that the hosted export tool is absent if the test member lacks the opt-in. Disconnect the test client and record the results in the [Phase 8 tracker](ai-connections-progress.md#8--direct-module-management-proposal).

## Phase 8 Integrations setup status verification

After scoped private-code upload approval, deploy the runtime overlay based on verified normal staging deployment `d4327e67-5a00-4083-9f56-6e49d1bf19fe`. Keep the existing staging service, flags, allowances, permissions, rate limits and ingress. This batch has no migrations. Confirm the ledger remains at 61.

1. With separate approval for a fresh test connection, confirm the Integrations consent bullet and discovery for the existing Slack lookup and the new saved setup status tool. Query Google Calendar and QuickBooks using the existing staging workspace. Compare the returned statuses with saved destination presence, workspace enablement, current plan and the native release gates, using read-only verification.
2. Check that each returned URL selects the matching Integrations entry. Verify the handoffs without triggering live provider lookups. Reuse local coverage for released and unavailable states, configured and unconfigured workspaces, and paid-plan restrictions. Disconnect the approved test connection and record the evidence in the [Phase 8 tracker](ai-connections-progress.md#8--direct-module-management-proposal).

## Phase 8 Intake Review dismissal verification

After private-code upload approval, overlay the prepared dismissal changes on verified normal staging `c56c2104-f026-459c-85a3-84475bdc51b1`. The batch has no migrations. Preserve the current flags, permissions, workspace allowances, rate limits and ingress. Obtain separate approval for a fresh client connection and for adding and dismissing one disposable synthetic awaiting item. The dismissal cannot be reopened.

1. In the approved client, check that fresh consent discloses permanent dismissal and discovery still includes the pending list and detail. Prepare a review for only the approved item. Confirm the response contains the exact item and version, expiry and signed-in review link without exposing original answers or message contents.
2. After explicit confirmation, dismiss only the reviewed item. Verify it is removed from the awaiting queue, remains available as a dismissed record, and has one native decision and one audit event. Verify there are no Lead, assignment or Slack delivery records from the decision. Reuse local retry and stale-review tests. Disconnect and record the results and remaining fixture in the [Phase 8 tracker](ai-connections-progress.md#8--direct-module-management-proposal).

## Phase 8 Estimate revision draft verification

Use the prepared overlay for both Estimate revision batches on verified normal staging deployment `92ae38b4-5944-4f17-88fd-f65eafd1baaf`. After private-code upload approval, run `202612210001_ai_estimate_revision_reviews` once before activating the tools. The migration ledger advances from 61 to 62. The web role can read and insert reviews. Worker and Admin have no review table access. Preserve existing flags, allowances, rate limits and ingress.

1. With separate approval for a fresh client connection, verify that the Estimates consent bullet describes the granted creation, lookup and editing capabilities, including confirmation for creation or reopening. Check discovery for the four revision tools. Reuse the local tests for legacy grants, permission and assignment changes, stale reviews and identical retries.
2. With separate fixture approval, prepare and confirm a review for one exact revision of an existing synthetic shared estimate. Reopen the same draft, look it up by number and revision, and patch one ordinary field using its current version. Confirm omitted fields and line items in the signed-in editor. Compare the source revision and public link before and after, and verify the draft created no sharing token or delivery. Disconnect the test grant and record the result in the [Phase 8 tracker](ai-connections-progress.md#estimate-revision-draft-detail-and-editing).

## Batch 1 · Find and prepare work verification

After private-code upload approval, use the prepared overlay on verified normal staging deployment `bf2deb3a-123e-432c-a603-61c5f1dd493e`. Apply `202612210002_ai_estimate_archive_reviews` before activation. The ledger should advance from 62 to 63. Verify Web can read and insert archive reviews, and Worker and Admin have no access. Keep existing flags, allowances, shared limits and ingress.

1. With separate approval for a fresh connection, check the Estimates, Invoices and Work Orders consent bullets and tool discovery in one client. Use existing synthetic records to compare Estimate search and revision history, issued Invoice search and detail, and operational Work Order search and detail with their signed-in pages.
2. With separate fixture approval, preview and confirm archive and restore for an exact synthetic Estimate revision. Verify native audit and receipts and compare the frozen paper, delivery history and existing link state. Verify the signed-in conversion handoff using an eligible synthetic Accepted estimate that is outside the archive test. Stop at the conversion review. Verify the handoff added no invoice or conversion row.
3. Reuse local scope, review expiry, archive retry and current assignment evidence. Disconnect the test client and record results in the [tracker](ai-connections-progress.md#batch-1--find-and-prepare-work).

For the issued Invoice link correction on `0fe83736`, the migration ledger stays at 63. After the next approved upload, verify that the search and detail links open the signed-in `/invoices/<id>/review` page. The archive, restore and conversion handoff evidence above can be reused.

## Batch 2 · Run field operations verification

After private-code upload approval, overlay the approved field changes and issued-invoice link correction on the verified normal staging runtime. Apply `202612210003_ai_field_reviews` before activation. Based on `0fe83736`, the ledger advances from 63 to 64 when only this migration is included. Verify Web can read and insert reviews and update the result column. Worker and Admin have no review-table access. Keep the existing flags, allowances, limits and ingress.

1. With separate fixture and connection approvals, verify Jobs, Calendar and Work Orders disclosures in one client. Use a synthetic customer to create and assign a Job, schedule one independent visit, and assign, issue and progress a Work Order through completion where the approved fixtures allow. Compare the records and audit with the signed-in flow. Verify native staff notifications and the absence of customer or provider delivery from the direct operations.
2. Check a representative signed-in handoff using existing approved fixture configuration. Reuse local evidence for stale reviews, repeat confirmation, loss of scope and live changes to external-effect eligibility. Avoid repeating the full Batch 1 checks.
3. Verify the issued Invoice search and detail links go to the signed-in review route. Disconnect the test grant and record outcomes in the [tracker](ai-connections-progress.md#batch-2--run-field-operations).

## Batch 3 · Customer-facing and financial action verification

After private-code upload approval, overlay the approved document previews on the serving normal staging deployment. This batch adds no migration. Keep existing service flags, allowances, rate limits and ingress. The new Estimate and Invoice capabilities require fresh consent.

1. With approval for one fresh client connection, verify both consent disclosures and read-only tool discovery. Use existing synthetic records to open one exact Estimate revision, one Invoice draft review and one issued Invoice payment or void review where eligible. Stop at signed-in review. Reuse local coverage for the action permissions, delivery eligibility and unchanged document state.
2. Verify the selected routes and scope against the signed-in records. Disconnect the test client and record the results in the [tracker](ai-connections-progress.md#batch-3--customer-facing-and-financial-actions).

## Batch 4 · Automation, reporting and settings verification

This checklist applies after scope approval and implementation of the [Batch 4 proposal](ai-connections-progress.md#batch-4--expand-automation-reporting-and-settings). Run the local checks first. Reuse earlier OAuth, client, consent and unaffected module evidence.

1. Check discovery and consent for each changed module, including legacy renewals, fresh acceptance, per-action grants, revoked permissions and narrower assignment scopes. Rehearse approved website revision start and form-copy edits on disposable local data. Check both versions, concurrent or repeated submissions, pending transition rejection and unchanged public form, approved version, intake receipts and delivery. Check that Workflow queue reads leave counts, lifecycle and manual-run records untouched.
2. Compare the five Reports projections with native reader results under the same filters and roles. Verify signed-in drill-downs, Invoice workspace eligibility and selected-dataset export checks. Confirm Home only surfaces readable parents. Exercise Materials price and cost visibility, saved provider projections with provider calls disabled, and the Settings field allowlist.
3. After approval for the private-code upload, confirm the serving normal staging deployment and verify the saved source manifest against the tracker. Overlay only approved runtime changes on baseline `7842ece3-9e83-46d5-9c77-3ea87f3e5e6c`. This batch adds no migration. Confirm the ledger stays at 64 on normal staging. Keep the existing OAuth, MCP, Invoices and Reports flags, allowances, shared limits and ingress. If another hosted target is needed, use `ai-connections-verify-1217` and `ai-connections-db-1217` after the applicable approvals and verify their separate baseline. Production requires separate approval.
4. Use one internal hosted session with one separately approved client connection. On existing synthetic data, check module disclosures, a Workflow queue-impact read and signed-in link, an approved website configuration read, representative native report and Home drill-downs, and the catalog, saved provider and operational-defaults projections. Carry forward the positive Batch 3 Invoice preview and exact native review link if an eligible existing Invoice is available. Stop at review. Record missing fixtures as gaps and reuse local evidence. Obtain specific approval for any hosted fixture write, including revision creation, edit and cleanup or rollback. Confirm absent publication, ingestion and delivery effects if any draft writes were approved.
5. Obtain separate approval for each fresh client connection, private-code upload, fixture edit, allowance change, Railway service creation or external provider contact. Disconnect the test grant and record remaining connections, refresh grants, performed fixture changes and verification limits in the tracker. Keep all smoke and diagnostic entry points internal.

## Rollback

Set `AI_CONNECTIONS_MCP_ENABLED=false` and `AI_CONNECTIONS_OAUTH_ENABLED=false` across all instances. Restart and drain older instances. Verify discovery, token and MCP paths return 404 and setup is unavailable. Keep management accessible to disconnect affected apps. Revoke unwanted grants before re-enabling. Disabling the routes alone does not delete existing refresh credentials. Allow the 15-minute access token window to expire before reopening after a revocation incident.

Keep the database migrations in place. Restore a compatible application build if needed. Verify ordinary sign-in, Leads and billing. Preserve business changes already committed by users.

## Troubleshooting

- **Setup unavailable** — Check the workspace plan, member eligibility, available slots, HTTPS origin and both switches.
- **Consent expired** — Restart from the client. Confirm the same browser can sign in and retain secure cookies. Check that the proxy preserves the configured Host.
- **Access changed** — Refresh or reconnect after the 15-minute window. Writes also check current permissions and record versions. Review the record before retrying a conflict.
- **HTTP 429 during OAuth** — Let the provider window reset. Check shared traffic and proxy configuration before enabling more clients.
