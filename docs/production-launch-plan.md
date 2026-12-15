# Production launch plan

Status: living plan and rollout record; not a blanket authorization to provision
or deploy. Provider details are not a live inventory. Assign an owner and record
evidence for each remaining gate before proceeding.
See the [developer operations guide](DEV.md) for recurring procedures.

## 1. Agree on the launch scope

- **Staging as the blueprint:** The user directed us to mirror staging for
  production, including the application role and grant design, and to work
  through the rollout in consolidated phases rather than revisiting settled
  decisions. Use separate production data, credentials, endpoints and live
  provider configurations; retain intentional production differences and
  verify the resulting deployment and access before launch.
- **Launch intent (December 8, 2026):** General availability with every
  supported and available feature, including currently staging-only or
  sandbox-only capabilities such as Stripe billing, invoicing, estimates and
  Square. Address blockers rather than exclude those features. The initial
  target is the next couple of days, but full feature readiness takes priority
  over that date. Scope and timing remain subject to the individual release
  gates and acceptance evidence below.
- **Production hostnames:** Customer app `salesmora.ai`, Admin
  `admin.salesmora.ai`, forms `forms.salesmora.ai`. The user confirmed control
  of the domain and DNS and reports that the root is unused; the root should
  serve the application only. The user wants production integrations set up
  before enabling the customer app hostname; do not enable it for interim
  testing. Some end-to-end integration checks will require the hostname and
  remain pending until then. Verify existing DNS and the required routing
  before making changes.
- **Production data and region:** Start with a fresh, empty production
  database. Plan for Railway US East Metal in Virginia (`us-east4-eqdc4a`);
  confirm account availability and bucket locations during infrastructure review.
- **Database availability:** Start with a single production database and
  tested backups/recovery rather than a highly available cluster. Availability
  during an outage is not guaranteed by the recovery objectives.
- **Railway placement:** Use a separate production environment in the existing
  `salesmora` project, with production-specific services, data, credentials and
  reviewed infrastructure configuration. On December 10, 2026, the user
  approved and the pinned production infrastructure plan was applied. All
  planned resources are present; Redis and PostgreSQL are running.
  Application deployments, most variables, backups and integration setup
  remain outstanding.
- **Release workflow:** Use reviewed manual production deployments initially;
  automation, if adopted later, needs its own review and approval gate.
- **Transactional email:** Use the existing Resend account with a separate
  production sending domain, `mail.salesmora.ai`, and a restricted production
  key. The selected sender and reply-to are both
  `no-reply@mail.salesmora.ai`; replies are not monitored and may bounce
  depending on inbound configuration. This selection is for SalesMora
  transactional email; workspace customer messages such as estimates and
  invoices can use the workspace's business email as reply-to. Application
  support for the platform reply-to setting and end-to-end delivery remain
  pending. `mail.salesmora.ai` was added in Resend in North Virginia; the user
  added its DNS records and Resend reported the domain verified and Forge ready
  on December 10, 2026. No production sending key or delivery test is recorded.
- **Admin perimeter:** Use the existing Cloudflare account with a separate
  production Access application and tunnel. Initially allow only the user;
  identify and configure the exact staff identity and verify Access/MFA before
  launch. Additional staff access requires explicit approval. On December 12,
  the user reported that production Admin is completely set up. On December 14,
  after being asked to check private-window access and MFA, the user reported
  that the Admin system works. Successful use is user-reported; individual
  Access/MFA enforcement and bypass-denial checks were not independently
  inspected and are not certified by that report.
- **Provider accounts:** The user reports existing company accounts for
  OpenAI, Google Cloud, Stripe, Square, Slack, Mailchimp and Constant Contact.
  Reuse them where appropriate while creating separate production SalesMora
  apps/credentials. Availability, approvals, configuration and live-mode
  support still require verification.
- **Subscription prices:** The user approved monthly USD workspace prices of
  Starter $4.99, Standard $29 and Premium $49 for production. Creating live
  prices and implementing/testing live billing remain pending. Initial billing
  geography is US-only. The user requested Stripe Tax with tax added to listed
  prices and mentioned 6% sales tax. Stripe Tax determines actual tax from
  location, registrations and product taxability; do not hard-code 6% or
  assume it applies everywhere. Confirm the applicable registrations and tax
  classification before enabling live collection.
- **Google integrations:** Use separate production Google Cloud projects for
  Gmail and Calendar. Gmail's restricted-scope verification and applicable
  security assessment remain launch gates. The user confirmed Gmail is
  required at launch even if approval delays release or exceeds the budget
  target. Use the existing Google Analytics property referenced by
  `G-H1L2MW2Y43`; verify property access, configuration, privacy controls and
  production events before launch.
- **File uploads:** Enable uploads at launch without malware scanning; the user
  accepts the risk that malicious files can be stored and delivered. Scanning
  and quarantine are deferred enhancements, not configured protections.
  Security and legal review and the other upload controls still require
  acceptance before launch.
- **Audit archive:** Defer automatic off-database audit archiving until after
  launch. The previously selected isolated worker and dedicated R2 bucket
  remain the intended design. Verify database audit logging, access controls
  for launch; backups are not an immutable audit archive.
- **Recovery objectives:** Target at most 24 hours of data loss and one
  business day to restore service. These are goals, not proven capabilities.
  The user deferred disaster-recovery procedures, the independent deletion
  journal and restore drills until after launch while retaining daily backups
  in launch scope. Recovery and these objectives will therefore be unverified
  at launch, and data may be permanently lost after an incident.
  Use Cloudflare R2 for off-volume backups, subject to security and recovery
  review. The user selected daily backups retained for seven days, subject to
  legal and deletion-policy review. Deleted customer data may remain in older
  backups after seven days if deletion is delayed. The user accepts a slight
  delay, not an unlimited retention period; alert on overdue cleanup and
  complete legal review. Restores must not reintroduce deleted accounts, but
  restore-time deletion handling is deferred and not implemented. Do not
  restore to live service without a separately reviewed recovery plan. Keep
  recovery keys in Railway for now; no separate vault is planned. Loss of those
  variables can prevent recovery of encrypted data even when the R2 backups
  survive. Implementation and cost remain undecided.
- **Operations:** The user will monitor alerts and coordinate incidents during
  business hours, with team support. Support hours are Monday–Friday,
  9 a.m.–5 p.m. Eastern Time. Send operational alerts to
  `info@karpukcreative.com`; configure and test delivery before launch.
  Healthchecks.io is the monitoring provider actually integrated, with
  independent backup heartbeat alerts to the account-owner email. On December
  14 the user clarified that no UptimeRobot account or integration exists;
  its earlier selection was a plan, not completed setup. Do not direct
  operators to an assumed UptimeRobot monitor or provision another provider
  without a separate decision. The backup
  check and its assigned email integration were observed, and the user reports
  receiving a test email. December 14 inspection verified the backup check is
  up, its cron schedule is `0 8 * * *` in UTC with four-hour grace, and its
  owner-email notification channel is on. Missed-run alerts remain untested.
  External public-app HTTP uptime monitoring is not established
  by the backup heartbeat integration. The app health endpoint
  reports liveness, not database or worker readiness; monitor dependencies,
  jobs and backups separately. There is no backup incident coverage for now;
  the escalation procedure still needs to be established. Customer support uses
  `info@karpukcreative.com`; verify its presentation and delivery before launch.
- **Legal:** The user reports that the Terms of Service and Privacy Policy in
  the app are approved for production. Repository document data for
  [terms](../apps/web/src/features/public-site/terms-document/terms-document.data.tsx)
  and [privacy](../apps/web/src/features/public-site/privacy-document/privacy-document.data.tsx)
  is labeled version `2026-12-08`; verify the approved content against the
  active app documents and production snapshots before activation. Customer-data
  retention policy status is unknown; the selected backup retention also
  requires legal and deletion review.
- **Initial capacity and budget:** Expect 1–2 users at launch and plan for up
  to 1,000 user accounts. Prepare a cost estimate for 10, 100, 500 and 1,000
  users using reviewed usage assumptions. The monthly production planning
  target is $50–$100, not a hard spending cap or a guarantee at every scale.
  Warn at $50 in monthly production spending; how to aggregate providers and
  configure/test alerts remains to be determined. Plan for peak concurrency
  of 10% of registered accounts; this is an assumption, not a tested capacity
  or performance guarantee.

### Preliminary monthly cost model

Provisional by user decision, USD, using public prices checked December 8, 2026; not a
quote, capacity guarantee or complete operating budget. Agreed traffic
assumptions: 60% of registered accounts active monthly, 10 active days per
active user, 5 assistant turns per active day, 25 transactional emails per
active user per month, 100 MB retained files per registered account and 10%
simultaneous users at peak. These are planning assumptions, not measurements.

| Registered accounts | Monthly active | Peak users | Assistant turns/month | Emails/month | Retained files |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 6 | 1 | 300 | 150 | 1 GB |
| 100 | 60 | 10 | 3,000 | 1,500 | 10 GB |
| 500 | 300 | 50 | 15,000 | 7,500 | 50 GB |
| 1,000 | 600 | 100 | 30,000 | 15,000 | 100 GB |

| Accounts | Illustrative Railway production | Assistant model calls | Resend | Partial monthly total |
| ---: | ---: | ---: | ---: | ---: |
| 10 | $51.27 | $0.45 | $0 | $51.72 |
| 100 | $83.15 | $4.50 | $0 | $87.65 |
| 500 | $176.75 | $22.50 | $20 | $219.25 |
| 1,000 | $301.50 | $45.00 | $20 | $366.50 |

How to reproduce and interpret:

- Railway assumes a Pro workspace ($20/month including $20 usage credit), not
  an additional $20 on top of usage. The illustrative full-month aggregate
  resource inputs are respectively **4, 6, 12, 20 GB average RAM**;
  **0.4, 0.8, 1.8, 3.0 average vCPU**; **20, 40, 100, 200 GB of used
  PostgreSQL/Redis volumes**; and **5, 20, 100, 200 GB service egress**.
  Add the retained object storage from the first table. These are hypothetical
  totals across the production services, not measured allocations or a
  supported sizing prescription. Compute: RAM × $10 + vCPU × $20 + used
  volume GB × $0.15 + egress GB × $0.05 + object GB × $0.015; the usage
  exceeds the included credit in every example. Check actual billing and
  limits; Railway bills consumed resources, not peak capacity. Production
  estimate excludes a separately running staging environment.
- Assistant estimate assumes **10,000 input and 1,000 output tokens per
  user-visible turn across all model calls**, no cache discount, using the
  current `gpt-6-luna` standard short-context rates of $0.10/million input
  and $0.50/million output tokens. This unmeasured assumption gives $0.0015
  per turn; planning, tool calls, conversation history and retries may raise
  token use. Measure provider usage before budgeting.
- Resend Free allows 3,000 emails/month but only 100/day; the 10- and
  100-account rows assume daily traffic stays within that limit. The other
  rows use Pro at $20/month for 50,000 emails. Registration bursts and
  customer-facing workflow/estimate/invoice messages can exceed these
  assumptions and require Pro earlier.
- **Not included:** off-volume database/object backups and restore drills,
  monitoring/alerts, staff identity or Cloudflare paid features, staging,
  taxes, support/labor, domains, marketing providers, Stripe/Square
  transaction or subscription fees, Gmail extraction and other non-chat AI,
  embedding/corpus publication, provider overages and high availability.
  Therefore the partial totals must not be used as a launch budget.

Sources: [Railway pricing](https://railway.com/pricing),
[volume billing](https://docs.railway.com/volumes/reference#pricing),
[OpenAI API pricing](https://developers.openai.com/api/docs/pricing),
[Resend pricing](https://resend.com/pricing) and
[Stripe pricing](https://stripe.com/pricing). Verify rates, eligible plans,
actual resource metrics and production load-test results before committing.

### Independent backup storage comparison

The user selected R2 subject to security and recovery review and Railway-only
recovery-key custody for now. The user reports creating the private
`salesmora-production-backups` bucket with Standard storage and the Eastern
North America location hint; its settings have not been independently
verified. Restricted credentials and a complete backup solution remain pending.

| | Cloudflare R2 | Amazon S3 |
| --- | --- | --- |
| Account and operation | Existing Cloudflare account may be reused; separate private bucket and restricted backup credentials. Same provider as Admin Access, but independent of Railway. | Requires an AWS account if none exists; separate private bucket and restricted backup credentials. Independent of Railway and Cloudflare. |
| Cost | Standard storage currently $0.015/GB-month for subscriptions started before January 1, 2027; changing to $0.0185 on March 15, 2027 for existing subscriptions. New subscriptions from January 1 use $0.0185. First 10 GB-month free across applicable usage; operations may be billed. Direct R2 egress is free; Railway egress may still be billed. | S3 Standard in US East (N. Virginia), `us-east-1`: $0.023/GB-month for the first 50 TB, $0.005 per 1,000 PUT/COPY/POST/LIST and $0.0004 per 1,000 GET requests. Transfer and other charges depend on use; archive tiers may delay recovery or charge retrieval fees. |
| Protection | R2 bucket lock rules can block object deletion and overwriting for a specified period, but authorized administrators can remove rules. Isolate rule-management credentials and verify the actual threat model. An East North America location hint is best-effort, not a residency guarantee. | S3 Object Lock protects versioned objects and offers governance and compliance retention modes. Review the selected mode and reconcile retention with deletion requirements. |
| Implementation | Likely easier initially: the company already has Cloudflare, the repo has an S3-compatible file adapter and locally tested R2 audit primitives. Those primitives are for audit, **not an existing production database/file backup**. Shared Cloudflare account increases common-account risk with Admin Access. | The same AWS SDK/S3-compatible foundation can be used, but account setup, IAM, bucket policy and Object Lock configuration may add work if AWS is new to the team. No complete S3 backup pipeline exists here either. Separate AWS account reduces shared-provider/account dependency. |

Example only: 100 GB-month of R2 Standard backup data with the full 10 GB
free allowance available costs $1.35 at $0.015, or $1.67 at $0.0185 after
rounding. The same 100 GB-month in S3 Standard US East (N. Virginia) costs
approximately $2.30 before any eligible AWS credits or free allowances.
Requests and transfer are additional where applicable.
Actual retained backup size is not the same as live file size: database
snapshots, historical versions and retention can multiply it. Compare both
providers using the same actual data volume, backup frequency, retention and
restore drill. Keep encryption keys in Railway, separate from the backup account;
loss of the Railway variables can prevent decryption.
Sources: [R2 pricing](https://developers.cloudflare.com/r2/pricing/),
[R2 location](https://developers.cloudflare.com/r2/reference/data-location/),
[R2 bucket locks](https://developers.cloudflare.com/r2/buckets/bucket-locks/),
[S3 pricing](https://aws.amazon.com/s3/pricing/),
[AWS US East public price list](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonS3/current/us-east-1/index.json) and
[S3 Object Lock](https://docs.aws.amazon.com/AmazonS3/latest/userguide/object-lock.html).

### Backup design for review

The user approved daily backups for launch and deferred recovery procedures,
the independent deletion journal and restore drills until after launch.
Local implementation has begun; production provisioning and deployment have
not been approved or performed:

1. Add a dedicated, short-lived Railway cron service with a separately scoped
   database read role and storage credentials. Produce a full PostgreSQL
   backup and full copies of required encrypted file objects daily in the
   private R2 bucket, as selected by the user. Preserve all relevant encryption
   key versions in Railway. Determine
   the privileges needed to include application and Admin data; do not assume
   the runtime roles can read the entire database.
2. Coordinate database snapshots with file writes and deletions so every
   committed backup contains the corresponding file versions, thumbnails and
   originals. Publish a verified manifest only after the complete backup has
   succeeded; alert on failures, missing runs and excessive backup age. Assess
   Redis queues and other state separately rather than assuming they are
   recoverable from PostgreSQL.
3. Configure and monitor seven-day retention, including incomplete uploads
   and failed cleanup. R2 lifecycle deletion is asynchronous and typically
   occurs within 24 hours after expiration; the user accepts a slight delay.
   Alert on overdue cleanup and complete legal review before making a deletion
   promise; no strict maximum is established.
4. **Post-launch:** Design independently recoverable, durable account, workspace and file
   deletion records with a crash-safe publication protocol. Before exposing any
   restored data, apply all relevant records newer than the backup and fail
   closed if their completeness cannot be proven. The current deletion
   requests and file deletion markers are in PostgreSQL; losing the primary
   database can also lose deletion records newer than a backup. Review and
   implement the missing file/object deletion handling, including originals,
   before treating deletion recovery as complete.
5. **Post-launch:** Restore only into isolated database and object storage with external
   integrations disabled; check schema, data, object decryptability, deletion
   handling and recovery timing. Plan a first drill and subsequent monthly
   drills after launch. A daily schedule and one-business-day restoration are goals,
   not demonstrated guarantees.

Railway can skip a scheduled run if its previous run remains active, so
independent missing-backup alerting is required. See
[Railway cron jobs](https://docs.railway.com/cron-jobs) and
[R2 object lifecycle behavior](https://developers.cloudflare.com/r2/buckets/object-lifecycles/).

#### Backup-only technical proposal

- Run a separate Railway cron service at the user-approved 08:00 UTC daily
  (3 a.m. Eastern in standard time, 4 a.m. in daylight time). Use a PostgreSQL
  17-compatible `pg_dump`; encrypt its output while streaming to R2. The dump
  covers one database, not PostgreSQL cluster-wide roles; document separate
  role provisioning. The current local-only backup script is not a production
  pipeline.
- Generate the database dump and file inventory from the same exported
  PostgreSQL snapshot. Copy each required encrypted original, thumbnail and
  HEIC original into that run's separate R2 prefix. Since object storage is
  not part of the database transaction and existing thumbnail keys can be
  overwritten, verify that each copied object's authenticated encryption
  matches the keys from that snapshot. Missing, changed or unverifiable
  objects fail the run; retry within bounded limits and alert. Validate this
  approach against all file states and storage consumers before implementing;
  it does not prove a restore will work.
- Exclude temporary Admin workspace-export objects, as selected by the user.
  Their database records remain in the database dump, so a future recovery plan
  must invalidate or recreate the missing temporary exports before serving
  them. Do not retain these objects beyond their own expiration through backups.
- Use a separate backup-encryption key, distinct from file and integration
  keys. Store secrets only in Railway. Encrypt sensitive manifests, record
  checksums and publish a completion marker only after all uploads and
  integrity checks succeed. Never log data, credentials or sensitive object
  names.
- Give the service a dedicated read-only database role with tested access to
  every required schema, live-file read access, and an R2 token restricted to
  the backup bucket. The user confirmed the token is restricted to that bucket;
  denial outside it has not been independently tested. Write access permits
  deletion, so review retention cleanup permissions and compromise risk.
- The user reports saving the R2 lifecycle rule `expire-daily-backups` for
  prefix `daily/`, expiring objects after seven days. On December 11, 2026,
  user-provided screenshots showed an enabled rule with that prefix and
  seven-day setting; the user identified the bucket as
  `salesmora-production-backups`. The restricted token cannot read lifecycle
  settings and actual expiration remains untested. Monitor overdue deletion and incomplete
  multipart uploads. R2 deletion is asynchronous; a slight delay is accepted,
  but no strict maximum is established. Objects in a run may expire at
  different times, so marker existence alone is not proof that every object is
  still present. Legal wording and the independent backup-freshness and cleanup
  alert mechanism remain open.
- Full daily copies are simpler but consume approximately seven times the
  unchanged live file size at steady state, plus database, metadata and
  incomplete-run overhead. Actual R2 storage/operation costs and Railway
  transfer/compute charges must be measured and monitored.

The first local building block, [backup-snapshot.ts](../apps/worker/src/backup-snapshot.ts),
exports a read-only database snapshot and inventories non-deleted file objects
against it, including thumbnails and HEIC originals. It intentionally does not
inventory temporary Admin exports. An isolated local PostgreSQL rehearsal checks
snapshot consistency, pagination and failure handling. The local
[backup-database.ts](../apps/worker/src/backup-database.ts) building block
streams a PostgreSQL dump through envelope encryption using that snapshot.
Its isolated PostgreSQL 17 rehearsal checks the archive contains snapshot data
and excludes later changes. The local
[backup-file.ts](../apps/worker/src/backup-file.ts) building block streams
file ciphertext while authenticating it against the snapshot's file key.
A failed stream can have written partial bytes, so the future upload
orchestrator must clean up failures and must not publish a completion marker
until all authentication and uploads succeed. The local
[backup-upload.ts](../apps/worker/src/backup-upload.ts) orchestrator performs
that cleanup and checks uploaded objects before publishing a completion marker.
Its isolated PostgreSQL/RustFS rehearsal covers a successful upload and
authentication-failure cleanup. Lifecycle expiration and overdue-deletion
monitoring remain unverified. The
[backup-job.ts](../apps/worker/src/backup-job.ts) runner sends a success
heartbeat only after the backup completes and retries failed requests; its
tests mock Healthchecks.io. The production alert has not been tested.
The [service runner](../apps/worker/src/backup-runner.ts)
and [Dockerfile](../infra/railway/backup.Dockerfile) have passed a local build,
configuration-failure check and isolated role-guard rehearsal. The role guard
does not establish complete read access or bypass row-level security; review
the real schema and test `pg_dump` permissions before provisioning the role.
Railway reports that deployment `45e3cda6-e8d4-4438-9ee8-174c4048a3b8`
built successfully for Linux AMD64 on December 11, 2026. Its `backup` service
has one replica, a daily 08:00 UTC schedule and no automatic restart. An
off-schedule run on December 11 logged `backup.completed` with zero files.
A user-provided R2 screenshot shows the `database`, `manifest` and `complete`
objects in that run's prefix; the bucket name is truncated in the screenshot.
Object contents have not been independently verified. A user-provided
Healthchecks.io screenshot shows the backup check healthy with a recent ping
consistent with the run. The user reports receiving a test email from the
email integration; an actual missed-backup alert has not been tested. The
screenshot exposed the secret ping URL. The user reports rotating it, updating
Railway, and confirming a subsequent backup ping to the new URL.
The exact deployed source has not been independently verified.
Production backup credentials are configured. The
[developer guide](DEV.md#backup-incident-and-recovery) lists the runner's
required variables.

#### Backup access and credential plan for review

This is a proposal, not authorization to create roles, credentials or services.
Production migrations have run, but production backup access and grants remain
unverified. Review the role-provisioning plan and the actual migrated schema;
test the complete proposed access against an isolated, fully migrated database.

1. **Database identity:** create a dedicated login, tentatively
   `salesmora_backup`, with a new independent password, no ownership, no
   application-role membership and no superuser, role creation, database
   creation, replication or row-level-security bypass privileges. Connect
   only over Railway's private network. Do not put an owner or migration
   credential in the backup service. The backup must read all required
   database data, including sensitive Admin identity and audit tables; treat
   this credential as highly sensitive, not as a normal application role.
2. **Read coverage:** the user selected PostgreSQL's `pg_read_all_data` for
   further development, subject to database-access review; this is not approval
   to provision it. It automatically covers future objects. Explicit schema,
   table and sequence grants would be narrower but require reliable grant
   maintenance for each object owner. Membership
   in `pg_read_all_data` is cluster-wide: it can expose data in any database
   the login can connect to, including through `PUBLIC` connection privileges.
   The user accepts the backup login having read access to the existing
   `postgres` and `template1` databases; the proposed connection restriction
   below will not be pursued now. Review access to any future databases
   separately. Test a full
   `pg_dump` and exported-snapshot inventory against
   all migrated schemas, including `public` and `admin`. A disposable local
   fully migrated database rehearsal passed with `pg_read_all_data`: it checked
   table and sequence read privileges, no enabled row-level security, file
   inventory, and sample `public` and `admin` data in an encrypted dump.
   This is not a production grant review or a restore drill. Review large objects,
   extensions, sequences and newly added schemas. The dump does not contain
   cluster-wide roles. `pg_read_all_data` does not bypass row-level security;
   investigate any enabled or forced policies and fail rather than accept a
   silently partial backup. Reassess coverage after schema changes.
   A read-only production catalog inspection on 2026-12-11 found direct
   `PUBLIC` `CONNECT` grants on `salesmora_production`, `postgres`, `template1`
   and `template0`; the first three allow connections and `template0` does not.
   A future backup login would therefore be able to connect to the first three
   under current settings. No backup login was created and no grants changed.
   Review the cluster-wide exposure and any effects on existing or future
   services before changing `PUBLIC` grants.
   A subsequent read-only schema inspection found no non-extension tables,
   views, sequences or routines in `postgres` or `template1`; each reported
   only the `plpgsql` extension. This is a point-in-time metadata check, not a
   complete inventory of every possible database object. The current backup
   dumps only `salesmora_production`; it does not dump these databases or
   PostgreSQL's cluster-wide roles.
3. **Write-denial gate:** test table- and column-level writes, schema/database
   creation, role membership, sequence mutation and callable privileged
   functions. The local guard checks table- and column-level privileges,
   including effective `PUBLIC` grants; its isolated rehearsal covers
   column-level `INSERT`, `UPDATE` and `REFERENCES`. Inventory effective `PUBLIC` privileges and
   `SECURITY DEFINER` functions on the migrated database. Resolve conflicts
   explicitly without weakening application permissions or the guard merely
   to pass. Passing the guard alone does not prove complete access or safety.
4. **Live files:** use a separate credential restricted to reading the
   production files bucket; the backup code fetches known object keys and
   must not write or delete live files. Confirm Railway's actual credential
   scoping and verify both allowed reads and denied writes/deletes. If the
   provider cannot enforce that separation, review the compromise risk and
   an alternative before creating the credential. On December 11, 2026, the
   user accepted proceeding with Railway's broader bucket credential if a
   separate read-only credential is unavailable. A compromised backup service
   could therefore write or delete live files.
5. **R2 backup bucket:** use a different credential restricted to the backup
   bucket. The current implementation uploads objects, reads them back for
   verification, and deletes incomplete objects on failure; multipart uploads
   also require the provider's corresponding upload and abort operations.
   The user confirmed the token is restricted to the backup bucket. A probe
   verified object read, write and delete; denial outside the bucket has not
   been independently tested.
   A credential able to delete incomplete objects may also be able to delete
   completed backups; provider scope and any prefix restrictions must be
   verified, not assumed. The user accepted this risk on December 11, 2026;
   these backups are not immutable. Overdue-deletion monitoring needs its own
   separately reviewed access.
6. **Keys and lifecycle:** preserve the existing production file key; generate
   a distinct backup master key and key identifier, and protect the
   Healthchecks.io URL. Keep secrets out of source, chat and logs. Review
   rotation and retention of every key needed for existing ciphertext before
   changing one. Credentials, keys and the cron service require separate
   approval, as do the first real backup, alert test and associated charges.

Next, review the local role rehearsal and remaining access risks before
preparing any production changes.

#### Backup database role provisioning sequence

The existing
[role provisioner](../packages/data/src/db-roles.ts) does not provision a
backup role. The separate [backup provisioner](../packages/data/src/backup-role-provision.ts)
now has explicit production target guards. On December 11, 2026, the approved
one-shot provisioner created `salesmora_backup`. A private login succeeded;
catalog checks showed the intended role flags and `pg_read_all_data`
membership, no unreadable or writable non-system relations, and no
inaccessible or writable non-system schemas. The temporary provisioner and
its owner-credential reference were removed. The production dump and full
backup remain to be verified.

The isolated backup release built for Linux AMD64, and the same source passed
36 focused tests and a local PostgreSQL/RustFS upload-and-cleanup rehearsal
under Node 22. Its native ARM64 image rejected missing configuration as
expected. The AMD64 image instead encountered esbuild/Go runtime failures
under local emulation; the cause and native AMD64 startup remain unverified.
Do not treat the image as production-validated or enable traffic until the
backup and monitoring gates are complete.

1. **Prepare locally:** design a dedicated, fail-closed provisioner, following
   the existing provisioner's secret-handling pattern. It must explicitly
   target the intended environment and database, reject an unexpected
   existing role instead of silently altering it, accept a newly generated
   password without printing it or placing it in shell arguments, and use
   properly escaped role DDL. Create the role and grant in one transaction
   where possible. Test failure and cleanup paths against disposable local
   databases and roles under Node 22. The local-only implementation validates
   the target, rejects existing roles and creates the role and grant in one
   transaction. Its isolated rehearsal checks read access, denied writes,
   duplicate rejection and rollback after a failed grant. Production targeting
   requires the exact project, environment, service, owner, database, role and
   explicit confirmation; the production path was executed once as noted above.
   Membership in `pg_read_all_data` applies cluster-wide even in local tests,
   so use only a suitably isolated test cluster and promptly remove test roles.
2. **Before production:** review the applied application migrations and
   recheck the production schema, role names, memberships, effective `PUBLIC`
   privileges, row-level security and privileged functions. Confirm
   that the backup login does not already exist. Review any changes from the
   locally rehearsed schema; do not broaden permissions merely to pass.
3. **Provision only after explicit approval:** from an approved private
   provisioning context, use the reviewed tool with the owner credential and
   a new independent password stored as a secret. Create `salesmora_backup`
   as `LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION
   NOBYPASSRLS`, without object ownership or application-role membership,
   and grant only membership in `pg_read_all_data`. Confirm connection to
   `salesmora_production`; leave existing `PUBLIC` database grants unchanged.
   The role may create temporary objects if the database's existing `TEMP`
   privilege permits it; this plan does not revoke that privilege.
4. **Verify without changing production data:** establish a new private
   connection as the backup login. Run the role guard and inspect effective
   flags, memberships, object ownership, table/sequence read privileges,
   row-level security and relevant write privileges. Do not execute test
   writes against production data. Confirm required schemas and file inventory
   are readable without logging customer data. Verify privileges against the
   real migrated schema; the local encrypted-dump rehearsal is not production
   evidence. Review large objects and extensions separately.
5. **Handoff and failure:** put only the backup-role connection in the
   separately approved backup service, not the owner credential; restrict
   access to its Railway variables. If verification fails, stop and investigate.
   Review a rollback that disables the new login and revokes its membership;
   do not drop pre-existing roles or alter application grants. The user approved
   the initial backup and monitoring test as part of the backup phase.

The proposed role can read sensitive production and Admin records. Database
roles and Railway-held encryption keys are not included in the database dump;
protecting and recovering them remain separate outstanding work.

#### Database connection restriction proposal

**Not being pursued now:** after reviewing the access scope, the user accepted
the backup login's read access to `postgres` and `template1`, and confirmed
that application roles' inherited connection access is also accepted.
No `CONNECT` privileges have been changed. The
following proposal is retained for future review, not authorization to act.

- A read-only catalog check on 2026-12-11 found one non-system login,
  `salesmora`, which is a superuser and can connect to all three connectable
  databases. The only observed connection was the inspection itself. This is
  a point-in-time observation, not proof that future Railway tools, monitoring
  or integrations will not need another login.
- Tentatively revoke only `PUBLIC` `CONNECT` on `postgres` and `template1`;
  leave `salesmora_production` unchanged. The owner/superuser retains access;
  other roles would require a direct or inherited grant. Review Railway's
  operational requirements and future service identities before doing this.
  Do not disable connections to a database or terminate active sessions.
- First rehearse the exact change in an isolated local cluster with disposable
  databases and roles. Verify new connections succeed for the application
  database and an authorized operator, and are denied for the backup login to
  both restricted databases. Check effective privileges, inherited grants,
  and real new connections; existing sessions are not a sufficient test.
  Verify that the backup login has no other role membership or direct grant
  that restores access.
- Before any production change, recheck database names, ACLs, login roles,
  memberships, sessions and operational dependencies. Review the exact
  transaction, verification and rollback commands, then obtain separate
  approval. Verify fresh authorized and unauthorized connections afterward,
  without exposing credentials. Stop on any unexpected access or outage.
  If rollback is needed, restore the reviewed prior grants only; reopening
  `PUBLIC` access reintroduces the broader backup-read exposure.
- New PostgreSQL databases receive default database-level privileges rather
  than copying `template1`'s grants. Inventory and restrict any new database
  before creating it or granting the backup login access, and monitor for
  database or ACL drift. Reassess after upgrades and role changes. See
  [PostgreSQL template database behavior](https://www.postgresql.org/docs/17/manage-ag-templatedbs.html)
  and [privilege inheritance](https://www.postgresql.org/docs/17/sql-revoke.html).

#### Proposed implementation steps

1. **Backup consistency design:** resolve races among snapshots, object writes,
   removals and interrupted runs, including thumbnails and HEIC originals.
   Review the design before coding. Review current live file-removal and
   workspace-purge gaps separately; deferring recovery does not approve
   incomplete customer data deletion.
2. **Local implementation and tests:** add backup operations, encrypted
   streaming, integrity-checked manifests and retention cleanup. Test
   interrupted and concurrent runs, missing objects, inaccessible storage,
   incomplete backups and failed cleanup using disposable local data and
   isolated storage; document required PostgreSQL permissions and key versions.
3. **Infrastructure and credentials:** separately review a Railway plan for a
   dedicated scheduled service and its cost. Provision a backup database role
   and separate least-privilege live-file and R2 credentials only after their
   required operations are established. Do not copy staging secrets. Configure
   encryption keys, timeout and independent backup-freshness alerts without
   exposing secret values.
4. **Retention verification:** independently verify and test the user-reported
   seven-day lifecycle and configure failure escalation, including provider
   delays. Complete legal review before promising a maximum retention period.
5. **Production backup verification:** after explicit deployment approval,
   verify encrypted backup creation, matching object manifests, retention and
   alert delivery. These checks do not prove recoverability.
6. **Post-launch recovery:** design and implement the independent deletion
   journal and crash-safe completeness checks; review isolated restore and
   integration reconciliation, conduct a full drill, measure RPO/RTO and
   establish subsequent monthly drills. Do not expose a restore until deletion
   handling is proven safe.

- [ ] Choose the initial customer features, launch date, public app/Admin/forms
  hostnames, region, expected traffic, support owners, budget, RPO/RTO and data
  retention. Confirm domain ownership and DNS control.
- [ ] Decide whether launch requires paid subscriptions, customer estimate
  delivery, invoicing, reporting, public capture, Gmail, AI/help, file uploads,
  Admin exports or marketing/payment integrations. The limitations below may
  make a chosen feature a release blocker, not a configuration task.
- [ ] Obtain security, privacy, legal and product approval for the scope,
  incident response, customer support, terms/privacy snapshots and data
  processing agreements. Record accountable operator and approver per step.
- [ ] Review the current release commit, feature flags, dependencies and pending
  migrations against the actual target; historical staging records are not a
  statement of current production status.

### Known release blockers and limitations

| Area | What must be resolved before including it |
| --- | --- |
| Live subscription billing | Production billing is enabled on web/worker/Admin; Sandbox remains disabled. The user completed a real Starter purchase on December 14. Read-only checks verified paid Checkout/invoice, automatic tax, processed signed webhook events and enforced Starter entitlements with one subscription. Renewal, changes, cancellation and recovery acceptance remain outstanding. The earlier unpaid account/workspace was intentionally removed before fresh onboarding. See [Stripe production configuration](stripe-local-checkout.md#production-configuration). |
| Estimates, invoices and reports | Production invoice app/sharing/email and estimate sharing/email environment gates were approved and enabled December 14; worker processors and public-route boundaries passed. The user replaced the workspace pilot with a full global rollout and saved all four Admin flags globally enabled with no narrower overrides. Reports production support and the QuickBooks web gate were deployed and globally enabled. Actual customer-paper/email, authenticated Reports and QuickBooks importer acceptance remain outstanding. See [staging release](railway-staging.md#invoice-and-reporting-staging-release--december-2-2026) and [estimate email](estimate-staging-email.md). |
| File uploads | The active [file processor](../apps/worker/src/file-processing.ts) does not call a malware scanner, despite older setup documentation describing ClamAV. The user chose to launch uploads without scanning and defer scanning and quarantine. Review and approve the resulting risk and verify logging, storage recovery, deletion and authenticated upload/download end to end. A ClamAV container alone does not provide scanning. |
| AI help | The knowledge publisher is explicitly staging-only; production corpus publication and verification need a separately reviewed implementation. Chat requires privacy, cost, permissions, streaming and incident controls; enable only after acceptance. See [knowledge publication](staging-knowledge-publication.md) and [worker operations](worker-deployment.md). |
| Audit archive | Audit preparation/verifier and R2 adapters are local-only; nightly immutable publication, monitoring and retention are not production-ready. The user deferred automatic archiving until after launch. Verify database audit logging and access controls; database backups are not an immutable audit archive. See [audit runbook](admin-audit-log.md). |
| Forms and Gmail | Forms require verified ingress, abuse limits, scoped publication and real Turnstile tests. Gmail uses Google's restricted `gmail.readonly` scope; public deployment requires the applicable restricted-scope verification and, where restricted data is stored or transmitted on servers, a security assessment. Confirm requirements and timing with Google. Privacy review, scoped connection/delivery and a separate worker are also required; do not infer production readiness from a local pilot. See [Google's scope requirements](https://developers.google.com/workspace/gmail/api/auth/scopes), [forms rollout](lead-capture-integration-step-4f-rollout.md) and [Gmail plan](lead-capture-gmail-integration-plan.md). |
| Marketing and Square | Mailchimp suppression reconciliation and Constant Contact opt-out reconciliation are unfinished. Square supports separate Sandbox and production link configuration, but provider-backed validation and release approval remain outstanding. See [integration plan](integrations-plan.md). |
| Recovery and deletion | Implement off-volume backups before launch. The user deferred recovery procedures, independent deletion records and restore drills until after launch; recoverability and RPO/RTO remain unverified. Verify live account/workspace deletion covers files, integrations, provider state and backup retention before making deletion promises. |
| Public auth and security | Authentication currently uses a conservative shared fallback rate-limit bucket because proxy IP headers are not trusted. Validate a safe edge/rate-limit design and abuse controls before broad public use. Review authorization, tenancy, secrets, logging and security findings. |

### Stripe Tax implementation checkpoint — approved

The user approved the following work before production billing:

1. Configures Stripe Tax in a sandbox, including a test registration and
   reviewed product classification and tax-exclusive prices. Keep live
   registrations and products separate and do not infer a universal 6% rate.
2. Enables automatic tax on the existing embedded Checkout, correctly collects
   and updates customer billing addresses, and shows the calculated tax and
   total before payment. Preserve workspace ownership and authorization checks.
3. Reviews renewal, upgrade/downgrade previews, prorations, payment recovery,
   invoices and existing subscriptions so automatic tax and displayed totals
   remain correct throughout the billing lifecycle.
4. Tests taxable and non-taxable locations, incomplete addresses, price/tax
   behavior, checkout, renewals, plan changes and webhook reconciliation with
   mocked tests and a controlled Stripe sandbox; never use live cards or
   production fixtures for tests. Document setup and operational recovery.
5. Separately complete live-mode billing, review live tax registrations and
   price/product configuration with the responsible tax operator, and obtain
   approval before creating or activating live resources.

Stripe calculates tax only where registrations are configured. Its calculation
may be zero or differ from 6% depending on location and product rules; see
[Stripe Tax for Checkout](https://docs.stripe.com/tax/checkout/page) and
[sandbox testing](https://docs.stripe.com/tax/testing).

**Sandbox setup status:** The user chose the existing Stripe test environment
and Maryland as a fictional test registration. The Tax settings now report
active with a head office. The default tax classification is General -
Electronically Supplied Services; the default tax behavior is inferred by
currency (exclusive for USD).
After setup, Stripe still rejected creation of the Maryland test registration,
reporting that Stripe Tax was not active for the account. After the user
activated Stripe Tax in sandbox mode, a retry created and verified an active
Maryland state sales tax registration in test mode. The user selected Stripe's
Software as a service (SaaS) - business use classification for sandbox testing;
the three configured active test products now use that classification and
their USD monthly prices are explicitly tax-exclusive. The Stripe account
defaults were not changed. Review the classification separately for live use.
The existing catalog provisioning script also omits Starter; review it before
relying on it for this test setup.

**Tax follow-ups:**

- [ ] Confirm the Maryland tax registration's effective dates before enabling
  live collection. The user reports that the registration was approved; the
  approval details have not been independently verified.
- [x] Activate sandbox Stripe Tax and create and verify the Maryland **test**
  registration. A sandbox registration is separate from a real tax registration
  and does not require waiting for its approval.
- [x] Configure and verify the selected business-use SaaS classification and
  tax-exclusive behavior in the three configured test products and prices.
- [x] Enable automatic tax and billing-address collection in sandbox embedded
  Checkout; validate the provider configuration and focused retry cases.
- [x] Require complete automatic-tax previews for paid plan changes and preserve
  automatic tax in scheduled downgrade phases. A standalone provider sandbox
  test verified a paid upgrade, a recurring renewal and a downgrade renewal.
- [x] Verify sandbox application Checkout payment, tax-inclusive upgrade
  preview/charge, downgrade scheduling, declined upgrades and Checkout retry.
- [x] Exercise application webhook reconciliation for interrupted Checkout,
  duplicate delivery, retry after a mapping failure, and paid renewals after
  billing-address changes. Tests use Stripe test-mode objects and locally
  signed synthetic webhook events.
- [ ] Verify actual Stripe webhook delivery and worker operation in each
  deployed environment, alongside live-mode billing readiness. The user states
  this first launch has no existing production subscriptions to migrate.

Stripe's test Tax Calculation API returned $0.15, $0.87 and $1.47 tax in
Maryland for the three prices respectively, and zero tax for Delaware test
addresses. A standalone embedded Stripe test Checkout completed with a
fictional card and Maryland billing address; its subscription and customer were
then removed from the sandbox. These results are not a guarantee of live tax
rates; real provider webhook delivery remains a deployment verification gate.

## 2. Production accounts and integrations

Create separate production assets and credentials; do not copy staging OAuth
grants, sandbox keys, customers or data. Confirm provider policies, verification
and exact callbacks against the approved production hostname at setup time.

On December 12, a variable-name-only check of production web found the Resend
key present. It found no web credentials for OpenAI, Google Calendar, Gmail,
Slack, Mailchimp, Constant Contact or Stripe, and no Turnstile keys. This
checks variable presence only, not whether provider-side apps exist or whether
any credential works. End-to-end callback and delivery checks remain pending
until the customer hostname is enabled.

| Provider / asset | Create or configure | When |
| --- | --- | --- |
| Railway | Dedicated production environment or project with restricted operator access, private networking, spend alerts and services below; confirm billing and capacity. | Baseline |
| DNS / TLS | App HTTPS hostname; optionally separate forms hostname; DNS records and certificate verification. Use Railway-issued targets rather than guessing them. | Baseline; forms when selected |
| Cloudflare Zero Trust | Dedicated Access application, staff identity provider/group, phishing-resistant access policy and remotely managed tunnel for the private Admin hostname. Test denial and bypass resistance. | If Admin is launched |
| Resend | Verify production sending domain and DNS; create restricted sending key; configure the selected sender and reply-to, delivery monitoring and inbox tests. Verify reply-to support and inbound behavior. Disable auth-email open/click tracking. | Baseline for verification, reset and invitations |
| Railway object storage | Private production files bucket, restricted S3 credentials, separate backup destination and recovery policy. | When storage is required by the deployed worker; verify upload policy before exposure |
| OpenAI | Separate production project/key, model access, spend limits and alerts; minimize data sent and keep tracing disabled. | AI or `WORKER_TASKS=all` |
| Cloudflare Turnstile | Separate production widget restricted to the forms hostname; verify real challenge, hostname and action. | Public forms |
| Google Cloud Gmail | Separate production project/consent screen, Gmail API, web OAuth client and exact `<app-origin>/api/lead-capture/gmail/oauth/callback`; verify Google scope/verification requirements before external users. | Gmail |
| Google Cloud Calendar | Calendar API and web OAuth client; callback `<app-origin>/api/integrations/google-calendar/oauth/callback`; use approved minimal scopes. | Calendar integration |
| Google Analytics | Existing property `G-H1L2MW2Y43` referenced in the app; verify ownership, privacy settings and production event behavior. | Public website and app |
| Slack | App with incoming-webhook scope and `<app-origin>/api/integrations/slack/oauth/callback`; verify install/distribution requirements and delivery. | Slack |
| Mailchimp | OAuth app with `<app-origin>/api/integrations/mailchimp/oauth/callback`, approved audiences and webhook/suppression controls. | After marketing release gate |
| Constant Contact | Authorization Code app with rotating refresh tokens, `<app-origin>/api/integrations/constant-contact/oauth/callback`; obtain external-account approval and validate suppression. | After marketing release gate |
| Stripe | Production merchant account, reviewed live products/prices and signed `/api/stripe/webhook` endpoint; production mode and billing are now enabled on web/worker/Admin with approval. Controlled live acceptance remains outstanding. | If paid billing is required |
| Square | Production developer app, merchant OAuth and selected location; validate the link-only flow and obtain release approval. | After provider testing and release approval |
| QuickBooks | No SalesMora OAuth app for the current CSV flow. Validate a supported US QuickBooks Online company/importer and invoice restrictions. | If export is released |
| Healthchecks.io | Production backup check is up; cron `0 8 * * *`, UTC and four-hour grace verified December 14. Owner-email channel is enabled, ready to deliver and shows a prior delivered notification; test receipt was previously user-confirmed. Protect ping URLs. Actual missed-run alerts and the separate Sandbox recovery heartbeat remain unverified. | Baseline backup monitoring |
| Monitoring / backups | Healthchecks.io is the integrated backup heartbeat provider. The user confirmed no UptimeRobot account/integration exists; it was an earlier plan only. External HTTP uptime and dependency/worker coverage remain to be established, not inferred from backup pings. Encrypted off-volume backups have completed; recovery environment and drills are deferred until after launch. | Baseline |

Other connectors in [the integration plan](integrations-plan.md) are future
candidates, not required production registrations unless separately approved.

### Provider-by-provider production setup

These are launch checklists, not evidence that accounts, apps or services have
been created. Confirm each provider's current approval requirements and assign
an owner before making changes. Record non-secret IDs, approved scopes, URLs and
acceptance evidence in the change record; put secret values only in Railway.
Deploy feature flags disabled, use controlled accounts and fictional data for
pilots, and obtain separate approval before live sends or charges. The
[variable matrix](#4-environment-variable-transfer-matrix) specifies where the
existing application expects each setting. Do not copy staging keys or OAuth
grants. Customers connect their own accounts through SalesMora; the SalesMora
operator creates the provider application, not customer credentials.

#### Railway, DNS and Cloudflare

- [ ] Recheck the existing production environment, workspace permissions,
  billing and US East Metal availability. Review a production-specific service
  definition, private networking, volumes, files bucket, domain routing and
  budget alerts before provisioning. See [Railway resources](#3-railway-resources-to-create).
- [ ] In Cloudflare DNS, use Railway's actual targets for `salesmora.ai` and
  `forms.salesmora.ai`; verify HTTPS and ownership without disrupting existing
  records. Configure a separate production Access application and tunnel for
  `admin.salesmora.ai`; allow only the approved owner and test MFA and denial.
- [ ] Verify the user-reported private R2 backup bucket
  `salesmora-production-backups` and create restricted backup credentials.
  Complete, deploy and monitor encrypted database and file backups, seven-day
  expiration and alerting. The local backup implementation is not deployed or
  production-verified. Restore-time deletion handling and the first isolated
  restore are deferred until after launch.
- [x] Created the `SalesMora production forms` Turnstile widget for
  `forms.salesmora.ai` in Managed mode with no pre-clearance. The user reports
  adding its keys to production web; a CLI check confirmed both variable names
  are present, without validating the values or running deployment.
- [ ] Configure the remaining gateway/ingress settings in the matrix. Test
  real challenges, hostname and action checks, rate limits and direct-ingress
  bypass before enabling forms. See
  [forms rollout](lead-capture-integration-step-4f-rollout.md).

#### Healthchecks.io — backup monitoring

- [x] Create or designate a production account and backup check on the selected
  free plan; use the existing account-owner email for alerts and configure cron schedule
  `0 8 * * *` in UTC and the user-selected four-hour grace period. Adjust after
  measuring real backup durations. December 14 inspection confirmed the
  specified cron expression, UTC timezone and grace, with the check up.
  The user confirmed the existing account-owner email for all checks. A new
  check does not monitor a missed run until its first signal.
- [ ] Store the check's ping URL as a secret in Railway. Send only status and
  timing, never backup content, credentials or customer data. The local runner
  accepts the provider's UUID-based HTTPS ping URL and signals success only
  after backup uploads and verification succeed. December 14 read-only
  inspection found today's provider OK ping consistent with the production
  backup completion; do not send manual success pings to the production check.
- [ ] Test missed-run and notification delivery. Monitor overdue R2 deletion
  separately; a successful heartbeat does not prove retention or recoverability.
  Review provider terms and privacy obligations before launch.

**December 14 monitoring review:** Railway backup logs show `backup.completed`
on December 11-14, most recently December 14 at 08:01:15 UTC. The existing
`salesmora-production-backup` check is up and records an OK HTTPS POST that day
at 03:01 America/New_York, consistent with the successful run. Its schedule is
`0 8 * * *` in UTC and grace is four hours; the event display timezone is
separate from the schedule timezone. Owner-email notifications are ON. The
existing `Ping owner` email integration is assigned to all three checks, is
`Ready to deliver` and shows `Delivered, 1 day, 2 hours ago`; this does not prove
a missed-run alert or new inbox receipt. `My First Check` and
`salesmora-sandbox-square-recovery` both show `Never` pinged and must not be
counted as active monitoring coverage. No settings, heartbeat signals, emails,
checks or backups were changed during review. A missed-heartbeat/recovery test
needs separate approval and should not interrupt production backups.

**Monitoring review follow-up:** The user approved creating a temporary
one-minute-period/one-minute-grace alert-test check. Before creation, an
automatic browser-tool response displayed the three existing checks' secret
ping URLs despite attempted output redaction. Automation stopped; the test
check was not created or activated and no signal or notification was sent.
Treat the displayed URLs as exposed and replace them privately. Preserve the
production backup schedule, grace and email assignment; update
`BACKUP_HEARTBEAT_URL` on the production `backup` service for the replacement,
verify runtime adoption and successful job-to-check delivery, and retire the
old URL without leaving a monitoring gap. Do not copy URLs into chat, source,
logs or evidence. No rotation or configuration change has yet been performed.
The user subsequently deferred replacing the URLs and requested continuing
other launch work. Rotation and the missed-heartbeat test remain open; do not
treat the exposed URLs as remediated or reuse them for testing.

#### Resend — platform and customer email

- [x] Add `mail.salesmora.ai`; its three requested DNS records are present at
  authoritative Cloudflare DNS, and Resend reports the domain verified.
- [ ] Create a production, domain-restricted sending key; configure
  `EMAIL_PROVIDER`, `EMAIL_FROM` and `RESEND_API_KEY` on the services that
  send mail.
- [ ] Use `no-reply@mail.salesmora.ai` for SalesMora transactional messages;
  verify the selected unmonitored reply-to behavior and whether inbound replies
  bounce. Workspace estimate, invoice and workflow messages may use the
  workspace business email as reply-to; verify these separately. Keep auth
  email open/click tracking off.
- [ ] Test verification, password reset and invitations using controlled inboxes;
  then separately test approved estimate, invoice and workflow sends, links,
  provider failures and delivery monitoring. API acceptance alone is not inbox
  delivery. See [email verification](email-verification.md).

**December 13 first-account verification-email diagnosis:** The user did not
receive the automatic signup email. Production web logged the exact generic
verification-delivery failure at December 14 03:21:38 UTC. Secret-safe checks
found `EMAIL_PROVIDER=resend`, a present restricted-format API key, the correct
HTTPS app origin and a readable branded logo attachment. The confirmed
configuration error is `EMAIL_FROM=no-reply@mail.salesmora.ai` on both running
web and worker: the shared transport requires display-name/angle-bracket
syntax and rejects this bare address before calling Resend. Correct it to
`SalesMora.ai <no-reply@mail.salesmora.ai>` in a separately approved
configuration-only rollout, then request one approved verification resend.
Signup intentionally preserves the account/session after an email failure,
explaining successful workspace access. A read-only Resend domain lookup
returned `401 restricted_api_key`, explicitly identifying restricted
permissions, not an invalid key; do not broaden or replace the key merely to
make a domain-list probe pass. No email was resent and no configuration changed
during diagnosis. Inbox delivery and verification remain pending.

**Approved sender-fix rollout:** Corrected `EMAIL_FROM` on web and worker and
redeployed their existing images without uploading source. Deployments
`b579dc12-f745-485e-b36c-0ef42640c482` (web) and
`20829cdf-35f1-4695-b541-02aa263b60fc` (worker) both succeeded. Running Node 22
containers match those IDs and the exact formatted sender; both billing flags
remain false. The actual shared `verifyEmailDelivery` preflight now passes on
web without sending mail. Worker reached `worker.ready` in retention mode with
no error-level events in the inspected startup window, but its email preflight
revealed a second, pre-existing configuration gap: `RESEND_API_KEY` is absent.
It still cannot send email until a separately approved credential copy/rollout.
Public web health remains HTTP 200 with valid TLS. No verification resend was
performed; web preflight is configuration acceptance, not provider/inbox
delivery acceptance.

**Approved worker-key completion and one verification resend:** With separate
approval, copied the existing production Resend key internally from web to
worker, without printing it or storing a local file, and confirmed saved-key
equality. Redeployed the existing worker image as
`e6657dcd-ad43-4f59-99db-760f9de29edc`; final status is `SUCCESS`.
SSH matched the new deployment and verified Node 22, the formatted sender,
Resend configuration/key presence, retention mode and both billing flags false.
The actual shared non-sending email preflight now passes on worker as well.
Worker logged `worker.ready` at December 14 03:33:00 UTC, with no error-level
events in the inspected startup window. Used the current account's Home
**Resend email** button exactly once under the user's separate approval.
The app changed from delivery failure to **Check your inbox**, reported a
verification link sent and started its 60-second cooldown. This establishes
successful application/provider acceptance, not inbox receipt or completion
of verification. The user must confirm receipt and follow the link; password
reset/invitation acceptance remains separate. No billing activation occurred.

**Verification inbox receipt:** The user confirmed receiving the verification
email. Following its link and confirming persisted verification are still
pending; do not infer them from receipt.

#### Google Cloud — Gmail lead capture

- [x] Created the dedicated `salesmora-gmail-production` Google Cloud project,
  enabled the Gmail API, configured an external OAuth consent screen in
  Testing mode, and saved `openid`, `email` and
  `https://www.googleapis.com/auth/gmail.readonly` as its scopes.
- [x] Created the `SalesMora Gmail Production` Web OAuth client. The user
  reports registering
  `https://salesmora.ai/api/lead-capture/gmail/oauth/callback` and privately
  saving the client credentials; the redirect URI was not independently
  inspected.
- Google's Verification Center currently says verification is not required
  while the app remains in Testing. This does not clear the external-use gate.
- On December 13, the user reported approval for external production use,
  including any required restricted-scope assessment. The Google project and
  approval evidence have not yet been independently verified.
- On December 12, the user reported adding Gmail variables to production web
  and `gmail-worker`. A Railway CLI check showed the client credentials,
  keyring, environment and redirect variable names present on both services,
  with both connection and delivery flags set to `true`. Neither workspace nor
  delivery-source allowlist appeared in the CLI output. The Gmail worker was
  offline, and whether the running web deployment picked up the changes was
  not verified. Branding still has no homepage, privacy-policy or terms links.
- A Google client secret appeared in a user-shared attachment. The user
  reports disabling the exposed secret and replacing it on both services. A
  secret-safe CLI comparison confirmed their configured secrets match each
  other and differ from the exposed value; Google revocation and runtime
  adoption were not independently verified.
- A secret-safe comparison found matching Gmail client credentials across web
  and worker. After the user corrected the keyring format, both services had
  matching keyrings with a valid active 32-byte key. The user chose to keep
  both Gmail flags enabled during setup; allowlists and readiness remain
  pending.
- [ ] Complete Google's required verification and applicable security
  assessment before external use; confirm costs, review timing, privacy
  materials and authorized domains.
- [ ] Verify the production credential keyring and complete the Gmail
  configuration on web and the separate Gmail worker as shown in the matrix.
  Apply reviewed migrations; resolve the enabled flags and allowlists before
  deployment or activation.
- [ ] In a controlled workspace, test consent, account binding, sample
  retrieval, source approval, new-message ingestion, revocation and reconnect.
  Prove worker delivery and monitoring on staging, then obtain approval for
  production rollout. No historical mailbox import is assumed. See
  [Google setup](lead-capture-gmail-google-setup.md) and
  [Gmail plan](lead-capture-gmail-integration-plan.md).

#### Google Cloud — Calendar

- On December 12, the user reported creating the production Google Cloud
  project and OAuth client, enabling the Calendar API, configuring the consent
  screen and scopes, and adding the client ID, client secret and encryption
  key to production web. Deployment and end-to-end testing remain pending.
- [ ] Create a separate production Google Cloud project, enable Calendar API,
  configure consent and create a Web OAuth client. Register
  `https://salesmora.ai/api/integrations/google-calendar/oauth/callback` and
  review Google verification requirements for the requested Calendar scopes.
- [ ] Configure the `GOOGLE_CALENDAR_*` variables on web with a new dedicated
  encryption key. Apply the migration and enable only after review.
- [ ] Connect a controlled writable calendar and test a fictional visit,
  duplicate clicks, access removal, reconnect and the documented one-time-copy
  behavior. See [Calendar integration](integrations-plan.md#google-calendar).

#### Google Analytics

- [ ] Verify access to the existing property `G-H1L2MW2Y43`, its owner, privacy
  and retention settings, and production event collection. Check that events do
  not expose customer identifiers or sensitive links and match the approved
  privacy policy. The measurement ID is currently in
  [analytics configuration](../apps/web/src/features/analytics/analytics-config.ts).

#### Slack

- On December 12, the `SalesMora Production` Slack app was created in the
  selected workspace with the `incoming-webhook` scope and the production
  callback below. Slack still offered installation; completion was not
  verified. The app credentials appeared in a browser tool response and must
  be regenerated privately before use. The user's app list did not show the
  app, and a later attempt to open its settings returned `no_permission`.
  Restore app access before rotating credentials. A replacement was submitted
  at the user's request and Slack reported it created and installed. Its bot
  token appeared in the OAuth page's browser response. The user reported
  revoking the token and saving the production callback privately. The user
  reports applying the Railway environment changes without deploying; a
  subsequent CLI check did not show the Slack variables in the active
  configuration. Verify them after deployment without exposing values.
  Distribution, activation and delivery testing remain outstanding.
- [ ] Create a production Slack app, request `incoming-webhook` and register
  `https://salesmora.ai/api/integrations/slack/oauth/callback`. Verify Slack's
  current distribution requirements for customers' workspaces.
- [ ] Configure `SLACK_CLIENT_ID` and `SLACK_CLIENT_SECRET` on web and the
  dedicated `SLACK_INTEGRATION_ENCRYPTION_KEY` and enablement setting on web
  and the regular worker. Confirm the worker task configuration before enabling.
- [ ] Authorize a controlled channel; test the explicit enable action, a
  fictional lead alert, reconnect, failure handling and retry. Never log the
  webhook URL. See [Slack integration](integrations-plan.md#slack).

#### Mailchimp

- The user reports creating a separate production app with the production
  callback and saving its credentials privately. The app settings and
  distribution requirements have not been independently verified.
- The user reports adding the Mailchimp variables to web and the regular
  worker without deploying. A Railway CLI variable-list check found matching
  client credentials and valid matching encryption keys, but reported
  `MAILCHIMP_ENROLLMENT_ENABLED=true` on both services. The user chose to leave
  the flag `true` during setup despite the unfinished suppression work. The CLI
  check does not establish the running deployments' settings or authorize public
  enrollment before the release gate.
- [ ] Create a production OAuth app in the existing Mailchimp account and
  register `https://salesmora.ai/api/integrations/mailchimp/oauth/callback`.
  Review distribution and API-use requirements; customers authorize their own
  Mailchimp accounts or use the supported API-key setup.
- [ ] Configure `MAILCHIMP_CLIENT_ID`, `MAILCHIMP_CLIENT_SECRET` and a new
  `MAILCHIMP_ENCRYPTION_KEY`; place the enrollment flag on web and the regular
  worker as described in the matrix. Public enrollment remains a release gate.
- [ ] Finish and verify unsubscribe/address-change handling and suppression
  reconciliation before enabling delivery. Pilot with a dedicated audience and
  controlled inbox: consent, both triggers, existing contacts, opt-outs,
  retries and reconnect. See [Mailchimp integration](integrations-plan.md#mailchimp).

#### Constant Contact

- The browser's post-login diagnostic output included temporary authentication
  state in URLs. The user reports revoking sessions where supported and
  privately creating the production app and saving its credentials. App
  settings and session revocation have not been independently verified.
- The user chose to set `CONSTANT_CONTACT_ENROLLMENT_ENABLED=true` during setup
  despite unfinished membership and opt-out reconciliation. Public enrollment
  remains a release gate.
- The user reports configuring web and the regular worker without deploying. A
  Railway CLI variable-list check found matching client credentials and valid
  matching encryption keys, distinct from Mailchimp's, and the chosen `true`
  flag on both services. Running-deployment settings remain unverified.

The regular worker starts both marketing enrollment workers even in
`WORKER_TASKS=retention` when their flags and required configuration are
enabled. Retention mode alone does not prevent marketing delivery. Running
configuration and workspace-level activation must be verified before deployment.
After this was clarified, the user confirmed the choice to leave both flags
`true` during setup.
- [ ] Create a production Authorization Code Flow app with rotating refresh
  tokens and register
  `https://salesmora.ai/api/integrations/constant-contact/oauth/callback`.
  Request `contact_data` and `offline_access`; obtain any approval needed for
  customers outside the registering account.
- [ ] Configure `CONSTANT_CONTACT_CLIENT_ID`, `CONSTANT_CONTACT_CLIENT_SECRET`
  and a new `CONSTANT_CONTACT_ENCRYPTION_KEY`; configure the enrollment flag
  on web and the regular worker.
- [ ] Complete existing-contact membership and provider opt-out
  reconciliation. With a dedicated list and controlled inbox, test consent,
  confirmed opt-in, both triggers, duplicate retries, refresh and reconnect.
  See [Constant Contact integration](integrations-plan.md#constant-contact).

#### Stripe — SalesMora subscriptions

- [ ] Complete live merchant onboarding and review actual tax registrations
  and collection obligations.
- [x] Create live, tax-exclusive monthly USD workspace prices: Starter $4.99,
  Standard $29 and Premium $49, using the confirmed business-use SaaS
  classification (`txcd_10103001`).
- The code now supports explicit production mode while preserving Sandbox.
  Configure `STRIPE_ENVIRONMENT=production`, keep `BILLING_ENABLED=false`
  during setup, and leave `BILLING_SANDBOX_ENABLED` false/unset on production
  web, worker and Admin. Live credentials and catalog mappings are now installed
  and verified in the running services; see the rollout evidence below.
- [x] Configure the live catalog and a signed
  `https://salesmora.ai/api/stripe/webhook` endpoint using the reviewed
  implementation's required event set; store the new signing secret and
  credentials in the appropriate Railway services.
- [ ] Verify address collection, Stripe Tax, Checkout, changes, renewal,
  cancellation, payment failure and duplicate/out-of-order webhook recovery.
  Verify real deployed webhook delivery. Conduct any live charge only with
  explicit approval. See [Stripe sandbox](stripe-local-checkout.md).

**December 13 implementation and disabled deployment:** The coordinated
mode-aware code covers checkout, cards, plan changes, renewal recovery,
webhook ingestion/reconciliation, deletion/cancellation, billing limits,
registration and Admin dashboard links. Sandbox remains the default; existing
staging settings were not changed. No live Stripe resources or charges were
created, and no Railway variables, domains or DNS were changed.

Node 22 validation passed 128 focused tests, all five dependent package/app
typechecks, targeted lint and web/worker/Admin builds. Both Sandbox and
production-mode mocked DB rehearsals passed for event reconciliation and
renewal recovery. The canonical checkout stories passed desktop, tablet and
mobile label/overflow checks. Read-only calls from the deployed staging worker
verified the existing Sandbox account and all three configured tax-exclusive
monthly prices without creating provider resources.

Staging web `654fe3b6-b9dd-4f3e-a769-92d0f5c90864` and worker
`0106099e-219a-4cb2-90ce-ffb86ccf5584` succeeded. Staging Admin's mode-aware
adapter deployed as `9afafd05-8392-41ff-8e88-325b91c5d5d2`, followed by
mode-neutral dashboard labels in `bb43f5c1-9d65-4f7b-8387-d70837cd3a79`.
Health/login passed, anonymous billing reads/checkout remained unauthorized,
unsigned webhooks were rejected, the worker reported ready, and private
Admin access without a valid Access identity remained denied.

Production web `c2a0464a-144a-4066-b497-78c53d5985ca`, worker
`237d9506-1209-4b82-ba29-618237d6f72a` and Admin
`7771531f-f9e6-4e98-b0f2-a1232ce688aa` all succeeded. Runtime checks confirmed
billing disabled and no Stripe API key on all three services. Private health,
login, Terms and Privacy returned 200; billing routes and the webhook returned
503 as expected while disabled. Web completed its migration check, the worker
reported ready in retention mode, and unauthenticated private Admin health
returned 401. Live provider setup, real deployed webhook delivery, tax review
and controlled lifecycle acceptance are still outstanding.

**December 13 live catalog setup:** Inspected the SalesMora.ai live account
before creation; its catalog was empty. Created the three products above and
verified exactly three active catalog entries with the expected monthly USD
prices and tax code. Each creation form used "No" for including tax in the
price (tax added separately). The user assisted with Firefox's tax selector
and saved Starter; Standard and Premium were saved through automation.
No customer subscriptions, charges or payment links were created.

The user confirmed December 9, 2026 as the Maryland registration effective
date. This remains user-reported, not independently verified against the
registration approval. The live Stripe Tax overview showed setup incomplete;
no tax registration or collection settings were changed. No Railway
variables, billing flags, domains or DNS were changed during catalog setup.
Price-ID mapping into Railway, live credentials, signed webhook configuration
and controlled acceptance remain outstanding.

**December 13 live Tax progress:** Completed the tax-monitoring wizard after
the user reviewed the existing head-office address and approved the
business-use SaaS category. All three products already had that category.
Stripe confirmed monitoring setup complete and showed 1/2 setup tasks complete.
With explicit approval, continued on Tax Basic; the live plan screen quoted
free monitoring and pay-as-you-go collection at 0.5% per transaction, with no
monthly subscription. Tax Complete and paid registration/filing services were
not selected. Registration, filing and remittance remain the merchant's
responsibility.

With explicit approval, added the existing Maryland sales-tax registration to
Stripe with an immediate collection start. Stripe confirmed "Registration
added successfully"; the persisted location details show sales tax, standard
state-administered registration, start December 14, 2026 at 00:54 UTC, and no
end date. This is Stripe's collection start, not a backdated government
registration effective date. The final review displayed "3% + local tax" for
the selected business-use SaaS code; actual checkout tax remains untested.
No new government registration was submitted.

After approval to continue setup, completed the integration step enabling
automatic tax by default for new API-created Checkout Sessions, invoices and
subscriptions account-wide. The wizard reached its final step; returning to
Locations verified Maryland now shows "Collecting tax", with exactly one
location and no filing setup. The incomplete-setup banner cleared.
SalesMora also requests automatic tax explicitly; actual live calculation
and delivery acceptance remain outstanding. No paid filing service was
selected. Application billing remains disabled, and no Railway variables,
charges or DNS were changed.

**December 13 live price mapping:** Read the existing price detail pages in
the live account and verified monthly USD, tax-exclusive pricing. Saved and
read back the following mappings on Railway production web, worker and Admin:

| Variable | Live price ID |
| --- | --- |
| `STRIPE_STARTER_MONTHLY_PRICE_ID` | `price_1UmNMDE4ff6kPtsyWPxlfcHU` |
| `STRIPE_STANDARD_MONTHLY_PRICE_ID` | `price_1UmNPAE4ff6kPtsyfvF8SiuT` |
| `STRIPE_PREMIUM_MONTHLY_PRICE_ID` | `price_1UmNPoE4ff6kPtsyRyRYnOpO` |

All three services now have `STRIPE_ENVIRONMENT=production`,
`BILLING_ENABLED=false` and `BILLING_SANDBOX_ENABLED=false`. Changes used
`--skip-deploys`; no deployment or billing activation was triggered. Secret-safe
readback confirmed no Stripe API key or webhook signing secret on any of the
three services. Live credentials, web publishable key, webhook signing-secret
installation and controlled acceptance remain outstanding.

**December 13 live webhook:** With explicit approval, created
`SalesMora production billing`, endpoint `we_1UmNgPE4ff6kPtsy1p5K8xkc`, at
`https://salesmora.ai/api/stripe/webhook`. Stripe shows it Active, scoped to
Your account, with snapshot payloads, API version `2026-09-30.endive` and exactly
the 11 billing events listed in the [Stripe setup](stripe-local-checkout.md#production-configuration).
No existing destination was listed before creation. The signing secret was not
revealed or installed. Active in Stripe does not mean delivery has passed:
public routing remains pending and the application rejects delivery with 503
while billing is disabled. No payment or billing activation was performed.

**December 13 credential configuration check:** After the user added the keys,
secret-safe Railway production readback verified a live-format
`STRIPE_SECRET_KEY` on web, worker and Admin, identical across all three.
Web additionally has valid-format `STRIPE_PUBLISHABLE_KEY` and
`STRIPE_WEBHOOK_SECRET`; those two variables are correctly absent from worker
and Admin. Production mode/runtime, expected public origin, all three live
price mappings and both disabled billing flags remain correct on all services.
No secret values were printed and this check triggered no deployment or charge.
This verifies saved configuration only, not deployed runtime state, Stripe
authentication, restricted-key permissions, key/account ownership, signing-secret
correspondence or live delivery/tax acceptance.

**December 13 read-only Stripe acceptance:** Using the configured production
web API key under Node 22, GET-only requests authenticated successfully against
the expected live account. Stripe reports charges and payouts enabled. Retrieved
all three configured prices with expanded products and verified the expected
product IDs, live/active state, exact USD amounts ($4.99/$29/$49), monthly
interval/count, licensed usage, exclusive tax and business-use SaaS tax code
`txcd_10103001`. Read-access probes also returned HTTP 200 for customers,
Checkout Sessions, subscriptions, subscription schedules, invoices, SetupIntents,
PaymentMethods, PaymentIntents and invoice payments. No customer records or
credentials were printed; no provider mutations, billing activation or
deployments occurred.

Read success does not prove write permissions. Before activation, review the
restricted key's write access for customers, Checkout Sessions, subscriptions,
subscription schedules, invoices (including previews/payment) and SetupIntents
against the application's billing operations. Signing-secret correspondence,
deployed behavior and actual live tax/payment/webhook acceptance remain pending.

**December 13 write-permission review:** Inspected the existing
`SalesMora Production Billing` key's permission editor without changing or saving
permissions. Customers, Checkout Sessions, Subscriptions, Invoices and Setup
Intents each have Write selected. Stripe explicitly lists
`/v1/subscription_schedules` under Subscriptions and invoice previews/payment
are covered by the Invoices permission. Payment Intents and Payment Methods also
have Write selected, broader than the read access used directly by the current
server billing code. This is a functional permission review, not certification
of a minimum-privilege key; any tightening requires separate approval and
validation of dependent Stripe permissions.

The key and publishable key's masked dashboard suffixes match the configured
production web values. Together with successful live authentication/read probes,
the reviewed permission configuration covers the current billing operations;
no live write operation was executed to test it. Closed the editor without
saving. Billing remains disabled, with no deployment or payment initiated.
Signing-secret correspondence and live end-to-end acceptance remain pending.

**December 13 disabled production configuration rollout:** Redeployed the
existing validated production images, without uploading the dirty worktree or
changing source, feature flags, DNS or public routing. All three deployments
succeeded:

| Service | Deployment ID |
| --- | --- |
| web | `59a2ce05-4f14-4790-843a-1a9674306363` |
| worker | `e57741ab-93dc-49d3-9dad-918b136a5f4d` |
| Admin | `77b7ba99-4184-4532-bbc7-74321592595e` |

Secret-safe SSH checks matched each running deployment ID and verified Node 22,
production Stripe mode, live-format API keys, the exact three price mappings,
`BILLING_ENABLED=false` and `BILLING_SANDBOX_ENABLED=false`. Web also adopted the
live-format publishable key and webhook signing secret. Private web health and
login returned HTTP 200; Checkout and webhook POST probes both returned the
expected HTTP 503 with `Billing is unavailable.` before processing input.
Unauthenticated private Admin health returned the expected HTTP 401. Worker
logged `worker.ready` in retention mode at December 14 02:46:25 UTC, with capture
scheduling disabled and no error-level events in the inspected startup window.
No live Stripe write, payment or billing activation was performed. These checks
verify runtime configuration adoption and basic health/access boundaries, not
authenticated application workflows or end-to-end provider acceptance.

**December 14 UTC approved live billing activation:** The user explicitly
approved environment-wide activation on web, worker and Admin after being told
that real Checkout would become publicly available, no purchase would be
submitted, and the existing billing-disabled workspace would remain unchanged.
Read-only preflight verified the required billing tables, one workspace and no
subscription rows, customer/subscription mappings, Checkout attempts or webhook
events.

Saved only `BILLING_ENABLED=true` using `--skip-deploys`, preserving
`STRIPE_ENVIRONMENT=production`, `BILLING_SANDBOX_ENABLED=false`, the reviewed
live credentials and three price mappings. Redeployed existing images, with no
source upload: worker and Admin first, then web after both succeeded and worker
readiness passed.

| Service | Billing-enabled deployment ID |
| --- | --- |
| worker | `8c47c103-04e0-48c9-9430-6ebf41034b64` |
| Admin | `53caa9cb-cbdd-4597-861f-fe5a6b38ae54` |
| web | `3fd4e8de-56c9-484e-9b5a-9a72d60d7178` |

All three reached `SUCCESS`; secret-safe SSH checks matched deployment IDs,
Node 22, enabled billing, disabled Sandbox and live-key formats. Worker logged
`worker.ready`; no billing/reconciliation retry events appeared in the inspected
startup/post-activation logs. Web retained its canonical origin, and web/worker
retained the corrected Resend configuration.

Strict HTTPS checks passed health/login/registration with HTTP 200 and the
production paid-registration notice. Anonymous Checkout POST now returns the
expected 401, not disabled 503; an unsigned webhook POST returns the expected
400 signature/scope rejection. Unauthenticated Admin health remains 401. The
`www` redirect still preserves the login path/query with a canonical 301.
Post-activation read-only counts remain one workspace and zero subscription,
Checkout-attempt and webhook-event rows. No live customer/Checkout record,
subscription, payment, invitation or email was created by these checks.

**Existing workspace exception:** Workspace creation while billing was disabled
did not create a `workspaceSubscriptions` row. Enabling the environment flag
does not backfill that row or automatically send this workspace to paid
onboarding. The user approved leaving it unchanged; review the supported upgrade
path or separately approve a paid-onboarding account/workspace before a purchase.
Do not silently insert billing rows or alter entitlements. Real signed webhook
delivery/signing-secret correspondence, live tax and paid entitlement
reconciliation remain unverified. Public activation is not a passed acceptance
test or a per-workspace access restriction.

**December 14 first live purchase acceptance:** During the next inspection the
earlier account/workspace was absent; the user confirmed intentional deletion
or reset and chose fresh paid onboarding. The assistant performed no backfill,
data reset or upgrade. The user subsequently reported completing a genuine
payment and reaching the dashboard themselves.

Read-only production DB and Stripe GET checks verified:

- One user, workspace, subscription row and Checkout attempt. Starter is
  `active`, the attempt is `complete`, and the reviewed Starter price matches
  the single live subscription for the mapped customer; no additional
  subscription pages or duplicate subscriptions were found.
- Live Checkout is `complete`/`paid`, requires a billing address, and matches
  the local workspace/customer/subscription. Stripe automatic tax is enabled
  and `complete`: USD 499 cents subtotal, 15 cents tax and 514 cents total.
  The paid invoice agrees, has zero remaining balance and records
  `standard_rated` taxability. This is the actual transaction result, not a
  hard-coded tax-rate promise or verification of every supported location.
- `checkout.session.completed`, `customer.subscription.created` and
  `invoice.paid` were persisted in the signature-verified inbox and processed
  at 16:02:42-16:02:47 UTC, each with zero retry attempts and the matching
  workspace association. This exercises the configured signing secret and
  durable processing; no manual event insertion or replay was performed.
- Effective and billed plans are Starter, enforcement is enabled and no
  transition grace applies. The shared entitlement reader returns Starter's
  limits: one teammate, two workflows, 100 new leads/month, one published
  capture source, 1,000,000 AI tokens/month and 1,000,000,000 storage bytes.
  Recent worker logs contained no billing/reconciliation retry events.
- The new account was initially email-unverified. After the user followed its
  verification link, a separate read-only production check confirmed persisted
  `emailVerified=true`, valid Owner membership and the still-active Starter
  subscription. Email verification acceptance now passes for this account.
  The user subsequently confirmed successful sign-out/sign-in with no issue;
  this is user-reported re-entry acceptance, not an independently observed
  browser/session check. The user also confirmed password-reset email/link,
  password change and subsequent sign-in worked; this is user-reported
  password-recovery acceptance, not independent inspection. Invitation checks
  remain: Starter has one total seat, so successful teammate acceptance needs
  a separately approved multi-seat setup, not an automatic paid upgrade.

No payment, subscription mutation, resend or database write was made during
verification. Initial paid onboarding/tax/webhook/entitlement acceptance now
passes for this purchase; live renewals, plan changes, cancellation, recovery,
duplicate-event behavior and broader authorization checks are not certified.
Keep the paid subscription intact unless the user separately approves a change.

##### Controlled live acceptance sequence — initial purchase verified

1. **Routing completed.** Canonical HTTPS and the public webhook signature
   rejection check pass at `https://salesmora.ai`. Private loopback checks alone
   would not suffice. Signed inbox delivery/processing passed for the first
   purchase; do not change origins, TLS or DNS as part of a payment test.
2. **Activation and fresh paid onboarding completed.** The user
   approved public environment-wide activation, with Sandbox still false.
   Deployed flags, worker readiness and Admin access checks pass. This is not a
   per-workspace allowlist or a restricted launch. The earlier unpaid workspace
   was intentionally removed; the replacement has a verified active Starter
   subscription. Do not initialize another purchase for this workspace.
3. **First Checkout verified; review before any further payment.** Separately approve creation of the
   live customer/Checkout records. Use the actual authorized customer's billing
   address, verify Starter at $4.99/month plus Stripe-calculated applicable tax,
   and review recurring terms and the final total. Do not submit payment, use
   test cards in live mode or assume the Maryland tax rate from an old example.
   An abandoned session is not evidence of paid activation or webhook delivery.
4. **First purchase verified; approve any further purchase separately.** The customer enters their own
   payment details. Record only non-sensitive acceptance evidence: the paid
   invoice, actual signed provider delivery accepted by the registered endpoint,
   durable inbox processing, worker reconciliation and correct workspace plan
   and allowance. Confirm billing permissions and no duplicate subscription.
   A successful delivery establishes signing-secret correspondence; dashboard
   endpoint status alone does not. Stop on mismatches rather than retrying
   charges. Refunds, paid upgrades and cancellation each need explicit scope;
   cancellation does not automatically refund a payment. Processing/tax fees
   may apply, and a refund may not return them.
5. **Close out without losing events.** Agree on cancellation timing and verify
   the resulting provider/application state. Preserve billing/audit records.
   Do not generate deliberate live payment failures or claim accelerated live
   renewals passed; keep fault injection and test clocks in Sandbox and record
   live lifecycle evidence as it actually occurs. On an incident, prevent new
   purchases through approved access controls first. Disabling the shared
   billing gate also makes the webhook return 503 and stops billing processing;
   account for provider retries and reconcile outstanding events before any
   later re-enable. Public billing launch requires a separate go/no-go.

##### Production-domain routing preparation — December 13

The user confirmed that SalesMora should replace Squarespace at `salesmora.ai`,
but authorized preparation only, **not DNS changes**. Authoritative Cloudflare
DNS currently returns these apex A records with TTL 300:

- `198.49.23.144`
- `198.49.23.145`
- `198.185.159.144`
- `198.185.159.145`

No apex AAAA or CAA answer was returned. `www.salesmora.ai` separately points to
`ext-sq.squarespace.com` with TTL 300; changing the apex alone will not move
`www`. HTTPS currently responds from Squarespace. Preserve these values as
rollback evidence and re-read the DNS configuration immediately before any
approved change.

The user confirmed creating the public Railway service domain
`web-production-d0ca651b.up.railway.app`. Railway lists it active on production
web port 8080, matching the running container's `PORT`. The configured
application origin remains `https://salesmora.ai`; both billing flags are false.
The generated address does not replace the canonical origin or prove working
authentication. Production web must no longer be described as having no public
Railway domain.

Preparation and approval boundaries:

1. **Completed with separate approval:** Added `salesmora.ai` as a custom domain
   to production **web**, target port 8080, solely to obtain Railway's actual DNS
   instructions. Domain ID: `90c0a070-15cd-47a9-b753-ee6ae3e525ff`, created
   December 14 at 02:59:31 UTC. Readback confirms the registered domain and
   target port. Railway requires an apex CNAME (`@`) pointing to
   `6qfhdg0w.up.railway.app`; this is distinct from the generated service domain.
   Railway also requires a TXT record at `_railway-verify` with the exact
   `railway-verify=...` value from this domain's status. Both records are
   required; apex flattening alone does not establish ownership.
   DNS status is `REQUIRES_UPDATE`, ownership is not yet verified and the
   certificate is `VALIDATING_OWNERSHIP`. Railway's domain sync status `ACTIVE`
   is not evidence that DNS or HTTPS is ready. Authoritative readback after
   registration confirmed the four Squarespace A records and `www` CNAME
   remained unchanged.
2. Record the requested CNAME/verification records and decide the Cloudflare
   proxy/TLS configuration. Before cutover, explicitly decide whether the app
   will be public with billing off or restricted to approved users. No
   restricted-audience perimeter has been verified for web, and the generated
   Railway domain must be included in any bypass assessment.
3. Obtain separate DNS-change approval. Replace only the apex Squarespace web
   records with the reviewed Railway records, using Cloudflare apex flattening
   as appropriate. Do not change MX, email verification/DKIM/SPF, Admin tunnel,
   forms or `www` records as an incidental part of this operation.
4. Verify authoritative DNS, Railway ownership/certificate status, trusted HTTPS
   and canonical-origin health/login/authentication. Keep billing disabled.
   Decide `www` forwarding separately; do not leave its Squarespace behavior
   undocumented.
5. On a failed cutover, restore the saved apex web records with explicit
   rollback approval, then verify authoritative DNS and Squarespace HTTPS.
   DNS caches can outlive a rollback. Domain routing does not authorize
   billing activation, live record creation or a payment.

**December 13 user-applied DNS update:** The user reported saving the apex
change. Authoritative and local DNS now return `153.52.255.13`, matching
Railway's assigned target, and Railway reports the traffic-route record
`PROPAGATED`. `www` still points to Squarespace. However, the required
`_railway-verify` TXT record is absent; Railway reports ownership unverified and
certificate status `VALIDATING_OWNERSHIP`. Strict HTTPS probes of `/`,
`/login` and `/api/health` failed certificate hostname validation, so public
application acceptance has **not** passed. Do not bypass TLS verification or
enter credentials until the ownership record is added and the certificate is
valid. The initial user-facing instructions omitted this TXT record; the next
action is to add it using Railway's exact value, then recheck ownership,
certificate status and trusted HTTPS. SSH confirmed the expected deployed
web image, Node 22, canonical origin and both billing flags still false.

**Ownership TXT follow-up:** The user added the requested TXT record. Its exact
value is now visible from both authoritative nameservers and public resolvers
1.1.1.1 and 8.8.8.8. Railway still reported `VALIDATING_OWNERSHIP` and strict
HTTPS still failed hostname validation at the follow-up check. A single
certificate retry request was refused because Railway permits retries only
after issuance fails, not while ownership validation is pending. No DNS
correction is currently indicated; wait for Railway's validation and issuance
before declaring HTTPS ready. Do not remove the TXT record or bypass TLS.

**Certificate and public HTTPS follow-up:** Railway subsequently confirmed
ownership verified and certificate status `VALID`. Strict public HTTPS checks
of `/api/health`, `/login` and `/` all returned HTTP 200 with successful TLS
verification. This supersedes the earlier certificate blocker. Keep the
ownership TXT record for the domain. These are public route/liveness checks,
not authenticated login, live billing or webhook-delivery acceptance. No
billing flag was changed.

**Approved `www` behavior:** The user selected redirecting
`www.salesmora.ai` to canonical `https://salesmora.ai`, rather than serving the
app under two origins. DNS still points `www` at Squarespace at this checkpoint.
Prepare a Cloudflare Single Redirect matching only
`http.host eq "www.salesmora.ai"` with dynamic target
`concat("https://salesmora.ai", http.request.uri.path)`, HTTP 301 and query-string
preservation enabled. Create the rule before changing the `www` CNAME to
`salesmora.ai` with Cloudflare proxying enabled; Single Redirects require
proxied traffic. Keep the apex record DNS-only and leave unrelated records
unchanged. This configuration has not yet been applied or verified.
Verify trusted HTTPS on `www`, HTTP and HTTPS redirects, path/query
preservation, no loop and the canonical destination's certificate. A redirect
does not itself establish that the canonical destination's certificate is valid.

**`www` redirect acceptance:** The user applied the rule and changed the
existing `www` CNAME to `salesmora.ai` with Cloudflare proxying enabled.
The dashboard walkthrough used wildcard request `http*://www.salesmora.ai/*`,
target `https://salesmora.ai/${2}`, status 301 and query-string preservation.
Public HTTP and HTTPS probes of `/` and `/login?redirect_probe=1` all returned
301 to the corresponding canonical HTTPS URL, preserving path and query.
Following the HTTPS login redirect reached HTTP 200 in exactly one redirect
with successful TLS verification. Authoritative `www` A/AAAA answers now point
to Cloudflare. The canonical health endpoint still returns trusted HTTPS 200.

**Remaining web DNS cleanup:** The screenshot also showed a separate apex
`HTTPS` record. An authoritative TYPE65 query confirmed it still exists with
TTL 7200; decoding its `ipv4hint` values yielded all four former Squarespace
addresses recorded above. These hints can send HTTPS-aware clients to the old
provider despite the corrected apex A answer. Recommend removing only this
stale `HTTPS` record for `salesmora.ai`, leaving the Railway apex CNAME,
proxied `www`, TXT verification and all unrelated records unchanged.
Removal has not been applied or verified; cached hints can persist after it.

**Stale HTTPS record removal verified:** The user deleted the old apex
`HTTPS` record. Both authoritative nameservers now return NOERROR with no
TYPE65 answers, while the apex A record still resolves to Railway.
Public health returns HTTP 200 with successful TLS verification, and
`https://www.salesmora.ai/login?redirect_probe=1` reaches the canonical URL
with its path/query preserved in one redirect, ending at trusted HTTPS 200.
Previously cached Squarespace hints may persist for their former two-hour
TTL. This completes the observed web-routing cleanup, not authenticated
application or billing acceptance.

**Production authentication acceptance in progress:** The regular Firefox
browser reached the canonical HTTPS homepage, sign-in and registration pages.
The user needs the first production account; registration is left open for
the user to enter their own credentials and review the terms. No account,
workspace, consent or password was submitted by the assistant. Authenticated
workspace access and email verification remain unverified. Both live auth
pages display misleading local-development notices, including a registration
claim that data is local and fictional details should be used. The sign-in
route passes hardcoded local-development copy; this is not evidence that the
running production service is in development mode. Correct the production
notices in a separately reviewed code rollout before public-release acceptance;
the real production registration must not be presented as a local sandbox.

**First-account onboarding follow-up:** After user-operated registration, the
regular browser displays canonical `/setup`, identifies a signed-in user and
shows the Business step of workspace setup. This confirms an authenticated
onboarding session, not a completed workspace or a separate sign-out/sign-in
test. The user will supply business/service details, skip optional team
invitations and stop at Review before creating the workspace. Email delivery
and verification, workspace creation and post-creation access remain pending.

**Workspace creation follow-up:** The user created the reviewed workspace and
reported reaching the dashboard without payment. Browser observation confirms
the authenticated canonical `/home` route and its first-run feature guide.
Skipping Checkout is expected with `BILLING_ENABLED=false`: workspace creation
and the Home payment redirect are explicitly conditional on billing being
enabled. This is basic authenticated workspace-access acceptance, not paid-plan
activation, complete RBAC testing or a separate sign-out/sign-in test. No
payment was requested. Verify email delivery/verification and session re-entry
next. Do not assume this billing-disabled workspace will exercise new paid
onboarding merely by enabling billing later; review its actual billing state
and choose the approved live acceptance path separately.

**Requested public copy cleanup — implemented and deployed:** The user
requested replacing public support links with `info@karpukcreative.com` and
correcting development-only language on live auth pages. Updated the canonical
support-link source used by public/auth/workspace footers and aligned the
established prototypes and related stories. Login and ordinary registration
now use account-facing notices. Paid registration chooses production-safe copy
from the server's existing Stripe mode helper while retaining the Sandbox
warning in Sandbox; Storybook preview notices remain unchanged. No auth,
permissions, billing gates, account data or published legal-document content
was changed. Existing legal body copy already uses the new contact address.

Node 22 validation passed web typecheck, targeted lint, the production web
build, 23 focused unit/rendering tests and four public/auth browser regressions
covering 320px/1440px, contact links, notice absence and existing login
validation. The mobile auth test now opens its collapsed navigation before
checking it. A source-hash comparison against running web deployment
`b579dc12-f745-485e-b36c-0ef42640c482` checked 4,337 files and found only this
request's changed files plus generated Next types; no missing source files.
The sole additional generated log is excluded from the fixed sanitized release.
Prepared a 4,416-file source candidate with no local env files, dependencies,
Git metadata or generated logs/builds; SHA-256:
`43d4743d35d522bebdf883b8690a416b7be665128252be3a81aa857004b116a0`.
After separate approval, deployed only production web as
`7afad221-9c79-462c-9923-b8cf9a3ddc64`; final status is `SUCCESS`. Strict public
HTTPS checks of `/`, `/login`, `/register`, `/terms`, `/privacy`,
`/forgot-password` and `/verify-email` all returned HTTP 200, contained the new
support mailto link and no old contact/development/Storybook notice. Login and
registration contained their exact new account-facing notices. The `www` login
redirect retained its 301 canonical target and query string. SSH matched the
new image, Node 22, canonical origin, production Stripe mode and both billing
flags false. Formatted sender/key presence and the actual non-sending mail
configuration preflight still pass. No variables, DNS, published legal content,
worker or Admin deployment were changed by this copy rollout.

#### Square — customer invoice and deposit payments

- Square is a link-only integration: merchants manage payments, refunds, disputes and deposit accounting in Square. SalesMora does not synchronize payment status or deduct deposits from invoices.
- The user reports creating a production Square app and callback; these settings have not been independently verified. Separate Sandbox and production configuration is implemented. A fresh $1.00 staging invoice generated a working Square Sandbox link on December 13; no payment was submitted.
- Production Square application credentials and `SQUARE_ENVIRONMENT=production` were configured on web and worker on December 13. Secret-safe checks confirmed matching values and valid credential formats. An invalid encryption key was replaced with a new shared production-only key after confirming there were no production Square connections. No deployment was triggered and all three Square enablement flags remain false. These checks do not verify that Square accepts the credentials.
- [ ] Verify the production callback, merchant authorization and location, and test the link-only flow once invoice production gates are ready. Obtain explicit approval before a live transaction. See [Square integration](integrations-plan.md#square).

#### QuickBooks Online

- [ ] No SalesMora OAuth app is needed for the current manual CSV export. Use
  an approved US QuickBooks Online test company and confirm that its invoice
  importer supports the desired data and company settings.
- [ ] Complete production invoice/export gates, export a fictional eligible
  invoice, import it in QuickBooks and verify mapping, totals, tax restrictions
  and duplicate handling. See [QuickBooks export](integrations-plan.md#quickbooks-online-invoice-export).

#### OpenAI and monitoring

- [ ] Create or select a separate production OpenAI project, issue a restricted
  production key, verify required model access and set available spend limits
  and alerts. Configure `OPENAI_API_KEY` only on services that need it; keep
  tracing disabled. Production knowledge publication still needs implementation.
- [ ] Verify the existing Healthchecks.io backup alert configuration and
  missed-run delivery. Separately agree how to monitor public-app HTTP uptime,
  worker progress and dependencies; UptimeRobot was planned but never
  integrated, and another provider requires a separate decision. Determine how to
  aggregate provider spend for the $50 warning; a provider-specific alert is
  not automatically an aggregate spending cap.

## 3. Railway resources to create

The existing [.railway/railway.ts](../.railway/railway.ts) **refuses non-staging
environments**. A separate [production candidate](../.railway/production.ts)
mirrors it with Virginia placement, separate files storage and a Gmail worker.
On December 10, 2026, a read-only plan against the empty production environment
proposed 11 additions and no changes or deletions. The user approved and the
pinned plan was applied; a subsequent plan reports no differences. The user
chose the staging-sized 5 GB volumes and one replica per service as initial
production sizing; capacity is not yet validated. A new Redis password was
stored in its production service; Redis is online, requires authentication and
responded to an authenticated ping. Runtime settings report AOF enabled,
`appendfsync=everysec` and `noeviction`. Redis also logged a memory-overcommit
warning that requires operational review. Initially, the unconfigured Admin
tunnel failed to start and application services were offline. PostgreSQL was deployed from an
isolated context containing only the reviewed Dockerfile. An authenticated
query confirmed PostgreSQL 17.11, database `salesmora_production` and
availability of pgvector 0.8.7; that initial check did not enable the extension.
Neither PostgreSQL nor Redis has a public Railway HTTP domain or TCP proxy.
The 54 application migrations, backup role, and application roles were applied on
December 11.
The backup service has reported a completed run, subject to the verification
limitations described above.
The guarded production provisioner verified private logins and effective grants
for web, worker, and Admin. The temporary service and its database owner
reference were removed. See the [role rollout record](database-roles.md#railway-rollout-staging-then-production).
On December 12, non-secret web and worker baseline variables were configured
and verified without deployment: production origins, email sender and provider,
role enforcement, disabled tracing and launch-gated feature flags. The worker
uses the `salesmora-production-help` queue and `WORKER_TASKS=retention`.
Later on December 12, web (`ad28a974-bff1-461e-b592-3278f78ed58d`) and worker
(`8941f2b3-8f8b-42ed-98fd-6920ff760d34`) deployed privately from `907baecf`
plus the already-applied billing webhook retention migration. All 54 migration
filenames matched the production ledger. The web pre-deploy check succeeded.
Private health, login, Terms, and Privacy returned HTTP 200. The restricted
web database login and production bucket HEAD request passed. Both services
reference the existing production file key and storage settings.

The worker reported ready, with chat and legal retention and workflow maintenance
scheduled, no failed queue jobs, and capture scheduling disabled. Retention mode
also starts account deletion, expiry, file processing, and notification loops.
The pre-deploy database checks found no users, workspaces, or deletion requests.

Customer traffic and launch flags are off. The production Resend key was saved
on web without redeploying it. Runtime email delivery checks are pending.
Production Admin (`0e7e605e-d630-4c28-a735-429186f4e996`) listens privately on
port 3003. Its dedicated connector (`640059fd-a730-44fc-b54b-c589db2aaa29`)
registered four connections and loaded the `admin.salesmora.ai` route to
`http://admin.railway.internal:3003`, with a 404 fallback. Admin has no Railway
public domain. Cloudflare Access redirects anonymous requests on the homepage,
sign-in, and health routes. A temporary Railway probe verified private IPv4 and
IPv6 access on port 3003 and confirmed HTTP 401 for missing and forged Access
tokens. The probe was removed. Cloudflare live logs traced the authenticated 502
to a second connector on the owner's Mac that could not resolve the Railway private
hostname. The owner was given the instructions to stop the Mac connector. On
December 12, the owner confirmed signing in to production Admin after receiving
the single-use Super Admin enrollment link. The temporary enrollment SSH key was
removed. Mac connector shutdown and authenticated nonmember denial have not been
independently verified. The user later reported that Admin is completely set up;
that report does not independently verify those checks. The database legal gate is off and
production has no archived legal snapshots. Customer registration, live file
upload and recovery, and gated integrations still require launch acceptance.
Review the migration procedure, costs, backup policy and a fresh plan before
later changes. Do not remove the staging guard or apply staging IaC to
production. All repository Docker builds use the repository root as context.

### Production code promotion — December 13, 2026

The user selected full public-launch preparation. The staging-tested current
worktree was promoted to existing production web
`1393db16-b894-49af-8232-b515a9790fac` and worker
`6cd035da-8d63-4778-a75d-8a4af37b367e`; both succeeded. The production IaC
plan reported no changes and was not applied. The production ledger contained
the same 54 migration filenames as the release, and web reported migrations
complete. Read-only checks before and after deployment found zero users and
workspaces. The backup service reported completed runs on December 11–13,
including December 13 at 08:01 UTC; restore and recovery remain unverified.

Private web health, login, Terms and Privacy returned HTTP 200, the runtime DB
login was `salesmora_web`, and the worker reported ready in retention mode.
No variables, DNS, domains or feature gates were changed. Web still has no
public Railway or custom domain. The existing enabled Gmail and marketing
configuration flags remain unchanged and do not establish release readiness.
Live Stripe support, production feature gates, provider acceptance, legal
activation, monitoring and public cutover remain separate launch work.

#### Production invoice and estimate sharing gates — December 13, 2026

After staging regression checks, production web
`5a0646f8-0bf0-4e54-95fb-86e9e2f19a7a` and worker
`672c3b19-1e01-43e8-b933-a5978398109a` deployed successfully. The change
allows explicitly enabled HTTPS production invoice app access and
invoice/estimate sharing and delivery, using the existing workflow.
Workspace rollout flags, permission checks, provider configuration, local
development behavior, and the staging-only reports gate are preserved.

Node 22 validation passed 259 focused tests, domain/data/web/worker
typechecks, targeted lint, and web/worker builds. Staging health/login and
public API gate/cache checks passed before promotion; the matching staging
worker reported ready.

Production web completed its migration check. Private health, login, Terms
and Privacy returned HTTP 200; restricted DB access used `salesmora_web`.
Invoice and estimate public APIs returned HTTP 503 with `private, no-store`,
as expected while sharing flags remain off. The production worker reported
ready in retention mode. Both running services adopted the valid Square
encryption key and retained disabled Square and delivery flags; invoice app
access also remains off on web.

No rollout flags, DNS, domains or provider configuration were changed by this
deployment. No invoice, provider link, email or payment was created. Production
sharing/email end-to-end acceptance and Square merchant authorization remain
outstanding; Square's single-workspace checkout restriction is unchanged.

#### Production estimate and invoice activation — December 14, 2026

The user approved enabling `ESTIMATE_EMAIL_ENABLED`, `INVOICE_APP_ENABLED`,
`INVOICE_SHARING_ENABLED` and `INVOICE_EMAIL_ENABLED` on web, and the three
delivery/sharing variables on worker. Read-only preflight verified required
delivery/link columns, empty estimate/invoice delivery queues, the existing
file-encryption key format, readable email logo and actual non-sending Resend
configuration. A disposable process simulated enabled delivery flags without
changing saved variables or sending mail. Existing worker startup supports both
delivery loops in retention mode; no switch to `all` or isolated invoice mode
was needed.

Saved only the approved variables with `--skip-deploys` and redeployed existing
images without uploading source:

| Service | Deployment ID |
| --- | --- |
| worker | `0e4f4cd1-c527-4c76-9823-62ab33564f39` |
| web | `a6f42952-6ba3-4595-bc0d-4397591b3bcc` |

Worker reached `SUCCESS` first and logged `worker.ready`,
`worker.estimate_delivery_started` and `worker.invoice_delivery_started`.
Only then was web redeployed; it also reached `SUCCESS`. Runtime SSH checks
matched deployment IDs and Node 22, and the shared mail helpers now report
estimate/invoice delivery available without sending. Recent logs show no
estimate/invoice delivery errors or billing retry events.

Public HTTPS health/login/registration checks pass; production registration
copy and the path/query-preserving canonical `www` redirect remain intact.
Anonymous invoice API access returns 401. Invalid-token public estimate and
invoice APIs return 404 rather than disabled 503, retaining `private, no-store`
and `no-referrer`. Billing remains enabled in production mode with Sandbox
disabled; the existing Starter subscription remains active. All Square gates
and reports remain off. No Admin, backup, monitoring or other service
configuration was changed.

Post-rollout read-only checks find no estimate/invoice delivery records.
`estimate.sharing.enabled` evaluates true for the acceptance workspace, while
`invoice.sharing.enabled` remains false. The next step is a workspace-only
Invoice sharing override at Admin `/flags`, with its reason and MFA/audit flow;
do not bypass it with direct SQL or enable the global default for a pilot.
Feature-flag reads can remain cached for up to 60 seconds. Actual controlled
estimate/invoice creation, sharing, customer response and inbox delivery remain
unverified; Square authorization/link acceptance follows separately.

The user confirmed that **Change Invoice sharing** opens the editor below the
cards without bringing it into view. The deployed component matches the local
source and has no editor focus/scroll handling; a read-only check also confirmed
that a passkey is available, so the no-MFA disable condition is not the cause.
The approved local fix focuses the editor heading and scrolls it into view on
open or reselection, with a canonical-component regression story. No flag, MFA,
audit or rollout scope was changed.
Node 22 validation reproduced the original focus failure, then passed Admin
typechecking, targeted lint and the focus and mocked MFA/commit stories at
1440px and 390px. Coverage includes changing flags, repeated selection,
cancel/reopen, heading viewport bounds and retaining input focus while typing.
Workspace-only enablement is a temporary acceptance guardrail, not a Starter
restriction; global enablement requires a separate rollout decision.

After separate user approval, Admin-only source deployment
`b1229e6f-2818-4071-a3bf-6fcf42cddb33` reached SUCCESS. The curated 4,416-file
snapshot was compared to the running prior Admin deployment
`53caa9cb-cbdd-4597-861f-fe5a6b38ae54`; only the canonical feature-flag component
and its stories differ. Unrelated dirty worktree changes were excluded.
Postflight verified the matching component SHA256 and focus handling in the
running compiled client, internal unauthenticated flags API 401, public Access
302, production billing still enabled with Sandbox off, public web health 200,
unchanged web/worker deployments and the still-false acceptance-workspace
invoice-sharing gate. Existing Admin tabs need a refresh; the user has not yet
reported a post-deployment browser retest at that point. The user subsequently
confirmed that the fix works. A fresh read-only check still evaluates estimate
sharing true and invoice sharing false for the acceptance workspace, so saving
the audited invoice-sharing change remains the next acceptance step.

#### Full global production rollout request — December 14, 2026

The user explicitly superseded the workspace-only acceptance pilot and selected
all customer-facing production features globally, including features disabled
by environment settings. The target is normal-user acceptance without special
workspace allowlisting. This does not bypass subscription entitlements,
authorization, tenant isolation, workspace integration consent or Admin MFA.
It does not include unrelated operational/debug/test switches or permission to
send customer messages, authorize third-party accounts or submit payments.

Read-only preflight found:

| Area | Current state / prerequisite |
| --- | --- |
| Admin release flags | Chat and estimate sharing globally enabled; invoice sharing and QuickBooks globally disabled. No plan or workspace overrides exist. Global changes must use the audited MFA flow. |
| Estimates / invoices | Production app and delivery environment gates already enabled; global invoice sharing and actual delivery acceptance remain pending. |
| QuickBooks | Global flag disabled and web environment opt-in unset. CSV export still requires normal workspace setup and an eligible paid plan. |
| AI chat / help | Web chat environment gate false; web OpenAI credential present, worker credential absent. Production knowledge publication and cost/model acceptance remain prerequisites; the staging publisher cannot simply be pointed at production. |
| Calendar / Slack | Web opt-ins unset. Pure non-network parsers accept the saved web configuration when simulated enabled; no provider grant was tested. Slack's worker delivery key/flag are absent and retention mode skips its delivery loop. |
| Reports | Web environment gate false; authorization additionally restricts remote Reports to staging. Production support requires a reviewed code change. |
| Square | Production OAuth configuration passes a non-network simulated enablement check, but checkout is off and the deployed parser requires a single workspace in production. Global checkout requires code/worker changes, not a wildcard workspace ID. |
| Website capture | Submission/publication gates off, no publication workspace allowlist, and required context/readiness/abuse/ingress secrets absent. Trusted ingress, limits and global publication support must be configured/implemented. |
| Gmail capture | Connection/delivery booleans already true on web and the Gmail service, but workspace and workspace/source allowlists are empty. Current code requires explicit scopes; global discovery and consent-aware delivery need implementation plus applicable Google approval evidence. These booleans alone do not establish availability. |
| Marketing | Mailchimp and Constant Contact enrollment booleans already true; documented suppression/opt-out reconciliation remains unresolved. Do not equate configured enrollment with a completed global release. |

No runtime variables, global flags, provider records or deployment were changed
by this preflight. The rollout needs an approved implementation/configuration
sequence before full normal-user acceptance can be claimed.

The user approved the full rollout implementation plan: global release flags,
production Reports and ready integration configuration; then global
Square/Gmail/forms support; AI knowledge and marketing prerequisites; finally
full normal-user verification. Review between implementation steps and approval
before deployment remain required.

The first local implementation step reuses the existing HTTPS
staging/production application gate for Reports instead of imposing an
additional staging-only condition. The environment opt-in remains required;
development availability, tenant/role permissions, financial restrictions and
invoice independence are preserved. The regression initially failed the two
newly allowed production cases, then all 34 authorization cases passed under
Node 22, including unsafe/unknown-origin rejection, disabled/default-off
behavior, navigation and permission denial. Targeted lint and the web typecheck
also passed. Production source deployment and enabling
`REPORTS_APP_ENABLED=true` were then separately approved.

Production web deployment `5b861f98-53de-486f-bb6d-706e169b9773` reached SUCCESS
with Reports enabled globally. The clean 4,416-file snapshot differs from
previous web deployment `a6f42952-6ba3-4595-bc0d-4397591b3bcc` only in the
authorization module and its tests; unrelated worktree changes were excluded.
Postflight verified the matching runtime source SHA256 and all four enabled
report/export permissions through the real production module. Invoice and
production billing permissions remain enabled with Sandbox off. HTTPS health
returns 200, anonymous `/reports` redirects to login, overview/financial APIs
return private/no-store 401, and the invoice API still requires authentication.
Admin and worker deployments are unchanged. No global Admin flag was changed
by this step; authenticated Reports browser acceptance and the remaining global
rollout work are still pending.

The user subsequently reported saving both remaining Admin flags globally.
Read-only checks confirmed all four global flags enabled without expiry, zero
plan/workspace overrides, and effective invoice sharing and QuickBooks flags for
the existing Starter workspace. The Admin database role correctly denied the
app-only evaluation function; effective checks were rerun with the web role
without changing grants. QuickBooks' environment opt-in is still unset.
The QuickBooks settings and Google Calendar connection tables both exist;
Calendar's existing web configuration passes its non-network parser when
simulated enabled. Activation of those two web environment gates is pending
approval. No Google grant, calendar event, export or customer message was made.

The user then approved `QUICKBOOKS_EXPORT_ENABLED=true` and
`GOOGLE_CALENDAR_ENABLED=true` on production web. Both were saved without an
automatic deployment, then the existing web image was redeployed as
`3d69ee30-99d3-46c3-bf2d-2795cf1f8d79`; it reached SUCCESS.
Read-only runtime checks confirm QuickBooks' actual release evaluator true,
Calendar's active configuration valid, invoice sharing globally enabled, and
Reports and live billing still enabled with Sandbox off. Public health returns
200. No source was uploaded in this activation; no provider authorization,
calendar event, export or email was created. Slack's earlier credential
remediation and worker setup, and the remaining global feature implementations,
are still pending.

The user explicitly deferred private Slack client-secret replacement until the
end. Slack remains disabled; do not activate it with credentials whose earlier
exposure has not been remediated.

The approved global Square implementation now treats the workspace rollout
restriction as optional. Without it, explicit checkout enablement applies
globally; a valid UUID still permits scoped rollback and malformed/wildcard
values fail closed. Existing worker selection already handles an unset filter
and rechecks each workspace's authorization, paid entitlement, sharing flag,
merchant/location binding, document snapshot and stable provider idempotency
keys; no queue/authorization rewrite was needed. Deposit links remain
independently gated. Node 22 reproduced the old global-enable failure, then
passed all 21 Square tests, targeted lint and data/web/worker typechecks.
Read-only production worker preflight validated its production Square
configuration and all three tables, finding zero connections, invoice checkouts
and estimate checkouts. Source deployment and enabling Square globally on web
and worker were approved, but the user redirected to Slack before source
curation, saved-variable changes or deployment. Square remains off; no provider
call, link or payment was made. The user then requested help finding the
production Slack app or replacing its client secret. Guide private credential
replacement without inspecting or capturing the credential page.

The user moved Slack remediation forward: privately matched the production
app's Client ID, replaced its client secret, and applied the pending web-only
change. Deployment `a12d835d-7f95-4f06-827e-a237fa80307f` reached SUCCESS.
The initially unchanged CLI-readable value was due to a pending Railway edit,
not evidence that the user had failed to replace it. The user then confirmed
activating public distribution after completing the hard-coded-information
confirmation; source review verified per-workspace OAuth and encrypted
webhooks. Marketplace/commercial review remains separate.

The worker fix moves explicitly enabled Slack outside the
embedding/Admin-export task gate, retaining `WORKER_TASKS=retention`.
Node 22 regression reproduced the skipped Slack startup, then passed all 25
focused worker/config/Slack tests, targeted lint and worker typechecking.
Tests exercise the real entry point, enabled/disabled polling, no embedding
startup and graceful poller shutdown. The starter now logs the content-free
`worker.slack_delivery_started` event. Read-only preflight found both Slack
tables and zero connections or deliveries. The clean 4,417-file worker snapshot
differs only in the entry, starter and new test, excluding unrelated Square
work. After explicit approval, only the dedicated web Slack encryption key was
copied privately to worker; no OAuth client secret or OpenAI key was copied.
Worker deployment `83423cc3-83a9-47b5-9e8c-31fba2b417fd` reached SUCCESS before
web activation. Its actual source hashes matched the reviewed entry/starter,
and logs confirmed `worker.slack_delivery_started` and `worker.ready`.
Web was then enabled and its existing image redeployed successfully as
`34c556db-db5a-45fa-be8b-042336988303`.

Post-activation runtime checks confirmed both Slack flags, valid configurations,
matching dedicated keys/origins and retained `WORKER_TASKS=retention`.
No Slack delivery or worker startup failures were observed. Reports source
and enabled Reports, QuickBooks, Calendar, invoice and live billing gates were
preserved; all four global Admin flags still evaluate true, and Square and
sandbox billing remain off. Public health returned 200, Reports redirected
anonymous users to login, and Reports/invoice APIs retained 401/private-no-store
responses. Read-only counts at activation were zero Slack connections/deliveries.
The user subsequently confirmed receipt of the explicit Slack test message,
accepting the normal-user OAuth connection and test delivery. Enabling the
integration for automatic alerts and observing a real automatic alert remain
unconfirmed; no workspace grant or Slack message was submitted by the assistant.

After confirming Slack works, the user explicitly approved resuming Square.
Node 22 revalidation passed all 21 Square tests and targeted lint. Private
runtime preflight confirmed production configuration and matching Square
applications, encryption keys and origins on web/worker, with no workspace
restriction and zero connections, invoice checkouts or estimate checkouts.
Clean snapshots were compared against all running source files: only the
shared Square guard and its test changed, retaining Slack on worker and
Reports/live billing on web.

Worker deployment `cef0cf94-285d-43c5-8116-cbd9a5cc025b` reached SUCCESS before
web deployment `a447b9ba-5a63-41e4-bdb2-b8399102f1fb`. Both have provider,
checkout and estimate-deposit flags enabled in Square production, with no
workspace filter. Postflight exercised the real global checkout/deposit
evaluators and verified all 4,417 worker and 4,416 web source files against
their reviewed snapshots. Worker readiness and Slack startup were confirmed
in retention mode, with no related Square/Slack/startup failure events observed.
Existing global release flags, live billing and private authentication
boundaries remain intact, and health returned 200. Square tables remained empty;
no provider grant, hosted payment link or transaction was created. Normal-user
OAuth, an active USD card-processing location and provider-backed checkout
acceptance were pending at activation. The user subsequently confirmed
completing live Square authorization, location selection, connection testing
and saving settings. The user then confirmed successful invoice creation,
Square payment-link generation and invoice delivery to the client. That flow
is accepted as user-reported; payment collection and automatic reconciliation
are not established. The client invoice must not be canceled as test cleanup.

The user subsequently confirmed the Square app displays the $1 invoice and
approved implementing global Gmail capture next. Read-only checks found matching
Gmail OAuth credentials/keyrings, valid active keys and the production callback
on web and the dedicated Gmail service. Current web rejects missing pilot
workspace/source lists; the dedicated service has no deployment or AI key.
All required Gmail tables exist and were empty. No mail was read.

The approved local change adds explicit `CAPTURE_GMAIL_SCOPE=global`, requiring
both pilot lists empty and preserving scoped mode by default. Web availability,
OAuth and publication share that policy. The dedicated worker discovers current
connected workspaces and their complete non-archived Gmail source groups,
including drafts needed for initial readiness. Bounded 100-workspace pages wrap
rather than imposing a rollout cap; later connections need no restart. Existing
source approval, account binding, tenant permissions, paid entitlements,
new-mail eligibility, AI budgets and supervised Intake Review remain intact.
Startup emits the content-free `worker.gmail_delivery_started` event.

Node 22 validation passed 54 focused unit tests, affected data/worker/web
typechecks, targeted lint and 40 disposable-database rehearsal groups. Tests
include 101-workspace discovery, fresh readiness, revoked/foreign credentials,
OAuth races and existing ingestion safeguards.

The user separately approved deployment and dedicated-service configuration.
Preflight found the Gmail service also lacked its database connection, origin,
task mode and build/runtime settings. These were configured using the existing
worker-role database connection and approved web AI key, transferred privately;
OAuth credentials/keyrings were preserved. The service uses
`WORKER_TASKS=gmail`, explicit global mode, production origin/environment and
disabled tracing. The regular worker was not changed.

Dedicated Gmail deployment `4f5250ae-b6a9-4f60-9a5b-5e8bf7add66c` reached
SUCCESS before web deployment `3ababebc-efcc-40e1-86b9-e6bdc708563c`.
Complete deployed manifests matched the reviewed 4,418-file worker and
4,416-file web candidates. Runtime checks confirmed global mode, matching
OAuth/keyring/AI credentials and origins/callbacks, the actual
`salesmora_worker` database role, startup/readiness events and no Gmail failures.
The regular Slack/Square worker remains
`cef0cf94-285d-43c5-8116-cbd9a5cc025b`, and all previously enabled release
gates, global Admin flags and live billing remain intact. Health/login/API
authentication probes passed. Gmail account/credential/readiness/window/job
counts remain zero. No real Gmail or model request was made by the assistant;
normal-user consent, sample approval, publication and new-message ingestion
acceptance are still pending.

| Resource | Source / networking | Requirement |
| --- | --- | --- |
| `postgres` + volume | [Postgres Dockerfile](../infra/postgres/Dockerfile), private only; volume `/var/lib/postgresql/data`, `PGDATA` in a subdirectory | PostgreSQL 17/pgvector; unique production DB and owner credential. The custom image does not establish Railway PITR support; prove an independent backup/restore strategy. |
| `redis` + volume | Pinned image/config in [staging IaC](../.railway/railway.ts), private only; `/data` | Password, AOF, `appendfsync everysec`, `noeviction`, persistence and recovery; verify actual runtime settings. |
| `web` | [web Dockerfile](../infra/railway/web.Dockerfile); public HTTPS, `/api/health` | Owner-only pre-deploy migration, least-privilege runtime role, Railway-supplied port; health is liveness, not database readiness. |
| `worker` | [worker Dockerfile](../infra/railway/worker.Dockerfile), private, no public domain, persistent process | Distinct production queue; start after migrations; 40-second drain; monitor actual jobs. `retention` also runs several non-AI tasks, not just retention. |
| Files bucket | Railway private S3-compatible bucket, separately from staging | Configure both web and worker and back it up with corresponding encryption keys. No public object access. |
| `admin` | [Admin Dockerfile](../infra/railway/admin.Dockerfile), private port 3003, no public Railway domain | Separate DB role, auth and MFA, behind Access; no unauthenticated health exemption or migration runner. |
| `admin-tunnel` | Digest-pinned `cloudflared` image per staging IaC; private connector | Dedicated production tunnel, `TUNNEL_TOKEN`; route only to private Admin, unmatched routes 404. |
| `forms-gateway` | [gateway Dockerfile](../infra/railway/forms-gateway.Dockerfile), separate public forms hostname, `/healthz` | Only if forms are in scope. Private upstream to web; no DB/provider secrets. Validate trusted edge and no bypass. |
| `gmail-worker` | Same worker image, separate private service with `WORKER_TASKS=gmail` | Only for approved Gmail delivery; distinct scope and keyring; do not replace the regular worker. |
| Audit archive/verifier | No deployable production service currently provided | Deferred until after launch. Do not create a service from the local-only rehearsal and claim archival works; the intended isolated worker, roles, bucket, scheduler and verifier still need implementation. |

Storybook, Mailpit, RustFS and local test databases are development tools, not
production services. A scanner service is not effective until the application
actually integrates and validates it.

## 4. Environment-variable transfer matrix

Copy **names and intended configuration**, not `.env.local` or staging secret
values. Create new production credentials and private URLs. Store recovery
keys in Railway for now; share an exact secret only
between the services indicated. Compare this inventory with the current
[.env.example](../.env.example), the code and approved release before deploying;
feature-specific settings may evolve. Do not print values or commit them.

| Service | Names / production action |
| --- | --- |
| Postgres | `POSTGRES_DB`, `POSTGRES_USER`, new `POSTGRES_PASSWORD`, `PGDATA`; private connection references. |
| Redis | New `REDIS_PASSWORD`; construct authenticated private `REDIS_URL`. |
| Web | `NODE_ENV=production`, `DATABASE_URL` (web role), `MIGRATION_DATABASE_URL` (owner, pre-deploy), `DATABASE_ROLE_ENFORCED=true` after provisioning; new `BETTER_AUTH_SECRET`, production `BETTER_AUTH_URL`, `CUSTOMER_APP_URL`, reviewed `TERMS_VERSION`; `EMAIL_PROVIDER=resend`, `EMAIL_FROM`, new `RESEND_API_KEY`; storage variables below. |
| Worker | `NODE_ENV=production`, `DATABASE_URL` (worker role), `DATABASE_ROLE_ENFORCED=true`, `REDIS_URL`, distinct `WORKER_QUEUE_NAME`, reviewed `WORKER_TASKS`; `BETTER_AUTH_URL`, `CUSTOMER_APP_URL`, email transport and storage settings for enabled tasks. Start with `retention` only after confirming its other active tasks. |
| Provisioning only | `DB_WEB_PASSWORD`, `DB_WORKER_PASSWORD`, `DB_ADMIN_APP_PASSWORD` (minimum 24 characters) and owner `MIGRATION_DATABASE_URL`; provision roles separately from migrations, then remove passwords from runtime services when practical. |
| Web + worker storage | `OBJECT_STORAGE_ENDPOINT`, `OBJECT_STORAGE_BUCKET`, `OBJECT_STORAGE_REGION`, `OBJECT_STORAGE_ACCESS_KEY_ID`, `OBJECT_STORAGE_SECRET_ACCESS_KEY`, `OBJECT_STORAGE_URL_STYLE`, new shared `FILE_MASTER_KEY` (32 bytes, base64). Preserve the key for all retained ciphertext and backups; never rotate by simply replacing it. |
| Admin | `ADMIN_ENVIRONMENT=production`, `ADMIN_DATABASE_URL` (admin role), new `ADMIN_AUTH_SECRET`, `ADMIN_AUTH_URL`, `ADMIN_WEBAUTHN_RP_ID`, `ADMIN_ACCESS_TEAM_DOMAIN`, `ADMIN_ACCESS_AUD`, `CUSTOMER_APP_URL`, `BETTER_AUTH_URL`, `REDIS_URL`, `WORKER_QUEUE_NAME`, and email transport where required. `ADMIN_EMAIL_VERIFICATION_SECRET` and a different `ADMIN_EMAIL_CHANGE_SECRET` must match web; keep exports and legal controls off until reviewed. |
| Tunnel | `TUNNEL_TOKEN` only on `admin-tunnel`. |
| Forms | Web: `CAPTURE_PUBLIC_ORIGIN`, independent `CAPTURE_CONTEXT_SECRET`, `CAPTURE_ABUSE_SECRET`, `CAPTURE_INGRESS_SECRET`, `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`, `CAPTURE_CLIENT_IP_MODE`, `CAPTURE_TRUSTED_IP_HEADER`, `CAPTURE_REQUESTS_PER_MINUTE`, `CAPTURE_SOURCE_REQUESTS_PER_MINUTE`, `CAPTURE_MAX_PENDING_ITEMS`, `CAPTURE_MAX_RETAINED_BYTES`, `CAPTURE_CHALLENGE_AFTER`, `CAPTURE_ATTEMPT_LIMIT`. Gateway: same `CAPTURE_PUBLIC_ORIGIN` and ingress secret, `CAPTURE_UPSTREAM_URL`, `CAPTURE_GATEWAY_EDGE`, `CAPTURE_GATEWAY_MAX_INFLIGHT`. Worker/web: scoped `CAPTURE_PUBLICATION_WORKSPACE_IDS` and shared `CAPTURE_READINESS_SECRET`; worker `CAPTURE_READINESS_URL`. Keep `CAPTURE_SUBMISSIONS_ENABLED`, `CAPTURE_WEBSITE_PUBLICATION_ENABLED`, `CAPTURE_SCHEDULER_ENABLED` false until individually approved. See [4f configuration](lead-capture-integration-step-4f-rollout.md#variables-and-initial-operating-caps) and [.env.example](../.env.example). |
| AI | Web: `CHAT_ENABLED=false` initially, `CHAT_MODEL`, `CHAT_MONTHLY_WORKSPACE_TOKENS`, `OPENAI_API_KEY` when approved. Worker: key when `WORKER_TASKS=all`. Set `LANGSMITH_TRACING=false` and `LANGCHAIN_TRACING_V2=false`. |
| Gmail | Web + dedicated Gmail worker: `BETTER_AUTH_URL`, `CAPTURE_GMAIL_ENVIRONMENT=production`, `CAPTURE_GMAIL_ACTIVE_KEY_ID`, `CAPTURE_GMAIL_CREDENTIAL_KEYS`, `CAPTURE_GMAIL_CLIENT_ID`, `CAPTURE_GMAIL_CLIENT_SECRET`, exact `CAPTURE_GMAIL_REDIRECT_URI`, `CAPTURE_GMAIL_SCOPE`, `CAPTURE_GMAIL_WORKSPACE_IDS`, `CAPTURE_GMAIL_DELIVERY_SOURCES`, `CAPTURE_GMAIL_CONNECTIONS_ENABLED` and `CAPTURE_GMAIL_DELIVERY_ENABLED`. Approved global mode uses `CAPTURE_GMAIL_SCOPE=global` with both lists empty; default scoped mode requires lists. Worker also requires `WORKER_TASKS=gmail`, `OPENAI_API_KEY` and disabled tracing. Activation requires approval. Preserve old keyring entries for restore/rotation. |
| Calendar / Slack | Web: `GOOGLE_CALENDAR_ENABLED`, `GOOGLE_CALENDAR_CLIENT_ID`, `GOOGLE_CALENDAR_CLIENT_SECRET`, `GOOGLE_CALENDAR_ENCRYPTION_KEY`; Slack web + regular worker: `SLACK_INTEGRATION_ENABLED`, `SLACK_INTEGRATION_ENCRYPTION_KEY`, and web OAuth `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET`. The deployed worker fix supports Slack in retention mode without OpenAI. |
| Square | Web + invoice worker, only after approval: `SQUARE_ENABLED`, `SQUARE_ENVIRONMENT=production`, `SQUARE_PRODUCTION_APPLICATION_ID`, `SQUARE_PRODUCTION_APPLICATION_SECRET`, a new shared `SQUARE_ENCRYPTION_KEY`, `SQUARE_CHECKOUT_ENABLED`, `SQUARE_CHECKOUT_TEST_WORKSPACE_ID`, and optionally `SQUARE_ESTIMATE_DEPOSIT_ENABLED`. Both services need the same `BETTER_AUTH_URL`. Checkout is restricted to the specified workspace; use separate production credentials, key and database. |
| Marketing | Web and regular worker: `MAILCHIMP_CLIENT_ID`, `MAILCHIMP_CLIENT_SECRET`, `MAILCHIMP_ENCRYPTION_KEY`, `MAILCHIMP_ENROLLMENT_ENABLED`; corresponding `CONSTANT_CONTACT_CLIENT_ID`, `CONSTANT_CONTACT_CLIENT_SECRET`, `CONSTANT_CONTACT_ENCRYPTION_KEY`, `CONSTANT_CONTACT_ENROLLMENT_ENABLED`. Recommend delivery flags false pending suppression acceptance; the user chose both flags true during setup. |
| Legal / exports | `ADMIN_LEGAL_PUBLIC_ORIGIN` on Admin and legal workers; `ADMIN_LEGAL_CHANGES_ENABLED`, `LEGAL_NOTICE_DELIVERY_ENABLED`, `LEGAL_ACTIVATION_ENABLED` stay false pending review. `ADMIN_WORKSPACE_EXPORTS_ENABLED` on Admin and worker; separate shared `ADMIN_EXPORT_MASTER_KEY` on web and worker only if approved. Export worker requires `all`. |
| Release-gated features | `BILLING_ENABLED=true` is active on production web/worker/Admin; keep `BILLING_SANDBOX_ENABLED=false`. December 14 approval enabled `ESTIMATE_EMAIL_ENABLED`, `INVOICE_APP_ENABLED`, `INVOICE_SHARING_ENABLED` and `INVOICE_EMAIL_ENABLED` on web, with the three delivery/sharing flags on worker. All four Admin flags are now globally enabled; `REPORTS_APP_ENABLED=true`, `QUICKBOOKS_EXPORT_ENABLED=true` and `GOOGLE_CALENDAR_ENABLED=true` are deployed on web. Square gates remain off pending global code support and approved rollout. Do not configure sandbox Stripe/Square credentials in production. |

Never set local/test overrides such as `TEST_DATABASE_URL`,
`TEST_APP_DATABASE_URL`, `ADMIN_ACCESS_DEV_EMAIL`, `SALESMORA_TEST_SERVER`,
`CHAT_TEST_PROVIDER` or `CAPTURE_TURNSTILE_TEST_ORIGIN` in production.
Railway-managed `PORT` and `RAILWAY_ENVIRONMENT_NAME` are platform context,
not copied credentials; do not spoof staging to bypass feature gates.

### Initial variables and startup order

This is a review checklist, not a command to deploy. Apply a fresh infrastructure
plan only after separate approval and an exact variable/deployment sequence has
been reviewed. Creating the whole graph can trigger deployments before variables
are ready. Do not copy secret values or live OAuth grants from staging.

1. **Database and Redis:** configure `POSTGRES_DB`, `POSTGRES_USER`, a new
   `POSTGRES_PASSWORD`, `PGDATA` and a new `REDIS_PASSWORD` using production
   values and private networking. Confirm persistence and pgvector. Use the
   bucket's actual endpoint, region and restricted credentials; do not guess
   Railway-generated values.
2. **Provisioning:** create independent production role passwords and owner
   `MIGRATION_DATABASE_URL`. Run reviewed migrations and the role-provisioning
   procedure in the appropriate order; verify grants before enforcing runtime
   roles. Do not leave the database owner as the application runtime login.
3. **Web and regular worker:** configure separate runtime `DATABASE_URL`s,
   authentication and origin settings, production email and storage variables,
   and a unique queue. Set the regular worker's `WORKER_TASKS` explicitly:
   an omitted value defaults to `all`, which can start unrelated tasks.
   Review the effects of `retention` before using it. Keep customer routing and
   feature flags off until the corresponding gates pass.
4. **Admin, tunnel and forms:** configure separate Admin authentication and
   database credentials, Cloudflare Access and tunnel values, and the forms
   ingress/Turnstile settings. Test Admin privacy and access denial before
   publishing its route; leave form publication and submissions disabled until
   reviewed.
5. **Gmail and other providers:** set `WORKER_TASKS=gmail` on the dedicated
   Gmail worker; its start command refuses other or missing values. Add the
   production Google keyring and credentials only after their approved setup,
   keeping connection and delivery disabled until acceptance. Configure other
   providers independently using the [provider checklists](#provider-by-provider-production-setup).

Use the [database roles runbook](database-roles.md#railway-rollout-staging-then-production)
as a reference, but review its staging-first sequence for the empty production
database instead of copying staging credentials or assuming roles exist. Backups,
monitoring and other release gates remain required before launch. Isolated
restore is deferred until after launch.

## 5. Production database migration plan

Production PostgreSQL is running and the initial application migrations were
applied on December 11, 2026. Application roles have not been provisioned and
application services remain offline. The backup service reported a completed
run; independent backup and monitoring checks and recoverability remain
unverified. Further changes require their own approval.

### Candidate migration release

The local source inventory on 2026-12-11 found 53 tracked migration files at
commit `907baecf`, from the fresh baseline through
`202612080001_starter_plan.ts`, plus the untracked
[billing webhook retention migration](../packages/data/src/baseline-migrations/202612080002_billing_webhook_retention.ts).
The user selected the complete tracked sequence **plus** the billing
retention migration and its related deletion rehearsal for the proposed
candidate, subject to source review and testing. The existing billing foreign key restricts deleting a
subscription while a webhook receipt references it; the candidate migration
preserves receipts while clearing their workspace reference so workspace
deletion can proceed. Review retention and privacy requirements for the
remaining provider identifiers before release.

The migration image must also include the matching
[baseline implementation](../packages/data/src/baseline/),
[runner](../packages/data/src/baseline-runner.ts), migration entrypoint,
dependencies and lockfile. Freeze an explicit source snapshot and its image
digest; do not infer inclusion from the worktree or add unrelated uncommitted
changes. The untracked migration and modified rehearsal are not part of the
tracked commit and must be explicitly incorporated into the reviewed release
if approved. This inventory and the earlier local migration rehearsal are not
a complete code/security review or verification of the final image. Review
and test the exact candidate before release.

A local session-only snapshot was prepared from commit
`907baecf5899eb2fb17ed7afa9d61cc346c98fd5` with only the billing migration,
deletion rehearsal, subsequently approved baseline-test fix and one-shot
image sources added or replaced. The 4,524 tracked files and selected changes
were checked against their inputs, excluding installed dependencies; the snapshot contains 54 migration
files. SHA-256 at snapshot time: billing migration
`9efff3814e4293d3e32809ef8c608fef9470fd2a07e8347494e1bcd82cedd62c`;
deletion rehearsal
`a76e351416010c113996b0652f1e43f650965567a2f83184ab6c801e5bb1af3f`;
baseline rehearsal
`63e024403769bdb42483d61177a058e22760446f5fe74b259a5ed82779e92c4a`.
The session snapshot is not an immutable release artifact; reverify it before
use. Against a disposable local PostgreSQL database, all 54 migrations
completed, the ledger matched, a second run applied nothing, required
extensions were present, and the selected billing-deletion rehearsal passed.
The broader baseline schema rehearsal also passed after correcting its
pre-existing comparison to account for the added nullable
`squareDepositRevision` column.

The local [one-shot image](../infra/railway/migration.Dockerfile) was built
from the snapshot and tested twice against a disposable database: all 54
migrations were recorded and the second run applied no additional migrations.
Its temporary local database already had `vector` installed; independently
verify production extension availability and migration-owner privileges.
The image rejects missing target configuration and runs as a non-root Node 22
user. Its local image ID was
`sha256:a90d3682872cff23a3e0c6860dc9191ab42d8487a1e75245d37e6247438f623e`;
this local ID is not a published registry digest.

On December 11, 2026, the local snapshot was rechecked against all 4,524
tracked files at the candidate commit: only the two selected rehearsal files
differed, and the five added files matched the selected worktree inputs.
Their three previously recorded rehearsal and migration hashes also matched.
The local image tag still resolved to the tested image ID; inspection of a
stopped container found all 654 data-source files, including 54 migration
files, and the checked package manifests, workspace manifest and lockfile
identical to the snapshot. Snapshot-installed `node_modules` were excluded;
installed image dependencies were not compared. The local image is Linux
`arm64`; Railway subsequently built a separate `amd64` image. This check did
not make the snapshot immutable.

On December 11, 2026 at 15:27 UTC, a read-only production PostgreSQL
inspection connected as `salesmora` to `salesmora_production` on PostgreSQL
17.11. The migration ledger and lock table were absent. The checks found no
non-system schemas other than `public`, or non-extension relations, routines
or standalone types in `public` of the kinds checked by the fresh-baseline
runner. Only `plpgsql` was installed; `vector` 0.8.7 was available but not
installed. The database owner was `salesmora`, a superuser with database and
public-schema CREATE privileges. This was a metadata inspection, not a
complete inventory of every object type or an authorization to migrate.
This was repeated before the approved run described below.

### Production migration execution

On December 11, 2026, the user approved the combined database phase, including
the temporary service, owner-credential reference, migration and cleanup.
Beforehand the same local image was run twice against disposable PostgreSQL
with `vector` available but not installed; it installed the required extensions
and its ledger matched all 54 candidate files after both runs. The production
preflight confirmed the expected private hostname, owner, available extensions,
fresh-schema checks, no other database clients and approximately 4.4 GiB free
on the PostgreSQL volume.

Railway built the reviewed snapshot for Linux `amd64` and ran deployment
`37fb59ca-0384-4ea2-bd74-072832832467` in the temporary private service, with
one replica, no recurring schedule and restart policy `NEVER`. The build
reported image digest
`sha256:2d2c2e74965aeee9475851bf96e8f972c0811e09f1814a0cd2aa6e46945df306`.
The runtime log reported successful completion; Railway showed `SUCCESS` with
the service stopped. A subsequent read-only database check matched all 54
ledger names to the snapshot, found the migration lock clear, counted 218
public and 29 Admin tables, verified key user/workspace/staff tables, and
confirmed `vector` 0.8.7, `pgcrypto`, `pg_trgm` and `plpgsql` installed.
This was not a comprehensive functional, permissions or security review.

The temporary service and its variable reference were removed. The production
infrastructure plan then reported no differences; application services remain
offline. The first production backup and independent recovery verification
remain outstanding. Keep customer traffic and imports disabled until backup
completion and monitoring are verified under the accepted exception.

1. **Freeze the release:** agree on the exact source, lockfile, migration
   files and resulting image before building. The worktree contains an
   untracked
   [billing retention migration](../packages/data/src/baseline-migrations/202612080002_billing_webhook_retention.ts);
   decide explicitly whether it belongs in the release. The migration runner
   discovers files in its migration directory, including untracked files
   copied into an image. Do not upload the dirty workspace wholesale.
2. **Rehearse locally:** on Node 22 and disposable PostgreSQL 17 with the
   required extensions available, migrate a fresh database using the exact
   reviewed source and image. Verify the migration ledger and expected public
   and Admin schemas, extension versions, role-grant behavior and a second
   migration run. Record failures and timing; test the image and command that
   will actually be used. The existing migrated-backup rehearsal is useful
   evidence, but it does not validate the eventual production image.
3. **Check the real target:** immediately before a separately approved
   migration, confirm the explicit Railway project, production environment,
   private database, running PostgreSQL version, extension availability,
   migration ledger, schema objects, owner privileges and storage capacity.
   Do not assume the database is empty based only on earlier checks. If it
   contains unexpected objects, a legacy ledger or data, stop and review;
   never reset it to make migrations pass.
4. **Resolve protection before execution:** establish an appropriate
   off-volume backup before changing any database containing data. If a
   fresh, empty database is confirmed and the backup service is not yet
   available, explicitly review that exception and its risks before proceeding.
   The user deferred restore procedures and drills, so recoverability remains
   unverified. Do not treat Railway volume persistence as a backup.
5. **Choose execution and approve separately:** the configured
   [production web service](../.railway/production.ts) runs
   [migrate.ts](../packages/data/src/migrate.ts) as a pre-deploy step; a
   successful pre-deploy can be followed by web startup, so approving a
   migration does not implicitly approve deploying or exposing web. The user
   selected an isolated one-shot migration context to keep those
   actions separate. It needs its own reviewed image, private networking,
   credentials, cost and explicit approval before configuring or running it.
   The local image requires `MIGRATION_TARGET=production`,
   `MIGRATION_CONFIRM=salesmora_production` and `MIGRATION_DATABASE_URL`; it
   currently accepts only `postgres.railway.internal/salesmora_production`
   for that target. Verify the actual private hostname and the image's guards
   before production use. Local tests use `MIGRATION_TARGET=local-test` and a
   localhost or `host.docker.internal` database ending in `_test`. The image
   does not use a `DATABASE_URL` fallback.
6. **Run once and verify:** use only the owner `MIGRATION_DATABASE_URL` in the
   approved private migration context. The
   [fresh-baseline runner](../packages/data/src/baseline-runner.ts) checks for
   incompatible ledgers and occupied schemas and runs migrations under a
   transaction and advisory lock. Monitor sanitized output; verify the
   complete ledger against the frozen release, schema and extensions, and
   check for unexpected errors. A network failure during commit can leave an
   ambiguous outcome; inspect the ledger and schema before retrying.
7. **After success:** separately provision and verify the backup and
   application roles, configure their distinct secrets and deploy services
   only after their own approvals. Migrations do not configure backups,
   application runtime access, external integrations or monitoring.
8. **On failure:** stop, preserve sanitized diagnostics and inspect the
   actual database state. The fresh baseline is forward-only. Do not drop the
   database, reset its volume, force the migration ledger or blindly retry;
   review a forward fix or recovery plan appropriate to the observed state.

### Proposed exception: migrate before the first backup

**Accepted December 11, 2026.** The ordinary rule is to establish an
appropriate off-volume backup before changing production. Because the current
database appears fresh and the backup service and credentials do not yet
exist, the user accepted the following narrow exception, not permission to run:

- Apply only to the initial, separately approved one-shot migration of
  `salesmora_production`. Immediately beforehand, repeat the target, ledger
  and schema inspection, investigate any unexpected objects or data, and stop
  if emptiness cannot be established. Repeat the other preflight checks in
  step 3 above, including the private host, extension availability, owner
  privileges, storage capacity and reviewed release.
- Expect the migration to create schemas, tables, routines, extensions,
  initial configuration and a migration ledger. The owner is a superuser;
  limit credential exposure and use only the separately reviewed migration
  context. The local rehearsal is evidence, not proof of production success.
- A transaction and advisory lock reduce some risks but do not replace a
  backup. A failure or uncertain commit can still require investigation,
  cause downtime or leave an outcome that must be established before any
  retry. Never reset a production database or assume lost state can be
  reconstructed without an approved recovery plan.
- Until the first successful production backup, newly created migration state
  and any other data have no off-volume backup. Keep application services
  offline and do not accept customer traffic or import data during that
  window. Separately approve and configure backup access and the service,
  then verify the first completed backup and its monitoring before application
  activation. Upload verification is not a restore drill: recovery remains
  unproven, as previously acknowledged.
- If an unexpected object, existing data or other changed condition is found,
  this exception no longer applies. Stop and review an appropriate backup
  and migration plan; do not remove or overwrite anything to proceed.

The subsequent combined database-phase approval covered the one-shot service,
its owner reference, the initial migration and cleanup. It did not authorize
backup credentials, a backup service or application deployment.

### One-shot Railway service and cost proposal

The initial execution and cleanup are recorded above. This proposal remains
guidance for any future separately approved one-shot migration.

- Use a separate temporary private `migration` service in the production
  environment and `us-east4-eqdc4a`, with one replica and no public domain,
  TCP proxy, volume, healthcheck, cron schedule or external-provider secrets.
  Build from the reviewed snapshot using
  [migration.Dockerfile](../infra/railway/migration.Dockerfile); compare
  the uploaded source and resulting deployment with the approved candidate.
  The locally tested image ID is not a Railway registry digest.
- Set the restart policy to **Never**, rather than Railway's default
  **On Failure**, so a failed run is investigated instead of automatically
  retried. The process exits on completion and Railway documents a zero-exit
  deployment as `Completed`. Verify the exact deployed settings and one-shot
  behavior before allowing execution.
- Supply `MIGRATION_TARGET=production`,
  `MIGRATION_CONFIRM=salesmora_production` and the owner
  `MIGRATION_DATABASE_URL` only in the approved private migration context.
  Confirm the actual private DNS and database target match the image guard;
  never print the connection string or place it in source, shell arguments
  or logs. Review who can inspect the service's variables. Keep confirmation
  and owner credentials absent until the separately approved execution.
- Service creation, setting changes or deployment may start or redeploy a
  process. Railway stages many changes but networking changes can apply
  immediately; inspect the exact changeset and behavior rather than assuming
  creation is inert. Disable automatic source deploys. After the approved run,
  verify the ledger and deployment exit, then separately remove the
  deployment and owner credentials. Railway can initiate deployments for
  platform maintenance, so a stopped process or `Never` restart policy alone
  is not a guarantee against a later deployment.
- The image currently has no job timeout. Before execution, agree on an
  operational time limit and how to stop and investigate a stuck or ambiguous
  migration; stopping a process does not prove whether its transaction
  committed. Do not automatically retry. Coordinate the web pre-deploy
  migration and other database users to avoid overlapping changes.
- Railway's published container rates as checked on 2026-12-11 are
  approximately $0.000463 per vCPU-minute and $0.000231 per GB-minute of
  memory. For illustration, 10 minutes at an average 1 vCPU and 0.5 GB would
  consume about **$0.0058** in service compute before any applicable included
  usage. This is not a quote: actual usage, PostgreSQL compute, egress,
  minimums, account plan and other services can change the total. Railway
  documents service builds as free; verify current billing and monitor the
  deployment rather than assuming no charge.

References: [Railway deployment lifecycle](https://docs.railway.com/deployments/reference),
[restart policies](https://docs.railway.com/deployments/restart-policy),
[staged changes](https://docs.railway.com/deployments/staged-changes),
[private networking](https://docs.railway.com/networking/private-networking)
and [pricing](https://docs.railway.com/pricing/plans).

## 6. Ordered release and acceptance

1. **Freeze and review:** approve scope, code/lockfile, exact migration set,
   changes to infrastructure and variables, rollback compatibility and
   external-provider setup. Rehearse on isolated staging with fictional data.
   The curated baseline is fresh-only; an existing historical ledger requires a
   separately designed upgrade or explicitly approved rebuild, never an
   automatic reset.
2. **Protect data:** establish encrypted off-volume DB and object backups,
   Railway-held recovery keys and alerting. Recovery procedures, restore-time
   deletion handling and RPO/RTO verification are deferred until after launch.
   Any pre-backup migration of a confirmed empty production database requires
   the separate review described in the migration plan above.
3. **Provision private dependencies:** create Postgres, Redis and bucket; check
   pgvector, persistence, private networking, role privileges and capacity.
   Configure production secrets without exposing values.
4. **Deploy:** review the production IaC plan for unintended deletion. Deploy
   web with the reviewed migration pre-deploy command, provision roles using
   the owner procedure, switch runtime URLs to restricted roles and enforce
   them. Deploy the matching worker, then private Admin/tunnel and any approved
   optional services. Check migration/worker version compatibility and drain
   old workers when event formats change.
5. **Verify before traffic:** check HTTPS/DNS, app liveness plus DB-backed
   registration/login, verification/reset/invitations, workspace isolation,
   role and cross-tenant denials, worker status and job progress, storage
   behavior, Admin Access/MFA and no bypass. Exercise selected integrations with
   controlled accounts and approved bounded data; verify signing and duplicate
   delivery. Verify log redaction, external alerts and service restart behavior.
   Restore drills are deferred. Never run reset/seed/E2E fixtures against production.
6. **Canary and go/no-go:** approve legal documents, support readiness,
   monitoring, rate limits, costs, privacy/security and rollback owners; open
   only approved traffic and feature scopes. Record evidence without secrets or
   personal data. Monitor errors, queues, provider deliveries, storage and
   spend, then expand only with explicit approval.
7. **Rollback:** stop new traffic or disable the affected flag/provider
   delivery; retain previous deployment IDs and restore compatible images.
   Leave additive migrations in place unless a separately approved data
   recovery is required. Never reset volumes, blindly roll back migrations or
   restore over live data without an incident-specific plan.

## Decisions and evidence still needed

Confirm the decisions above and record outstanding legal approvals,
backup and alert delivery evidence, incident escalation, upload-risk
review, Admin access group and integration pilots. A decision in this document
does not establish that the corresponding service is configured or a gate is
met. The developer guide links to the detailed runbooks.
