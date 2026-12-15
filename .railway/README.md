# SalesMora staging infrastructure

`.railway/railway.ts` describes the existing services (including `forms-gateway`), their two persistent volumes and the already-created files bucket (declared to preserve it), plus the newly created private `admin` and `admin-tunnel` services. Admin application deployment and secure connector configuration remain pending. It targets only the `salesmora` project / `staging` environment. All variable values are unmanaged and remain in Railway, including credentials and private URL references. Follow the [Admin staging runbook](../docs/admin-staging.md); Admin must stay private behind Cloudflare Access and Tunnel.

Use Node 22, pnpm from the repository's packageManager field, and Railway CLI 5.66.0 or newer. Install with `pnpm install --frozen-lockfile`. Confirm the linked project/environment with `railway status` before these commands:

```sh
railway config plan --environment staging
railway config apply --environment staging
railway up --service web --environment staging --detach
railway up --service worker --environment staging --detach
```

Review each plan. Whole-project configuration can delete a service or volume if omitted; retain all resources in this file. Do not pass destructive confirmation flags without reviewing an intentional destructive change. Do not use include-variables, decrypt-variables or show-values when capturing evidence: they can expose credentials. A source upload does not automatically apply IaC, and no GitHub auto-deploy is connected.

The JSON/TOML Config as Code format is deprecated and cannot be enabled for these new services. Keep this as the canonical staging authoring file. See [the staging runbook](../docs/railway-staging.md) for credentials, service setup, release gates and deployment evidence.

The user applied the Lead Capture gateway configuration. The maintained default now includes `forms-gateway`. [forms-staging.ts](forms-staging.ts) delegates to that definition with a staging environment guard, so either entry point retains the same resources. See the [4f rollout runbook](../docs/lead-capture-integration-step-4f-rollout.md) for the remaining deployment, DNS, credentials and verification steps.

## Production candidate

[production.ts](production.ts) is a separate, production-only candidate based on
the staging definition, with Virginia placement, a distinct bucket and a Gmail
worker. The Gmail worker refuses to start unless `WORKER_TASKS=gmail` is
explicitly configured. Variables remain unmanaged. The user chose the staging
template's 5 GB volumes and one replica per service as initial production
sizing; capacity is not yet validated. The definition does not implement
backups or establish integration readiness.

Preview only, using Node 22:

```sh
railway config plan --file .railway/production.ts --environment production
```

The December 10, 2026 preview against the empty production environment proposed
11 additions and no changes or deletions. The user approved the pinned plan and
it was applied; the follow-up plan showed no differences. Production variables,
application deployments and backups remain incomplete. Redis was subsequently
configured and verified; it logged a memory-overcommit warning requiring
review. PostgreSQL's initial variables were set without deploying its image.
PostgreSQL was then deployed separately from an isolated Dockerfile-only
context; an authenticated query confirmed PostgreSQL 17.11 and pgvector 0.8.7
availability. Application migrations and role provisioning have not run. The
Admin tunnel failed to start without configuration. Review a fresh plan, costs,
credentials, deployment ordering and the
[launch gates](../docs/production-launch-plan.md) before later changes.

On December 11, 2026, Railway marked the isolated production `backup` service
deployment `45e3cda6-e8d4-4438-9ee8-174c4048a3b8` successful. The existing daily
08:00 UTC schedule was verified. A manual run at 16:35 UTC completed in 10
seconds (`0fa5d95b-6369-466d-a2ec-6d2d5fb16ee0`). The runner verified the encrypted
database dump, manifest and completion marker in Cloudflare R2 and received a
successful Healthchecks response. The run reported zero file objects. A restore
drill remains outstanding.
