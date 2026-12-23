# Developer and operations guide

This is the entry point for developers and operators. The
[production launch plan](production-launch-plan.md) is a proposed checklist,
not evidence that production resources exist or features are enabled. Historical
runbooks describe individual staging checkpoints and may contain superseded
status; check the current code, release and environment before acting.

## Architecture and access

- `apps/web`: Next.js customer app and API; `apps/admin`: separate staff app.
- `apps/worker`: private background processing and delivery; `apps/audit-worker`
  is currently an isolated local-only audit preparation tool.
- `packages/data`: PostgreSQL access, migrations and integrations;
  `packages/contracts`, `packages/domain`, `packages/ui` and `packages/agent`
  contain shared contracts, business logic, UI and assistant code.
- PostgreSQL/pgvector stores application state; Redis/BullMQ supports durable
  queues; encrypted files use private S3-compatible storage. Resend handles
  deployed email. External integrations are independently gated.
- Staff Admin requires Cloudflare Access **and** separate Admin login/MFA.
  Customer sessions do not authorize staff actions. Application mutations
  require server-side workspace/role checks; UI hiding alone is not enforcement.
  See [permissions](permission-catalog.md), [authorization](authorization-engine.md)
  and [Admin staging](admin-staging.md).

Use individual least-privilege access to GitHub, Railway, DNS and providers.
Request production access through the owner; do not use shared personal logins.
Never put credentials, auth links, customer data or provider payloads in
commits, tickets, chat, shell history or deployment evidence.

## Local setup

Use Node 22.23.3 (`nvm use`), Corepack/pnpm pinned in `package.json`, Git and
Docker Compose. From the repository root:

```sh
corepack pnpm install --frozen-lockfile
corepack pnpm db:setup
corepack pnpm dev
```

`db:setup` creates or updates ignored `.env.local`, starts required local
services, provisions roles and migrates development and test databases. Review
its output; it refuses incompatible historical migration ledgers rather than
resetting data. The app is at `http://127.0.0.1:3000`, Mailpit inbox at
`http://127.0.0.1:18025`, PostgreSQL at `127.0.0.1:55432`, Redis at
`127.0.0.1:56379`, and RustFS at `127.0.0.1:59000`.

Use `corepack pnpm web:dev` or `corepack pnpm worker:dev` separately;
`corepack pnpm storybook` serves customer component stories on port 6006.
`corepack pnpm admin:dev` and `corepack pnpm admin:storybook` serve Admin on
ports 3003 and 6007; Admin also needs its own local auth, role and Access
development configuration. See [Admin staging](admin-staging.md) and
[database roles](database-roles.md) before configuring it.

Use fictional local records and provider sandbox credentials only. See
[.env.example](../.env.example) for names, not real secrets. The Compose file
contains a ClamAV service, but the current file processor does not invoke it;
do not assume uploads are scanned. Some older setup documentation is historical;
prefer the source and this guide when they conflict. For a destructive,
fictional local demo reset, follow [the explicit reset guide](local-demo-reset.md)
only after confirming the target and obtaining approval.

## Developing and testing

Use the established prototypes and shared live components; stories should mock
API responses and exercise the same UI. Preserve localization, permission
checks and server-side validation. Review [component conventions](component-conventions.md)
and the relevant product plan before changing behavior.

Run the smallest appropriate tests under Node 22, then broader checks when
needed. Common commands:

```sh
corepack pnpm test
corepack pnpm lint
corepack pnpm typecheck
corepack pnpm build
corepack pnpm storybook:build
corepack pnpm admin:storybook:build
```

`corepack pnpm test:e2e` and the `test:*:db` scripts use isolated local test
resources; inspect each script's requirements first and avoid simultaneous
suites that reset the same database. Never point test fixtures, reset, seed or
rehearsal commands at staging or production. Some provider-backed suites incur
cost or send messages; obtain approval and use isolated accounts. For setup,
testing and migration details see [local testing](local-testing.md),
[registration backend](registration-backend.md) and [database roles](database-roles.md).

## Configuration and integrations

Website forms reuse the existing hosted and embedded flow. Once its existing
submission/publication switches and complete delivery configuration are enabled,
an empty `CAPTURE_PUBLICATION_WORKSPACE_IDS` permits all eligible workspaces;
an explicit UUID list restricts rollout, and malformed lists are rejected.
Keep web and worker restrictions aligned. Worker scheduling still requires
`CAPTURE_SCHEDULER_ENABLED=true` and a fresh authenticated private web readiness
response. These controls do not replace permissions, plan entitlements,
Turnstile, submission budgets or each owner's explicit source publication.
See the [activation policy](lead-capture-activation-qa.md).

On December 15, 2026, the approved global website-forms rollout deployed web
`ed316e8f-1b93-4e20-902a-ac1c9dbee2f2`, regular worker
`ca3d8db5-3a66-4e29-9153-dd9af14b2eab`, and the existing gateway implementation
as `46a5fd88-3c75-4206-8102-efe300bcb3a5`. Web and worker each changed only six
forms-policy/test files from their respective verified production baselines;
all 4,418 web and 4,417 worker source files matched the curated candidates.
Unrelated production configuration fingerprints matched before and after.
The four independent production forms keys were generated and transferred
privately; existing production Turnstile credentials were preserved. Limits
match staging: 300 requests/minute deployment-wide, 100/source, 1,000 pending
items and 16 MiB retained input per workspace, with challenge/attempt thresholds
5/20. Gateway concurrency is 32. No new UI or feature flags were introduced.

The user added the Railway-issued DNS-only CNAME and ownership TXT for
`forms.salesmora.ai`. Ownership and TLS are verified, normal HTTPS gateway
health passes, and its actual application process runs as UID 1000.
Publication and submissions are enabled globally without a workspace list;
the retention-mode worker has scheduling enabled and received a fresh,
authenticated readiness response from production web. Scheduler, Slack and
worker-ready startup markers passed. The dedicated Gmail worker and Admin
were not redeployed.

Local Node 22 checks passed 19 focused policy tests, five gateway tests,
data/web/worker typechecks and targeted lint. The exact web candidate additionally
passed 136 forms/Gmail/agent regressions and its typecheck. All four GET-only
production smoke groups passed: health, private-route isolation despite
forwarded-host forgery, canonical loader, and hosted/embed CSP/frame policies.
At activation there were no production website sources or pending website
transitions; no customer draft was published.

Authenticated production acceptance then passed using the user-approved
temporary source **Production Website Canary 2026-12-15**. The normal owner
flow approved and published it; active-source smoke passed all five groups.
Hosted and actual cross-origin iframe submissions displayed "Request received".
Six distinct fictional submissions produced exactly six durable receipts,
one automatic lead and five duplicate Intake Review items. The sixth attempt
initially returned HTTP 403 `challenge-required` without creating a receipt.
The real production Turnstile widget completed, and "Retry same request"
returned HTTP 200 `accepted`; a read-only database check confirmed the matching
provider verification record. No protection or global threshold was changed.
Assigned-teammate notifications were disabled, and the test lead had zero
assignment notifications.

The temporary source was archived through the normal owner UI afterward.
The dashboard and hosted page show it unavailable, its public API returns
`unavailable` without a submission context, and published-source usage is back
to zero. Final baseline transport smoke passed all four groups. The optional
ready-canary smoke assertion is intentionally unsuitable after archiving.
The clearly fictional lead, five review items and source history remain as
approved retained evidence; the unrelated Gmail draft was untouched.

Pre-existing follow-ups observed during acceptance: gateway requests for local
font files return 404, leaving fallback fonts; an iframe submission made before
client hydration used native GET navigation rather than creating a receipt.
The latter was retried only after confirming the receipt count had not changed,
and hydrated iframe submission passed. These were not changed by the global
eligibility rollout.

**Hydration fix, December 15:** The canonical visitor form now reuses
the existing `useFormReady` guard. Server-rendered fields and the submit button
stay disabled until hydration completes; the form shows a loading notice and a
`noscript` explanation when JavaScript is disabled. Hosted and embedded pages
share this component.
Node 22 local regression checks cover disabled JavaScript, deliberately delayed
Next.js scripts, blocked early clicks/Enter without URL changes, and exactly
one mocked POST after hydration on each public surface. The same isolated
database suite also passed its real durable writes, retries, duplicate routing,
fixture-provider challenge verification and embedded/loader submission checks.
Seven input-validation tests, targeted lint, the web typecheck and the canonical
form's default Storybook interaction passed under Node 22.
Run the isolated browser suite with local website publication explicitly enabled:

```sh
CAPTURE_WEBSITE_PUBLICATION_ENABLED=true CAPTURE_PUBLICATION_WORKSPACE_IDS= \
  SALESMORA_CAPTURE_GREP='real public writes' pnpm test:lead-capture-submissions:e2e
```

The harness creates and drops its own local test database; it must not target a
deployed database. Loading/provider failures still cannot report a successful
submission. The gateway font follow-up is separate and unchanged.

After the user approved promotion, staging web deployed successfully as
`115de0e6-56de-401c-85f3-658efe2b316e`, followed by production web as
`5269f56a-d7fa-4b14-bf57-60e30d6d9f71`. Each candidate changed only the canonical
form, its copy/stories and the existing submission browser test from its own
verified baseline; the existing shared readiness hook was identical to the
locally tested version in both. All 4,419 staging and 4,418 production source
files matched their deployed candidates. Web configuration fingerprints and
the regular worker, Gmail worker, gateway and Admin deployments were unchanged
in both environments. HTTPS health returned 200, unauthenticated Gmail account
access returned 401, and all four GET-only gateway smoke groups passed in each.
The production canary remains unavailable without a submission context.
No source was published and no test submission was sent during this release;
the delayed/no-JavaScript behavior checks above used the isolated local suite.

On December 15, the user authorized production chat activation. Production web
now has `CHAT_ENABLED=true` and the required `CHAT_MODEL=gpt-6-luna`; the existing
OpenAI credential and all other custom settings were preserved. Web redeployed
as `8015945d-6459-4d8a-99af-d2b7f5d8af9f` with all 4,418 source files unchanged
from the previous production deployment. Health returned 200 and the
authenticated assistant composer became available. The separate Admin
`chat.enabled` feature flag remains required; this change did not alter it.

**Initial verification identified a chat blocker.** Direct production OpenAI response and
token-count probes passed, but general Home chat canaries failed with
`provider_unavailable`. A generation-free diagnostic using the deployed
planner and current workspace permissions isolated OpenAI HTTP 400
`invalid_function_parameters` from `/v1/responses/input_tokens`: the strict
`leads_propose_action` schema omits `postalCode` from the required list under
`request.anyOf[0].input`. The activation itself changed only configuration;
the runtime switch alone was not proof of working responses.

The user then approved a local fix followed by staging and production
promotion. The lead tool JSON Schema generator now requires every object
property, following the existing capture-tool pattern. Unknown postal codes
still use an empty string, country remains US-only, and legacy application
proposals may still omit address metadata. Runtime validation, permissions,
confirmation requirements and token-budget protection are unchanged.
Two strict-schema regression cases failed before the fix. Under Node 22,
all 122 selected contract/provider tests, targeted ESLint, and contracts,
agent and web type checks passed afterward.

The fix deployed first to staging web as
`de625f61-a511-428c-9365-10fb615beeb5`, then production web as
`1e381469-32dd-4b54-97aa-ac96bd6312f0`. Each curated candidate changed only
the lead tool schema generator and its regression test from its own verified
live baseline. All 4,419 staging and 4,418 production source files matched
their candidates, custom web configuration fingerprints were unchanged
through both schema releases, and both health endpoints returned 200.
Only web services were deployed; no worker, gateway or Admin deployment
was requested.

**General chat acceptance passed after the fix:** an authenticated staging
Home greeting streamed a nonempty reply and `turn.completed`
(turn `32969fd7-acd7-4b0d-95a7-ec8ba86f942d`). The same production
availability-check prompt that previously failed then streamed exactly
`Ready` and `turn.completed`
(turn `19f55617-9ae7-44e4-8d4a-caca9dff75ef`). Both returned HTTP 200 without
failure events. These checks retained normal chat history/usage records but
requested no CRM reads, proposals or business-record changes. This does not
claim acceptance of every assistant tool or production help-content coverage.

On December 15, the subsequent **How do I create a lead?** failure was traced
to empty help databases in both environments, not a chat activation failure.
Markdown files are ingestion inputs; runtime `search_help` reads published
database articles and vectors. Enabling chat or deploying Markdown alone
does not publish that knowledge.

The reviewed 16-article corpus is now published to staging and production,
with 48 vectors each in `text-embedding-3-small` / 1536 dimensions. Authenticated
Home chat answers the original question with concrete steps, required customer
name and requested service, and working versioned help citations. Both turns
completed without failure or business-action events. Staging also correctly
answered that email may be blank, but must be valid if entered.

The web browser-tab icon uses the existing SalesMora Mosaic brand mark through
Next.js's file-based `apps/web/src/app/icon.svg` metadata convention.

The Help center is available at `/help?workspace=<id>` from the help icon next
to the notification bell, including on Home. The route requires a signed-in,
currently authorized workspace member. It uses the shared embedded assistant
UI without a second floating launcher. Sending requires `assistant.use` and
the existing workspace chat availability configuration; otherwise it is explicitly
disabled. The Help surface allows only `search_help`, forces a fresh authorized
vector search each turn, rejects business page context, and cannot read business
records or prepare actions. Answers must use current retrieved evidence; empty
results produce an explicit insufficient-information response without answer
generation. Help assistant replies render Markdown emphasis, headings, lists,
and code through a restricted renderer; user messages stay plain text. Raw HTML,
images, and clickable Markdown links are disabled. Source-document links and
action supplements are not displayed. The general assistant's text rendering is
unchanged.
Help history is isolated from general assistant threads in admission, history
reads, cache keys, and browser persistence (also scoped to the Help viewer).
Streaming, cancellation, retry, quotas, and permission rechecks use the shared
chat transport/runtime. The gallery includes the approved "SalesMora - creating
lead forms" video, configured in `help-page.data.ts`; videos use a
privacy-enhanced YouTube embed in the modal. Its approved YouTube thumbnail is
served locally from `apps/web/public/help/creating-lead-forms.jpg`; videos
without a thumbnail retain the generic play-card artwork.
The general assistant retains its business tools and existing conversation
history; versioned article routes are unchanged. Preview the integrated shell
under `Workspace/WorkspaceShell/HelpPage` and mocked live Help transport under
`Help/ConnectedHelpPage` in Storybook. These stories do not call a live provider
or vector database; article expansion and publication are a separate step.

To administer help, edit the canonical `knowledge/operations/` corpus and
manifest, review its product-status/role/capability metadata, then follow the
[guarded staging-first publication procedure](staging-knowledge-publication.md).
Use `publish-staging.ts` or `publish-production.ts` only inside the matching
regular worker. Preview is provider/database-free; publishing requires the
exact reviewed digest and an embedding-capable credential. Repeat publication
must report unchanged articles without new embedding calls. Keep
`WORKER_TASKS=retention`; the command does not need a new service or queue.
Production's worker credential was copied privately from existing production
web configuration, without printing it or changing other custom settings.

Current regular worker deployments are
`c48ef349-d5d9-427f-abda-60ace87c0364` (staging) and
`56441337-ab66-464a-97f1-7a3c83dddc74` (production). Their source/configuration
checks and worker readiness passed; web/Gmail/gateway/Admin deployments were
unchanged during help publication. Owner retrieval, current versions, vector
dimensions, planned-content exclusion and synthetic capability restrictions
passed in both databases. These synthetic access controls are not real Field
session acceptance. See the publication record for digest, accounting,
idempotency and recovery details.

The [provider setup checklists](production-launch-plan.md#provider-by-provider-production-setup)
cover production registrations, callbacks, validation and release gates; the
[launch variable matrix](production-launch-plan.md#4-environment-variable-transfer-matrix)
lists service placement, sharing and production restrictions. Use Railway's
Variables UI/approved secret manager for deployed environments; generate
separate production keys and never export values into logs. After editing a
secret, deploy or restart only the affected services in a reviewed change.
Do not assume saving a variable or uploading source applies infrastructure.
The Healthchecks.io backup check and its account-owner email integration were
observed; the user reports receiving a test email. December 14 inspection
verified UTC cron `0 8 * * *`, four-hour grace, a healthy production check and
enabled owner-email notifications. Missed-run alerts remain untested.
Its ping URL is a secret, and it must
receive no backup contents or customer data. See the
[provider checklist](production-launch-plan.md#healthchecksio--backup-monitoring).

| Integration | Developer/operator reference |
| --- | --- |
| Email, invitations and resets | [Email verification](email-verification.md), [team invitations](team-invitations.md), [password recovery](password-recovery.md). Use Mailpit locally and an independently verified Resend domain remotely. Production `mail.salesmora.ai` was verified in Resend on December 10, 2026. December 13 approved rollouts corrected web/worker sender syntax to `SalesMora.ai <no-reply@mail.salesmora.ai>` and installed the existing production restricted key on worker; actual non-sending transport preflight passes on both. One separately approved verification resend succeeded, and the user confirmed inbox receipt. On December 14 the replacement paid account completed its verification link; a read-only production check confirmed persisted `emailVerified=true`. The user subsequently confirmed successful sign-out/sign-in and password recovery; those browser flows were not independently inspected. Invitation acceptance remains pending. Replies are unmonitored and may bounce. Workspace customer messages can use the workspace business email as reply-to. Verify behavior and delivery before launch. |
| Google Calendar, Slack, Mailchimp, Constant Contact, Square, QuickBooks | [Integration plan](integrations-plan.md): callbacks, credentials, permissions, pilot behavior and outstanding release gates. Slack delivery and Admin exports require the regular worker in `all` mode; enabling that mode also requires OpenAI. |
| Gmail lead capture | [Google setup](lead-capture-gmail-google-setup.md), [integration plan](lead-capture-gmail-integration-plan.md): distinct OAuth app, scoped workspaces, encrypted keyring and isolated Gmail worker. Customers authorize their own mailbox; operators do not collect passwords. |
| Google Analytics | The existing measurement ID `G-H1L2MW2Y43` is selected for production. Verify property access, privacy settings and actual production events before launch. |
| Public website forms | [Forms gateway rollout](lead-capture-integration-step-4f-rollout.md), [activation](lead-capture-activation-qa.md): separate hostname, Turnstile, verified ingress, budgets and staged publication. |
| Stripe billing | [Stripe setup](stripe-local-checkout.md#production-configuration): explicit Sandbox or production mode, with matching keys/events and unchanged billing workflows. Production billing was enabled with explicit approval on December 14 UTC across web/worker/Admin; Sandbox remains disabled. The live Starter ($4.99), Standard ($29) and Premium ($49) monthly USD products were created and verified active, with tax added separately and business-use SaaS classification. Live Tax Basic setup is complete (free monitoring, 0.5% per transaction when collecting, no monthly subscription), not Tax Complete. Registration, filing and remittance remain the merchant's responsibility. Maryland now shows "Collecting tax"; its registration was added with an immediate Stripe collection start, and automatic tax defaults were enabled account-wide for new API-created Checkout Sessions, invoices and subscriptions. No paid filing was selected. Railway production mode, enabled billing, disabled Sandbox and all three live price mappings are configured on web/worker/Admin. After user entry, secret-safe readback verified matching live-format API keys on all three services and valid-format publishable/webhook keys on web only. Subsequent GET-only Stripe checks authenticated against the expected live account, verified the exact live catalog/tax classification and passed all nine billing-resource read probes; Stripe reports charges and payouts enabled. Dashboard review confirmed Write selected for Customers, Checkout Sessions, Subscriptions (including schedules), Invoices and Setup Intents; no permissions were changed or live writes executed. The key also grants Payment Intents/Payment Methods Write, broader than the current direct server calls require; least-privilege tightening is not certified. Masked dashboard key identifiers match production web configuration. Those preliminary provider-read checks did not verify signing-secret correspondence. The live webhook is created and Active in Stripe for the 11 required account events. The user's subsequent real Starter purchase passed read-only checks for paid Checkout/invoice, complete automatic tax, processed signed webhook events, one mapped subscription and enforced Starter entitlements. Remaining lifecycle checks include renewals, changes, cancellation and recovery; see the [launch record](production-launch-plan.md#stripe--salesmora-subscriptions). Production requires `STRIPE_ENVIRONMENT=production`, `BILLING_ENABLED=true`, `BILLING_SANDBOX_ENABLED=false`, a production HTTPS deployment and live credentials/catalog. Coordinate all three services and bring reconciliation online before exposing new Checkout traffic. Enabling the flag does not backfill billing rows for older workspaces. The initial unpaid workspace was intentionally removed before fresh paid onboarding. No payment was submitted by the assistant. Local test tooling remains Sandbox-only. |
| Files | [File storage API](FILE_STORAGE_API.md), [storage plan](file-storage-plan.md): private bucket, per-file envelope encryption and key recovery. The user chose uploads without malware scanning for launch; scanning and quarantine are deferred. Review the risk and verify deletion and access controls before launch. |
| Assistant and knowledge | [Worker deployment](worker-deployment.md), [staging/production publication](staging-knowledge-publication.md), [AI usage](ai-usage-accounting.md). Chat and reviewed help are live in both environments. Publish corpus changes explicitly after staging acceptance; Markdown deployment alone does not update runtime knowledge. |

Separate encryption keys by purpose and environment. Preserve the keys/keyring
versions required to decrypt retained database records and backups. Plan and
test re-encryption before retiring old keys; losing a key can make stored files
or OAuth grants unrecoverable. Do not treat replacing a master key as routine
rotation.

Square uses the staging link-only flow. Staff can paste a provider HTTPS payment link or use Square to create a hosted link. SalesMora does not synchronize Square payments, refunds or disputes, or apply estimate deposits to invoices; the merchant manages those in Square. Existing staging safeguards block manual payment recording or voiding once Square invoice publication starts, and estimate conversion while a Square deposit checkout is queued or publication has started. Existing external links may remain payable. Sandbox and production configuration are separate; provider-backed testing and release approval remain outstanding. See the [Square setup and release gates](integrations-plan.md#square).

Invoice app access and invoice/estimate customer links support explicitly enabled
Railway `staging` and `production` deployments with a configured HTTPS origin.
Keep `INVOICE_APP_ENABLED`, `INVOICE_SHARING_ENABLED`, `INVOICE_EMAIL_ENABLED`
and `ESTIMATE_EMAIL_ENABLED` off until the corresponding launch checks pass.
Workspace rollout flags and permission checks still apply; email also requires
valid Resend configuration. Reports retain their staging-only remote gate.
Deploy matching web/worker code before enabling delivery. These changes do not
enable Square or remove its single-workspace checkout restriction.
The matching code deployed privately on December 13, 2026; private health and
worker readiness passed, and all production invoice/sharing/email and Square
flags remain off. Both running services adopted the valid Square encryption
key. Production customer-link and email acceptance remains outstanding.

## Deploy and migrate

Staging procedures are in [Railway staging](railway-staging.md) and
[.railway/README.md](../.railway/README.md). The
[production definition](../.railway/production.ts) was applied on December 10,
2026; Redis was configured and verified. The initial 54 application
migrations ran on December 11, 2026, including pgvector installation. The
backup role and application roles were provisioned and their private logins
verified. A backup run completed; recovery remains unverified. On December 12,
web and worker deployed privately. The staging-tested worktree was promoted
again on December 13 without changing variables, domains or feature gates.
Private web routes and restricted DB access passed; the worker reported ready
in retention mode. This code promotion is not a public launch. Web passed HTTP, restricted DB-role, and
bucket access checks. Worker status confirmed maintenance schedules and no
failed jobs. Customer traffic and launch gates are off. Production Resend,
Admin Access and Tunnel, and end-to-end launch checks are pending. See the
[launch record](production-launch-plan.md#3-railway-resources-to-create).

On December 13, the existing validated production web, worker and Admin images
were redeployed to adopt the saved live Stripe configuration, without a new
source upload or public cutover. All three succeeded; secret-safe SSH checks
confirmed the new deployment IDs, Node 22, live keys/price mappings and disabled
billing flags in the running containers. Private web health/login returned 200,
billing Checkout/webhook probes returned the expected disabled 503, and private
Admin rejected unauthenticated health access with 401. Worker readiness passed
in retention mode. See the [Stripe rollout record](production-launch-plan.md#stripe--salesmora-subscriptions)
for deployment IDs and remaining live acceptance. Runtime configuration adoption
is not evidence of signed webhook delivery or a successful live payment.

Routing preparation subsequently confirmed that the user created a public
Railway web domain on port 8080, while `salesmora.ai` still serves Squarespace.
The canonical app origin remains `https://salesmora.ai`, and billing remains
off. Replacing the apex with Railway is approved for preparation only, not DNS
execution; see the [routing procedure and rollback records](production-launch-plan.md#production-domain-routing-preparation--december-13).
With separate approval, the apex custom domain was registered on production
web port 8080. Railway requires `@` CNAME `6qfhdg0w.up.railway.app` and
the `_railway-verify` TXT value shown by `railway domain status`. Both are
required. The user subsequently applied the apex routing change: authoritative
DNS now resolves to Railway and its route status is propagated. The initially
missing ownership TXT record was subsequently added and its exact value verified
on both authoritative nameservers and public resolvers. Railway subsequently
confirmed ownership verified and the certificate valid. Public `/api/health`,
`/login` and `/` each returned HTTP 200 with successful TLS verification.
These checks do not prove authenticated workflows or live billing acceptance.
Retain the TXT record. Certificate retry is available only after issuance fails,
not during pending validation.
The user applied the canonical-root redirect and proxied `www` DNS change.
HTTP and HTTPS `www` probes return 301, preserve paths/query strings and reach
canonical login with trusted HTTPS 200 in one redirect. The user also removed
the stale apex `HTTPS` record advertising Squarespace IPv4 hints. Both
authoritative nameservers now return no TYPE65 answers; canonical health
and the path/query-preserving `www` redirect still pass trusted HTTPS checks.
Old hints may remain cached for their former two-hour TTL. See the routing
procedure above. Authenticated application acceptance remains outstanding,
and billing remains off.
The generated Railway address is not proof of canonical-origin authentication
or restricted access.

The December 13 public-copy release deployed web
`7afad221-9c79-462c-9923-b8cf9a3ddc64` from a fixed sanitized snapshot compared
against the running image. Public/auth/workspace support links now use
`info@karpukcreative.com` through the canonical `publicSiteLinks` source.
Login/registration notices are account-facing, with production-safe paid
registration copy and preserved Sandbox/Storybook warnings in their own modes.
Focused Node 22 tests, responsive browser checks, typecheck, lint and the web
build passed; live public/auth/legal page checks confirmed the new links and
absence of development notices. Email configuration and disabled billing
survived the rollout. This changed no DNS, variables, published legal documents
or other service deployments.

On December 14 UTC, the user approved public live billing activation while
leaving the existing workspace unchanged and without authorizing any purchase.
Only `BILLING_ENABLED` changed to `true`; production mode, disabled Sandbox,
live credentials/prices and other release gates were preserved. Existing-image
deployments succeeded in reconciliation-first order: worker
`8c47c103-04e0-48c9-9430-6ebf41034b64`, Admin
`53caa9cb-cbdd-4597-861f-fe5a6b38ae54`, then web
`3fd4e8de-56c9-484e-9b5a-9a72d60d7178`. Runtime flags/Node 22, worker readiness
without observed billing retries, public health/login/paid registration copy,
anonymous Checkout 401, unsigned webhook 400, unauthenticated Admin 401 and the
canonical `www` redirect all passed. Mail settings were preserved. No new source
was uploaded or payment submitted. Post-activation read-only checks still show
one workspace and no subscription rows, Checkout attempts or webhook events.
This supersedes the earlier disabled-billing records above, not the remaining
paid acceptance requirements.

An existing workspace created while billing was off may have no
`workspaceSubscriptions` row. The environment flag does not backfill that row
or force the Owner into initial Checkout. Review the supported upgrade path or
separately approve a paid-onboarding account/workspace; do not silently insert
rows or alter entitlements. Live customer/Checkout creation and an actual
purchase each require separate approval. The first replacement-workspace purchase
subsequently passed the initial acceptance checks below. Disabling the shared billing gate also
makes the webhook return 503 and stops worker billing processing; do not use it
as an isolated new-purchases pause once subscriptions exist. See the
[controlled acceptance and incident procedure](production-launch-plan.md#controlled-live-acceptance-sequence--initial-purchase-verified).

Later on December 14, the user confirmed intentionally removing the initial
account/workspace, then independently completed fresh registration and a genuine
Starter payment. Read-only DB/Stripe checks verified one active live subscription,
complete paid Checkout, a paid USD 514-cent invoice (499 subtotal plus 15 tax),
zero remaining balance and complete automatic tax. All three initial events
(`checkout.session.completed`, `customer.subscription.created`, `invoice.paid`)
were associated and processed with zero retries. The shared entitlement reader
confirms enforced Starter limits with no transition grace; recent worker logs
show no billing retry events. No financial or DB mutations were made during
inspection. Initial purchase acceptance passes, not the untested renewal,
plan-change, cancellation, recovery or duplicate-delivery lifecycle. Preserve the
paid subscription unless a change is separately approved. The replacement
account subsequently completed its verification link; read-only production
inspection confirmed persisted `emailVerified=true`, valid Owner membership and
the still-active Starter subscription. The user subsequently reported successful
sign-out/sign-in with no issue; browser/session re-entry was not independently
inspected. The user also confirmed password recovery through reset email/link,
password change and sign-in; this acceptance is user-reported. Invitation
acceptance remains pending and needs a separately approved multi-seat setup
because Starter permits one total seat. Do not upgrade or change entitlements
solely to run the test without approval.

On December 14, the user also reported that production Admin works after being
asked to test private-window access and MFA. This records user-reported
successful use, not independent proof of each Access/MFA policy or bypass
denial. Keep the documented private networking and separate Admin MFA controls.

The December 14 approved estimate/invoice rollout redeployed existing worker
`0e4f4cd1-c527-4c76-9823-62ab33564f39` first, then web
`a6f42952-6ba3-4595-bc0d-4397591b3bcc`; both succeeded. Web now has
`ESTIMATE_EMAIL_ENABLED=true`, `INVOICE_APP_ENABLED=true`,
`INVOICE_SHARING_ENABLED=true` and `INVOICE_EMAIL_ENABLED=true`. Worker has the
three sharing/delivery flags enabled and stays in retention mode, which starts
both processors. Startup events, Node 22 runtime flags, non-sending transport
preflight, health/auth, invalid public-token 404/private-no-store boundaries and
canonical routing passed. Billing remains active; Square and reports remain off.
No source upload, test customer paper, delivery record or email send was made.

The user superseded the workspace-only pilot on December 14 and selected a full
global production rollout, including environment-gated customer features.
Do not introduce a workspace-only invoice override for that rollout. Use Admin
`/flags` global changes with the required reason and MFA; do not update SQL
directly. Normal subscription limits, permissions and workspace integration
consent remain enforced. Allow up to 60 seconds for flag-cache expiry.
Controlled estimate/invoice inbox delivery and customer-paper acceptance remain
pending; enabled processors alone do not prove delivery. See the
[activation record](production-launch-plan.md#production-estimate-and-invoice-activation--december-14-2026).

The full global rollout target is not yet complete. Initial preflight found global
chat and estimate sharing enabled, invoice sharing and QuickBooks disabled, and
no narrower overrides. Web chat is disabled by environment, QuickBooks, Calendar
and Slack opt-ins are unset, and Reports and Square checkout still have
production/global code restrictions. Gmail and website capture require pilot
allowlists; website capture also lacks required independent secrets. Slack
delivery needs worker configuration beyond its web credentials. AI help
publication and marketing reconciliation retain their documented release
prerequisites. See the [global rollout record](production-launch-plan.md#full-global-production-rollout-request--december-14-2026).

The approved first implementation step removes Reports' staging-only condition
by reusing the existing explicit HTTPS staging/production application gate.
Development behavior and normal report/financial permissions are unchanged.
Node 22 validation passed all 34 authorization cases, targeted lint and the web
typecheck. After separate approval, production web deployment
`5b861f98-53de-486f-bb6d-706e169b9773` succeeded with
`REPORTS_APP_ENABLED=true` globally. Its clean 4,416-file source snapshot differs
from the previous web image only in the permission gate and its tests.
Runtime source hash and actual enabled Reports permissions match; invoice and
live billing gates remain intact. Public health returns 200, anonymous Reports
redirects to login, and overview/financial APIs return private/no-store 401.
Admin and worker were not redeployed. Authenticated browser acceptance remains
pending; this is not completion of the full global rollout.

The user then saved Invoice sharing and QuickBooks as Global / Enabled through
Admin. Read-only verification confirms all four Admin flags globally enabled
without expiry, no plan/workspace overrides, and both flags effective for the
existing Starter workspace. Invoice sharing no longer needs a special
workspace override. QuickBooks' web environment gate remains unset. Calendar's
saved configuration passes its non-network parser when simulated enabled, and
both integration tables exist; their web activation is the next approval step.
Slack still needs paired worker setup and confirmation of private credential
remediation described in the launch plan.

After separate approval, QuickBooks and Calendar web opt-ins were enabled and
the existing Reports-capable image redeployed as
`3d69ee30-99d3-46c3-bf2d-2795cf1f8d79`. Deployment and health passed.
Runtime checks confirm QuickBooks' actual release evaluator returns true,
Calendar configuration is valid, invoice sharing is globally enabled, and
Reports and production billing remain enabled. This did not authorize Google,
write a calendar event, generate an export or send mail; provider/user
acceptance remains pending.

The user deferred Slack client-secret replacement until the end of the rollout;
keep Slack disabled until that private remediation and paired worker setup are
complete. The next local Square change permits globally enabled checkout when
the optional workspace restriction is unset. Explicit provider/checkout/deposit
flags, per-workspace consent, location checks, billing and tenant isolation are
preserved. Existing queue processing already supports multiple workspaces.
Node 22 validation passed 21 Square tests, targeted lint and data/web/worker
typechecks. Read-only worker preflight found valid production configuration,
all required tables and zero Square connections or checkout records.
Square deployment and activation were approved, but the user redirected to Slack
before either was performed. Square remains off and its changes remain local.
The user requested help locating the production Slack app and replacing its
client secret. Do not inspect or capture secret-bearing Slack credential pages;
guide the user through private replacement.

The user then matched the production Slack app's Client ID, privately replaced
its client secret and deployed only that pending web variable change as
`a12d835d-7f95-4f06-827e-a237fa80307f` (SUCCESS). The user confirmed public
distribution activation and that an earlier text value was not a credential.
The worker fix starts explicitly enabled Slack in retention mode, adds a
content-free startup event and preserves graceful shutdown without starting AI
tasks. Node 22 passed 25 focused tests, lint and worker typechecking. A clean
4,417-file worker snapshot differs from the previous worker only in its entry,
Slack starter and new regression test; unrelated Square changes are excluded.
After explicit approval, only the dedicated Slack encryption key was copied
privately from web to worker. Worker deployment
`83423cc3-83a9-47b5-9e8c-31fba2b417fd` and existing-image web deployment
`34c556db-db5a-45fa-be8b-042336988303` both reached SUCCESS with Slack enabled.
Runtime checks confirmed matching keys/origins, valid configurations,
`WORKER_TASKS=retention`, matching worker source hashes, and both
`worker.slack_delivery_started` and `worker.ready`, with no related failure
events observed. Reports, QuickBooks, Calendar, invoice gates, all four global
Admin flags and live production billing remain enabled; Square and sandbox
billing remain off. Public health and anonymous authentication checks passed.
Read-only counts at activation were zero connections/deliveries. The user
subsequently confirmed that the Slack test message arrived, accepting the
normal-user OAuth connection and explicit test delivery. Automatic alerts still
require the user's **Enable integration** action; that action and a real
automatic alert have not been confirmed. No workspace was authorized or message
sent by the assistant.

After confirming Slack works, the user explicitly approved resuming global
Square checkout. Clean worker/web snapshots were compared against every running
source file and changed only `packages/data/src/integrations/square.ts` and its
test. The worker snapshot retained the deployed Slack fix; the web snapshot
retained Reports and the existing production billing implementation.
Node 22 revalidation passed all 21 Square tests and targeted lint.

Worker deployment `cef0cf94-285d-43c5-8116-cbd9a5cc025b` succeeded first, followed
by web deployment `a447b9ba-5a63-41e4-bdb2-b8399102f1fb`. Both now have
`SQUARE_ENABLED=true`, `SQUARE_CHECKOUT_ENABLED=true` and
`SQUARE_ESTIMATE_DEPOSIT_ENABLED=true`, with `SQUARE_ENVIRONMENT=production`
and no workspace rollout restriction. Matching Square applications, encryption
keys and origins were checked privately before deployment; no credentials
were changed. Runtime evaluators confirmed global checkout and deposits, and
the complete deployed source matched the respective 4,417/4,416-file snapshots.
The worker remains in retention mode with Slack started and worker readiness
logged; no Square, Slack or worker-startup failure events were observed.
Existing global release gates, live billing and public health/authentication
boundaries passed postflight. All three Square connection/checkout tables
remained empty at activation. The user subsequently confirmed completing the
live Square connection, selecting an active USD card-processing location,
testing the connection and saving settings. The user then reported successfully
creating an invoice, generating its Square payment link and sending the invoice
to the client. This accepts the reported invoice/link/delivery flow, not payment
collection or automatic reconciliation. Do not treat this client invoice as a
disposable test record or cancel it for cleanup. No account was connected, link
created or payment taken by the assistant.

The user also confirmed the Square app displays the $1 invoice, then approved
the next Gmail implementation step. Read-only preflight found matching Gmail
OAuth credentials and keyrings, valid active keys and the correct callback on
web and the dedicated service. Current web still rejects missing pilot lists;
the dedicated Gmail service has no deployment or AI key. Gmail account,
credential, readiness, eligibility and job tables exist and were empty.

The local Gmail change introduces explicit `CAPTURE_GMAIL_SCOPE=global` with
empty pilot lists, keeping scoped mode as the default. Web account availability
and OAuth use the same validated workspace policy. The dedicated worker
dynamically discovers connected workspaces and all their non-archived Gmail
sources, including drafts for publication readiness. Batches page past 100
workspaces and wrap; new connections need no restart. Shared mailbox fan-out,
fresh worker readiness, explicit source approval, new-mail-only eligibility,
tenant checks, paid plans and AI budgets remain enforced. Results still enter
supervised Intake Review, not automatic leads.

Node 22 passed 54 focused unit tests, data/worker/web typechecks, targeted lint
and 40 disposable local database groups. Global parsing regressions failed
before the change; database checks cover 101-workspace paging, account/readiness
binding and existing OAuth/ingestion safety.

The user separately approved preflight, deployment, global/task configuration
and private transfer of the existing AI key. Preflight found the never-deployed
Gmail service also lacked its database connection, app origin and runtime/build
settings. It now uses the existing regular worker's `salesmora_worker`
connection, not the web role, and the approved web AI key, transferred privately
without secret files/output. Existing Gmail OAuth credentials/keyrings were
preserved. Set `NODE_ENV=production`, `BETTER_AUTH_URL=https://salesmora.ai`,
`WORKER_TASKS=gmail`, `CAPTURE_GMAIL_SCOPE=global`, both Gmail flags true,
both tracing flags false and the worker Dockerfile build setting on that service.
Web also has global mode with its existing connection/delivery gates enabled.

Dedicated Gmail deployment `4f5250ae-b6a9-4f60-9a5b-5e8bf7add66c` succeeded
before web deployment `3ababebc-efcc-40e1-86b9-e6bdc708563c`. All 4,418 worker
and 4,416 web source files matched the clean candidates. Runtime checks verified
global configuration, matching OAuth/keyring/AI credentials and origin/callback,
the actual worker database role and `worker.gmail_delivery_started` plus
`worker.ready`. No related failure events were observed. The regular
Slack/Square worker remains `cef0cf94-285d-43c5-8116-cbd9a5cc025b`; all existing
global gates, live billing and health/authentication boundaries passed.
Gmail account/credential/readiness/window/job counts remain zero: the service is
idle, not proof of mailbox acceptance. No Gmail/model request was made by the
assistant. Normal-user connection, reviewed sample, explicit source publication
and a fictional new-message Intake Review test remain pending. Website forms
follow Gmail acceptance.

Google subsequently blocked the production Gmail consent flow: its production
OAuth project reported Testing and a branding/domain-ownership issue after
`gmail.readonly` was added. Google now reports production branding verified,
but the Gmail restricted scope remains unverified. At that checkpoint, production
was left unchanged at the user's request; restricted-scope verification and the
applicable security assessment remain launch gates.

On December 15, 2026, the user reported submitting the production Gmail OAuth
app for review and approved promoting only the newer Gmail fixes. Production web
deployment `b44e798a-79d1-407f-9c49-0407ba315a26` succeeded with the manual-only
subject/body example step, direct extraction with actionable errors, and the
bounded extraction repair previously tested on staging. The candidate preserved
the current production baseline and changed exactly 13 web/agent files, rather
than promoting older staging versions of unrelated features. All 124 focused
tests and web typechecking passed against that exact candidate under Node 22;
targeted lint passed. All 4,418 deployed source files matched the candidate.
Secret-safe configuration fingerprints matched before and after deployment:
no production environment settings or OAuth credentials were changed.
The Gmail worker already contained the current worker fixes and remained
`4f5250ae-b6a9-4f60-9a5b-5e8bf7add66c`; the regular Slack/Square worker remained
`cef0cf94-285d-43c5-8116-cbd9a5cc025b`. Neither worker nor Admin was redeployed.
Production HTTPS health returned `{"status":"ok"}`; unauthenticated Gmail
accounts and same-origin chat requests returned 401, and Lead Capture redirected
to login. Authenticated production extraction was not exercised during this
release. Review submission is not Google approval or completion of any required
security assessment; those gates remain outstanding.

For Google's review video, the user chose the existing Gmail development project
and created a separate staging OAuth client. With approval, staging web
`37c6e3d0-6846-49d4-9e55-64e2f030afd7` reused its existing image with a new
staging-only key and a single test-workspace connection scope. Credentials were
read privately from the downloaded client file and transferred through stdin.
At that checkpoint delivery remained disabled and no Gmail worker was deployed. The user granted
consent and a connected account with a current encrypted credential was
verified; production was unchanged. The development project's app name differs
from production and its consent screen displayed the staging host. Google's
verification instructions require matching app identity and demonstration of
the production project's clients; confirm with Google whether footage using the
separate development client is acceptable before submitting it.

The staging sample extraction then returned a clarification because the model
submitted empty structured fields, mappings and findings. The local agent now
attempts one separately budgeted, extraction-only repair with nonempty structured
arrays and the same source; existing authorization and evidence validation
remain authoritative. Focused mocked-provider tests exercise the failure, budget
and source boundaries. With user approval, staging web
`dd1a55f2-862a-47a1-9fc6-944910d89d2c` deployed a candidate reconstructed from
the complete 4,416-file running staging manifest with only the agent source and
its test changed. The deployed manifest, scoped Gmail settings, disabled
delivery, chat configuration, health and anonymous access boundary passed.
The user retried with a fictional sample, applied the suggestions, approved the
sample and saved the draft. This does not establish whether the repair request
was needed on that particular run.

The approved staging-only Gmail worker `e2e5fa76-a0c9-4d8c-a5ba-fc5a47264780`
uses the regular staging worker's database role and is scoped to the selected
test workspace and source. Its 4,416 source files match the reviewed staging
candidate; startup, database role and readiness heartbeat passed. Staging web
`d15cd41f-d531-470a-9ac3-86a260639858` then reused the existing image with the
same single-source delivery scope. Live checks confirmed the saved account
binding and fresh worker readiness, denied an out-of-scope source, and verified
health and the anonymous Gmail API boundary. The source remains a draft with no
open eligibility windows or message jobs. Production and the regular staging
worker remain unchanged. The user subsequently approved publication; the
staging UI reported the source active, and database checks confirmed one open
eligibility window and a fresh worker heartbeat. A subsequently sent,
uniquely marked fictional message was accepted and produced one awaiting-review
item with the expected name, email and service. Before approval it had no
decision or matching test lead. The user then approved creating the test lead;
the UI confirmed the decision and the database showed one matching lead and an
approved intake item. The original test email also included a real sender
signature, so use a signature-free fictional message when recording the video.
Google's verification and the review video remain pending.

For the verification demo, Railway ownership and TLS were verified for
`https://web-staging.salesmora.ai`. The production Google OAuth client retains
its production callback and also has the staging callback at this hostname.
With approval, staging web `305f9b53-f58e-4127-817b-12f54d92a96f` reused its
existing image with the production Gmail client credentials and the new staging
authentication origin. Health passed over HTTPS; the local resolver was still
caching an earlier negative DNS response, although public DNS resolved.
Production services and variables were not changed. Storing the production
client secret in staging expands its exposure.

The staging Gmail worker was stopped while the test account was reconnected:
refresh tokens are client-bound, and the callback can reuse the previous token
if Google omits a new one. Railway's `us-west2=0` removed the region override
and started a replacement instead of stopping the worker; the original
one-replica setting was restored and Railway's deployment stop operation was
used. One OAuth attempt failed without retaining a diagnostic reason; the next
reconnected the existing account. A private refresh verified its identity and
Gmail read-only scope with the production client. The worker's credentials and
origin were aligned with staging web, and the existing worker image was
redeployed as `db003b5e-2d0a-42d9-acad-bfb297c76c87`. Readiness and scoped
polling advanced with the source active, account connected and no mailbox
failure. A new end-to-end message test and Google verification remain pending.

The user later disconnected the test account and archived the original demo
source, then reconnected the account in a new draft, **Test Gmail Capture**.
With approval, the staging-only Gmail delivery scope was switched to that draft
in both worker `ddad5954-c894-4ac1-89d8-39c087d1e015` and web
`fc78afa1-96ed-45d9-bfac-6d924b88cd45`, reusing their existing images. Worker
readiness was fresh, and the deployed review configuration checks reported the
account, sample, and delivery ready. The new source remains a draft: publication
and a fresh end-to-end message test require review. The previous source remains
archived. Disconnect removes the local credential but retains the account record;
it does not itself revoke Google access.

The user subsequently requested Gmail delivery eligibility for future sources
across all staging workspaces. Staging web
`260d904a-3bcc-4db7-8186-2ded3944e35a` and Gmail worker
`674a0625-bde2-4a74-9264-f018e61d3d44` use a curated staging candidate
containing the previously reviewed global Gmail implementation. Both run in
global mode with the old workspace and source lists empty. Focused Node 22 tests
and data, worker and web typechecks passed; HTTPS health and web runtime
configuration passed. Source publication and lead review remain manual.
At verification, the current non-archived Gmail draft had no connected account,
so worker discovery and delivery readiness for that draft still require an
end-to-end check after connection. Website forms were not included.

A staging environment inspection unexpectedly exposed configuration values in
the assistant's session output. The temporary output file was deleted, but
deletion does not erase the session transcript. Inventory and rotate affected
credentials with approval, first checking privately whether any are shared with
production; do not reproduce the values in logs or documentation.

On December 15, 2026, staging web deployment
`a3860ae6-691f-4478-a87e-e335356cb732` shipped the manual-only Gmail example
step: subject and body are required, and extraction opens findings without
opening the assistant, or displays an error. Sample approval and publication
remain separate. The curated release changed only 11 Gmail-flow files from the
previous staging web source; all 4,419 deployed source files matched the release
manifest. Focused Node 22 tests and web typechecking passed before deployment.
Railway reported success, HTTPS health returned `{"status":"ok"}`, and the Gmail
accounts API returned 401 without authentication. Authenticated extraction was
tested locally, not repeated on staging. Gmail worker
`674a0625-bde2-4a74-9264-f018e61d3d44` remained unchanged and successful;
remote environment settings and production were not changed.

On Admin `/flags`, each **Change** button opens the shared editor below the flag
cards. The UI now focuses its heading and scrolls it into view, including
when selecting the same flag again; MFA and audit requirements are unchanged.
The approved Admin-only deployment
`b1229e6f-2818-4071-a3bf-6fcf42cddb33` succeeded. Its clean 4,416-file source
snapshot differs from the previous Admin image only in the canonical flag
component and its stories. Node 22 typechecking, lint and desktop/mobile
interaction checks passed; the running compiled fix and matching source hash
were verified. Public Access still redirects unauthenticated requests, and the
internal flags API returns 401 without authentication. Web and worker were not
redeployed; invoice sharing still evaluates false for the acceptance workspace.
Refresh an existing Admin tab to load the updated client.
The user subsequently confirmed the editor fix works; a fresh read-only check
still finds invoice sharing disabled for the acceptance workspace. Complete the
intended audited global rollout before claiming all features are available.

The staging IaC is
**staging-only**; production requires an independently reviewed configuration.
No GitHub auto-deploy is documented for staging. Before any remote action:

1. Confirm project, environment, service, source commit, reviewed migration set
   and change approval. Run `railway status`; inspect the applicable IaC plan
   without showing variable values. Stop on unexpected deletions or exposure.
2. Establish an off-volume backup appropriate to the environment. The user
   deferred production recovery procedures and isolated restore drills until
   after launch, so recoverability remains unverified. The current migration
   baseline is fresh-only and forward-only;
   historical ledgers need a separately designed upgrade. Never reset a shared
   database to make a deploy succeed.
3. For production, the initial one-shot migration completed and its temporary
   service was removed; see the
   [migration plan](production-launch-plan.md#5-production-database-migration-plan).
   Further migration images and deployments require separate review.
   The configured web pre-deploy command also runs migrations using
   `MIGRATION_DATABASE_URL`; retain and verify its idempotent behavior before
   web deployment. Provision/reapply roles separately using the
   [role procedure](database-roles.md#railway-rollout-staging-then-production).
4. Deploy the matching worker after schema success; coordinate old workers
   where job formats change. Deploy Admin/tunnel and optional services in the
   approved order. The service Dockerfiles use the repository root as context.
5. Verify `/api/health`, actual DB-backed login and workspace operations,
   worker readiness and task progress, provider delivery, authorization and
   alerts. Liveness alone does not prove dependencies. Record deployment IDs
   and non-sensitive evidence.

Use the approved deployment instructions for the target; a staging `railway
config apply` is not a production command. Do not run deployment actions as a
side effect of reading this guide.

## Administer and monitor

- **Monitoring inventory:** Healthchecks.io is the integrated provider for
  backup heartbeat alerts. On December 14 the user confirmed that there is no
  UptimeRobot account or integration; the earlier uptime-monitor proposal was
  not implemented. Verify the existing Healthchecks.io alerts rather than
  assuming a UptimeRobot monitor exists. External public-app HTTP uptime
  coverage still needs a separate decision/configuration; backup pings do not
  establish it. Do not provision another provider without approval.
  The app health endpoint indicates liveness only; it does not replace
  dependency, worker or backup monitoring. The project owner will check alerts
  and coordinate incidents Monday–Friday, 9 a.m.–5 p.m. Eastern Time. No
  backup incident coverage is planned for now; escalation procedures remain to
  be established.
- **Spend:** The production planning target is $50–$100/month, with a warning
  at $50. Provider coverage, aggregation and alert delivery still need to be
  configured and tested; the warning is not a spending cap.
- **Staff:** Through the protected Admin service, bootstrap/enroll only approved
  staff using `corepack pnpm admin:bootstrap -- <staff-email>` in the configured
  Admin service shell. The single-use URL is a secret. Use separate MFA, apply
  least-privilege roles and revoke staff/Access membership on departure. See
  [staff management](admin-staff-management.md) and [Admin staging](admin-staging.md).
  Initially only the project owner is approved for production Cloudflare
  Access. The owner confirmed successful production Admin sign-in on December
  12, 2026. Authenticated nonmember denial remains pending.
- **Workspaces/users:** Use Admin's audited user, workspace, suspension,
  ownership and support actions only with authorization. Validate target and
  consequences before confirming; use fictional records for exercises.
- **Flags/legal:** Admin rollout flags affect only wired checks and cannot
  override environment ceilings. Review enablement, scoped rollout and rollback
  with product/security; legal snapshots, notices and activation need separate
  approval. See [staging legal record](railway-staging.md#first-login-guide-and-legal-workflows--december-7-2026).
- **Worker:** In a Railway worker shell, run
  `cd /app/apps/worker && node --import tsx src/status.ts`. It reports a
  snapshot, not proof of progress. Monitor failed/old jobs, missing retention,
  repeated expiry errors, delivery backlogs, disk/Redis and provider errors;
  configure and test independent email alerts to `info@karpukcreative.com`.
  Monitoring for these conditions and the escalation procedure remain to be
  established.
  See [worker operations](worker-deployment.md).
- **Data requests/audit:** Review [account deletion](account-deletion.md) and
  [Admin audit](admin-audit-log.md); verify current storage/provider coverage
  rather than relying on older claims. Automatic off-database audit archiving
  is deferred until after launch; verify database audit logging and access
  controls. Database backups are not an immutable audit archive.
- **Email/providers:** Check provider delivery and rate limits, not just API
  acceptance. Investigate uncertain outcomes before retries to avoid duplicate
  sends or charges. Customer support uses `info@karpukcreative.com`; verify
  its presentation and delivery before launch. Use approved support access and
  minimal data.

## Backup, incident and recovery

The planned production policy is daily off-volume backups retained for seven
days, subject to legal and deletion-policy review. The backup service logged
a completed run on December 11, 2026. A user-provided R2 screenshot shows its
`database`, `manifest` and `complete` objects, but the bucket name is truncated;
object contents have not been independently verified. A user-provided
Healthchecks.io screenshot shows a healthy check with a recent ping consistent
with the run. The user reports receiving an integration test email; an actual
missed-backup alert has not been tested. After the screenshot exposed the ping
URL, the user reports rotating it, updating Railway and confirming a subsequent
backup ping. The user reports creating the
private Cloudflare R2 bucket `salesmora-production-backups` with Standard
storage and the Eastern North America location hint; its settings have not
been independently verified. Backup credentials and keys are configured in
Railway; independent verification of the first production backup remains outstanding.
The user confirmed the R2 token is restricted to that bucket; denial outside it
has not been independently tested.
The isolated backup image built for Linux AMD64, but its local emulated
startup failed inside esbuild/Go. Railway built a Linux AMD64 image and its
cron run logged a completion event.
The ARM64 image rejected missing configuration as expected. Keep application
traffic and imports disabled until the first backup and monitoring are verified.
The user also reports saving an R2 lifecycle rule named `expire-daily-backups`
that expires objects under `daily/` after seven days; it has not been
independently verified or tested.

On December 14, read-only Railway logs confirmed completed backups on December
11-14, latest at 08:01:15 UTC. Healthchecks.io shows the production backup check
up with an OK ping at 03:01 America/New_York that day, consistent with that run.
Its schedule timezone is UTC (`0 8 * * *`), grace is four hours, and owner-email
notifications are ON. The existing email integration is assigned to all three
checks, is ready to deliver and shows a prior delivered notification. The event
display timezone does not change the cron timezone. The placeholder and Sandbox
Square recovery checks both show no pings; they do not prove monitoring coverage.
No new test alert or heartbeat was sent and no settings changed. A genuine
missed-heartbeat/recovery test remains pending; use a separately approved test
check rather than stopping backups or spoofing production success.

The subsequent attempt to prepare an approved temporary alert-test check
stopped before creation: an automatic browser-tool response displayed the
three existing secret ping URLs despite attempted output redaction. Replace
those URLs privately; do not capture their values in chat, screenshots, source
or logs. The production backup replacement must retain UTC `0 8 * * *`,
four-hour grace and owner-email assignment, with the new URL stored only in
production `backup` service variable `BACKUP_HEARTBEAT_URL`. Verify adoption and
a successful backup heartbeat before retiring the old monitoring path. No
rotation, test-check creation, signal or alert was performed by the assistant.
The user later deferred URL replacement to continue other launch work.
Replacement and alert-test acceptance remain outstanding; do not assume the
displayed ping URLs have been retired.
Deleted customer data may remain in older backups after seven days; the user
accepts a slight deletion delay. Retention and overdue-deletion alerts require
implementation, verification and legal review; no strict maximum is proven. Restores
must not reintroduce deleted accounts, but restore-time deletion handling is
deferred until after launch.
Recovery keys will remain in Railway for now, without a separate vault; losing
those variables can make encrypted backups or files unrecoverable even if the
R2 copies survive.

The local [backup snapshot building block](../apps/worker/src/backup-snapshot.ts)
exports a database snapshot and inventories non-deleted file objects, excluding
temporary Admin exports. Run `pnpm --filter @salesmora/worker test:backup-snapshot`
under Node 22 against an isolated local `_test` database. The
[database dump building block](../apps/worker/src/backup-database.ts) streams an
encrypted PostgreSQL dump using that snapshot. Its `pnpm --filter
@salesmora/worker test:backup-database` rehearsal uses a disposable local
database and the PostgreSQL 17 Compose container.
[File verification](../apps/worker/src/backup-file.ts) and
[upload orchestration](../apps/worker/src/backup-upload.ts) are also implemented
locally. Run `pnpm --filter @salesmora/worker test:backup-upload` under Node 22
with local PostgreSQL, RustFS and the AWS CLI; it creates and removes disposable
test databases and buckets. No production backup has been verified in R2.
Lifecycle verification and overdue-deletion monitoring remain outstanding. The
[backup job runner](../apps/worker/src/backup-job.ts) sends a success heartbeat
only after verified uploads and distinguishes heartbeat failure from backup
failure; its tests mock the provider. Email integration delivery was tested, but
an actual missed-backup alert was not. Use the
UUID-based Healthchecks.io HTTPS ping URL and keep it secret.

The local [service runner](../apps/worker/src/backup-runner.ts) and
[Dockerfile](../infra/railway/backup.Dockerfile) package the job for a one-shot
process using Node 22 and PostgreSQL 17 `pg_dump`. A local image build and
configuration-failure check passed; Railway deployment
`45e3cda6-e8d4-4438-9ee8-174c4048a3b8` is built and scheduled. A run logged
completion and its expected objects appeared in the user-provided screenshot;
their contents and monitoring remain to be independently verified.
Run `pnpm --filter @salesmora/worker test:backup-role` under Node 22 against an
isolated local `_test` database to exercise the production role guard. The
guard rejects known table- and column-level write privileges and elevated
roles; passing it does not prove that a role can read every schema or that a
full backup is complete. `pnpm --filter @salesmora/worker
test:backup-role-migrated` creates a disposable local database and login,
applies the fresh migrations, and checks a `pg_read_all_data` role using the
PostgreSQL 17 Compose container. It checks read privileges, write denials,
snapshot inventory and sample public and Admin data in an encrypted dump; it
does not perform a full restore or verify production grants.
Review and test actual grants, row-level security and `pg_dump` access before
provisioning a production role.

A separate `pnpm --filter @salesmora/data test:backup-role-provision`
rehearsal creates disposable local roles and a database to test role creation,
duplicate rejection and rollback. Use a suitably isolated local PostgreSQL
cluster: `pg_read_all_data` grants access across the cluster, not just the
test database. The associated local-only `backup:role:local` command requires
`BACKUP_PROVISION_ENV=local-test`, `BACKUP_PROVISION_DATABASE_URL` pointing to
a separate localhost `_test` database, a unique `BACKUP_PROVISION_ROLE` of
the form `backup_provision_` plus 16 lowercase hex digits, and a
`BACKUP_PROVISION_PASSWORD` of 24–1024 characters. Supply credentials through
a protected environment, never command arguments or logs. It creates a
persistent local role; remove that exact test role when finished. It refuses
production unless the exact project, environment, `backup-provision` service,
owner, database, role and explicit confirmation match the production guard.
The production path ran once on December 11, 2026; the temporary service and
owner reference were removed afterward. Review server-side statement logging
before any future use of real credentials.

The runner requires `BACKUP_ENVIRONMENT=production`, `BACKUP_DATABASE_URL`,
`OBJECT_STORAGE_ENDPOINT`, `OBJECT_STORAGE_BUCKET`, `OBJECT_STORAGE_REGION`,
`OBJECT_STORAGE_ACCESS_KEY_ID`, `OBJECT_STORAGE_SECRET_ACCESS_KEY`,
`OBJECT_STORAGE_URL_STYLE` (`path` or `virtual`), `BACKUP_R2_ENDPOINT`,
`BACKUP_R2_BUCKET`, `BACKUP_R2_ACCESS_KEY_ID`, `BACKUP_R2_SECRET_ACCESS_KEY`,
`BACKUP_MASTER_KEY`, `BACKUP_KEY_ID`, `FILE_MASTER_KEY` and
`BACKUP_HEARTBEAT_URL`. Keys must be distinct canonical base64-encoded
32-byte values; preserve the existing file key and generate a separate backup
key. Configure secrets only after approval; do not copy staging credentials.
The runner requires a private Railway database host and an HTTPS Cloudflare
R2 account endpoint in production. Its `local-test` mode is restricted to
local test resources and must not be used for production backups.

Implement encrypted, off-volume database and object backups and preserve the
corresponding Railway-held keys and keyring versions. A dump on the database
volume does not protect against losing that volume. The user deferred the
independent deletion journal, recovery procedures and isolated restore drills
until after launch. Backups will therefore not establish recoverability or
prove RPO/RTO at launch. Do not restore to live service without a separately
reviewed recovery plan that prevents reintroducing deleted data. After launch,
plan an isolated full restore drill and monthly follow-up drills.

For an incident: identify the environment and owner; stop or narrow traffic
and disable affected feature/delivery flags where safe; preserve sanitized
evidence; investigate queue/provider state; escalate privacy/security incidents
through the approved process. Roll back to a known-compatible deployment or
forward-fix after checking schema and in-flight work. Do not blindly replay
external operations, restore over live data, delete volumes or roll back
forward-only migrations. Rotate exposed credentials using an approved plan
that preserves decryption and session recovery requirements.

## Further reading

- [Production launch plan](production-launch-plan.md)
- [Railway staging and release evidence](railway-staging.md)
- [Database roles](database-roles.md) and [worker deployment](worker-deployment.md)
- [Product roadmap](salesmora-product-roadmap.md) and [integration plan](integrations-plan.md)
- [Privacy and messaging baseline](privacy-and-messaging-baseline.md)
