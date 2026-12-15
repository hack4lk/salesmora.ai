import { bucket, defineRailway, image, project, service, volume } from "railway/iac";

export default defineRailway((context) => {
  if (!context.isEnvironment('production')) throw Error('This configuration is restricted to production.');
  const postgresVolume = volume("postgres-volume", { alerts: { usage: { "100": {}, "80": {}, "95": {} } }, allowOnlineResize: true, region: "us-east4-eqdc4a", sizeMB: 5000 });
  const redisVolume = volume("redis-volume", { alerts: { usage: { "100": {}, "80": {}, "95": {} } }, allowOnlineResize: true, region: "us-east4-eqdc4a", sizeMB: 5000 });
  const worker = service("worker", {
    build: { buildEnvironment: "V3", builder: "DOCKERFILE", dockerfilePath: "infra/railway/worker.Dockerfile" },
    replicas: { "us-east4-eqdc4a": 1 },
    deploy: { drainingSeconds: 40, restartPolicyMaxRetries: 3 },
  });
  const gmailWorker = service("gmail-worker", {
    build: { buildEnvironment: "V3", builder: "DOCKERFILE", dockerfilePath: "infra/railway/worker.Dockerfile" },
    start: "sh -c 'if [ \"${WORKER_TASKS:-}\" != gmail ]; then echo \"gmail-worker requires WORKER_TASKS=gmail\" >&2; exit 1; fi; exec node --import tsx src/index.ts'",
    replicas: { "us-east4-eqdc4a": 1 },
    deploy: { drainingSeconds: 40, restartPolicyMaxRetries: 3 },
  });
  const web = service("web", {
    build: { buildEnvironment: "V3", builder: "DOCKERFILE", dockerfilePath: "infra/railway/web.Dockerfile" },
    healthcheck: "/api/health",
    healthcheckTimeout: 120,
    preDeploy: "node --import /app/packages/data/node_modules/tsx/dist/loader.mjs /app/packages/data/src/migrate.ts",
    replicas: { "us-east4-eqdc4a": 1 },
    deploy: { drainingSeconds: 100, restartPolicyMaxRetries: 3 },
  });
  const redis = service("redis", {
    source: image("redis:7.4-alpine@sha256:858f009f9709ce576febc734aa78b8f6d624b82571f9ddb6bda4377c833b3499"),
    start: "sh -c 'exec /usr/local/bin/docker-entrypoint.sh redis-server --bind 0.0.0.0 :: --requirepass \"${REDIS_PASSWORD:?}\" --appendonly yes --appendfsync everysec --maxmemory-policy noeviction' ",
    replicas: { "us-east4-eqdc4a": 1 },
    deploy: { drainingSeconds: 40, restartPolicyMaxRetries: 3 },
    volumeMounts: { "/data": redisVolume },
  });
  const postgres = service("postgres", {
    build: { buildEnvironment: "V3", builder: "DOCKERFILE", dockerfilePath: "infra/postgres/Dockerfile" },
    replicas: { "us-east4-eqdc4a": 1 },
    deploy: { drainingSeconds: 40, restartPolicyMaxRetries: 3 },
    volumeMounts: { "/var/lib/postgresql/data": postgresVolume },
  });
  const backup = service("backup", {
    build: { buildEnvironment: "V3", builder: "DOCKERFILE", dockerfilePath: "infra/railway/backup.Dockerfile" },
    replicas: { "us-east4-eqdc4a": 1 },
    deploy: { cronSchedule: "0 8 * * *", restartPolicyType: "NEVER" },
  });
  const gateway = service("forms-gateway", {
    build: { buildEnvironment: "V3", builder: "DOCKERFILE", dockerfilePath: "infra/railway/forms-gateway.Dockerfile" },
    healthcheck: "/healthz",
    healthcheckTimeout: 60,
    replicas: { "us-east4-eqdc4a": 1 },
    deploy: { drainingSeconds: 40, restartPolicyMaxRetries: 3 },
  });
  const admin = service("admin", {
    build: { buildEnvironment: "V3", builder: "DOCKERFILE", dockerfilePath: "infra/railway/admin.Dockerfile" },
    replicas: { "us-east4-eqdc4a": 1 },
    deploy: { drainingSeconds: 100, restartPolicyMaxRetries: 3 },
  });
  const adminTunnel = service("admin-tunnel", {
    source: image("cloudflare/cloudflared:2026.10.7@sha256:4955524aeaa379e154023d5a027c250f7b35041a2e7e950cf13f144bc9b9c5ba"),
    start: "cloudflared tunnel --no-autoupdate run",
    replicas: { "us-east4-eqdc4a": 1 },
    deploy: { drainingSeconds: 40, restartPolicyMaxRetries: 3 },
  });
  const files = bucket("salesmora-production-files", { region: "iad" });
  const production = {
    variables: { managed: false },
    resources: [worker, gmailWorker, web, redis, postgres, postgresVolume, redisVolume, files, gateway, admin, adminTunnel, backup],
  };
  return project("salesmora", production);
});
