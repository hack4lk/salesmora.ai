import { createHash, randomUUID } from "node:crypto";
import type { Knex } from "knex";

export async function consumePublicRead(
  db: Knex,
  namespace: string,
  requesterKey: string,
) {
  if (!/^[a-z][a-z0-9-]{0,39}$/.test(namespace) ||
      !requesterKey || requesterKey.length > 200) {
    throw new RangeError("A valid public-read namespace and bounded requester key are required.");
  }
  const key = `${namespace}:${createHash("sha256").update(requesterKey).digest("hex")}`;
  const now = Date.now();
  const [bucket] = await db("rateLimits").insert({
    id: randomUUID(), key, count: 1, lastRequest: now,
  }).onConflict("key").merge({
    count: db.raw('CASE WHEN "rateLimits"."lastRequest" < ? THEN 1 ELSE "rateLimits".count + 1 END', [now - 60_000]),
    lastRequest: db.raw('CASE WHEN "rateLimits"."lastRequest" < ? THEN ? ELSE "rateLimits"."lastRequest" END', [now - 60_000, now]),
  }).returning("count");
  return bucket.count <= 60;
}
