# Knowledge publication: staging and production

`apps/worker/src/publish-staging.ts` and `apps/worker/src/publish-production.ts` are dedicated operator commands for the approved Railway `salesmora` regular worker and the matching private database. Both use the shared `publish-knowledge.ts` workflow and never load `.env.local`. The original local-only seed/evaluation commands retain their guards. No public HTTP publishing endpoint, new database migration or new service is added.

## Preview and publish

Review the corpus and deploy the updated regular worker image to staging first. Open the matching Railway worker shell explicitly:

```sh
railway ssh --project e0865ab2-d136-4e6c-a1bd-e96af3e52e74 --environment staging --service worker
```

Inside the staging worker, use the existing TypeScript loader:

```sh
cd /app/apps/worker
node --import ./node_modules/tsx/dist/loader.mjs src/publish-staging.ts
node --import ./node_modules/tsx/dist/loader.mjs src/publish-staging.ts --publish DIGEST_FROM_PREVIEW
```

After staging publication, repeat-run and authenticated how-to/citation acceptance pass, deploy the reviewed worker image to production:

```sh
railway ssh --project e0865ab2-d136-4e6c-a1bd-e96af3e52e74 --environment production --service worker
```

Inside the production worker:

```sh
cd /app/apps/worker
node --import ./node_modules/tsx/dist/loader.mjs src/publish-production.ts
node --import ./node_modules/tsx/dist/loader.mjs src/publish-production.ts --publish DIGEST_FROM_PREVIEW
```

Preview does not connect to PostgreSQL, Redis or OpenAI and needs no provider key. It returns the current corpus digest, counts, embedding space, and conservative UTF-8 token upper bound. Inspect `knowledge/operations/manifest.json` and the Markdown before publishing. The manifest includes the Integrations overview and six connector guides. The planned campaign article remains a negative retrieval control, since publication still excludes planned content from chat retrieval.

Publishing requires `OPENAI_API_KEY` in the target worker, with permission for the embedding endpoint. Configure credentials through Railway secrets, never source or chat, and keep environments separate. Production currently reuses its existing production web credential privately; staging retains its own credential. The web service separately needs a key that permits chat Responses and embeddings before `CHAT_ENABLED=true`. The persistent worker can remain `WORKER_TASKS=retention`; this command calls the existing ingestion service directly and exits. It does not need a queue or Redis.

Each command checks exact project/environment/service IDs, environment name, production Node mode and private database hostname/name. The shared regular worker service ID is `6a92c5f4-6cad-4a68-9059-f3dc1297c4b0`; the private host must be `postgres.railway.internal` on port 5432.

| Command | Environment ID | Database |
| --- | --- | --- |
| `publish-staging.ts` | `41e4f7c2-f517-49ed-9c8e-6b654b926982` | `salesmora_staging` |
| `publish-production.ts` | `abfca907-f4a9-490d-91aa-79afd1ef0e2c` | `salesmora_production` |

Local, cross-environment, other-service and test-override targets fail closed. These are operator mistake guards, not a substitute for Railway account access controls. The reviewed digest changes with article versions or embedding space. Unknown flags, a missing/stale digest, empty/duplicate content, more than 30 articles and a total upper bound over 100,000 tokens are refused before mutation.

## Publication and recovery

A session advisory lock rejects another publisher before ingestion. Each article reuses the existing deterministic identity, draft/current-head transitions, vector validation and atomic publication. Already published versions make no new embedding call. Changed text becomes unpublished until its new vectors are ready. Missing articles retire only after all current articles succeed. Failed partial runs are safe to repeat using the same reviewed digest; completed versions are reused. Existing source permission/role/plan/status filters remain mandatory.

Requests use the pinned `text-embedding-3-small` / 1536 space, a 30-second provider timeout and ten-minute total publication deadline. There are no automatic publisher retries. Ingestion usage is recorded as `corpus_embedding`, separate from workspace allowances, with conservative reservations retained for unknown usage. The command prints only a fixed success/failure event, digest and counts; no raw errors, keys, database URLs, article contents or vectors. A failed run exits nonzero.

After publishing, verify a repeat run reports all articles unchanged and perform role-filtered retrieval/citation checks. Preview and mocked tests do not establish real vector publication or semantic quality. Enable chat only after staging provider configuration and bounded live checks are ready. Do not run the local evaluation/browser fixtures against staging; they can reset test resources or use fictional provider overrides.

OpenAI embedding format: [official embedding guide](https://developers.openai.com/api/docs/guides/embeddings).

## First staging attempt

The deployed preview matched the reviewed corpus. The first embedding request failed because OpenAI returned `credit_balance_exhausted`; subsequent bounded availability diagnostics confirmed `insufficient_quota`. One article remains draft, no vectors are published, and the failed corpus usage call is retained. After the API organization has credits, rerun preview/publish with the current digest; no manual database cleanup is needed.

## Funded staging retry — October 13, 2026

After the user funded the API organization, the same reviewed digest published all eight articles and 23 vectors. A repeat invocation reported zero published and eight unchanged articles. Twelve direct role/product-status retrieval and citation checks passed, including Field restrictions, Owner-only permissions help and planned campaign exclusion. Three live semantic queries returned the expected articles. These direct help checks use synthetic default-policy contexts and are distinct from public authenticated application checks. The earlier draft was resumed safely; no manual cleanup or guard bypass was needed.

## Current publication acceptance — December 15, 2026

Read-only checks before this release found zero articles and vectors in both current live databases. The October record above is historical, not evidence of current database content. Chat was enabled but could not ground product guidance until this corpus was published.

Reviewed corpus digest: `7498aaf895afa42e7762ae6846be9341f64be713d97d2a18b5703a359fb4d807`. It contains 16 articles, 48 chunks and a conservative token upper bound of 24,255. Fifteen articles describe implemented features; the planned campaign article is indexed only as a negative retrieval control. Stale lead-stage, navigation, capture-assistant and Square guidance was corrected before publication.

| Environment | Regular worker deployment | Publication | Repeat |
| --- | --- | --- | --- |
| Staging | `c48ef349-d5d9-427f-abda-60ace87c0364` | 16 published, 48 vectors | 0 published, 16 unchanged |
| Production | `56441337-ab66-464a-97f1-7a3c83dddc74` | 16 published, 48 vectors | 0 published, 16 unchanged |

Both deployed source manifests matched the curated candidates. Regular workers remain in `retention` mode, with existing configuration preserved except for the deliberately added production embedding credential. Web deployments were unchanged; no Gmail worker, gateway or Admin deployment was part of publication. Worker status reported ready, registered retention/workflow maintenance and one worker on each expected queue.

In each database, all current heads match reviewed article versions/status, all 48 vectors have 1536 dimensions, Owner retrieval finds Create a lead, and the planned article remains unavailable. Synthetic capability-restricted Owner contexts retain assistant access but cannot retrieve/read Create a lead or Permissions help when `leads.create` and `permissions.manage` are removed. These are direct server access-filter controls, not a real Field login. Each environment recorded 16 completed `corpus_embedding` usage calls; repeat publication added none.

Authenticated Home chat in both environments answered **How do I create a lead?** with the Home/Create lead procedure, required customer name and requested service, and versioned guide citations. Both returned HTTP 200 and `turn.completed`, without failure or business-action events. A cited Create a lead route returned HTTP 200 with the actual guide content in each environment. Staging also answered a follow-up correctly: email may be blank, but an entered email must be valid, citing Lead fields and Create a lead. These checks do not certify every assistant tool or pending provider integration.

## Expanded Help corpus: local preview only — December 18, 2026

The approved local corpus now covers estimates, invoices, jobs and scheduling, work orders, leads, customers, workflow types and management, reports, and Lead Capture. The roles, navigation, assistant usage, and integration overview articles were refreshed. Navigation no longer describes unsupported workspace switching, and assistant guidance distinguishes knowledge-only Help chat from the general record/action assistant.

Provider-free preview using `loadCorpus` and the publisher's `publicationPlan`:

- Digest: `6adbe8d90c4d11a4891388c439e1323c59bf1f9366280c35ba23404f883f5cef`.
- 26 articles and 133 chunks; 25 implemented articles contain 131 chunks.
- The planned campaign negative control contributes the remaining article and two chunks and stays excluded from retrieval.
- Conservative UTF-8 token upper bound: 77,092 of the publisher's 100,000 limit.
- Embedding space remains `text-embedding-3-small` with 1536 dimensions.
- Compared with the local Git HEAD: 10 new, four updated, and 12 unchanged articles. These are source comparisons, not live database publication counts.
- Node 22 corpus and publication-plan validation: 17 tests passed across two suites.

This is not a staging or production acceptance result. No OpenAI calls, database connections, deployment, or publication were performed for this preview. A target-worker preview must match the reviewed digest before a separately approved staging publication. Confirm repeat-run reuse, role/capability filtering, semantic retrieval, and the Help assistant's grounded answers and insufficient-information behavior before seeking production approval. Help-page answers must not display source links; the general assistant's versioned citations remain a separate check.
