import { estimateIdSchema, estimateParentTypeSchema } from "@salesmora/contracts";

export const estimateParentContexts = {
  lead: { table: "leads", column: "leadId", label: "Lead" },
  job: { table: "jobs", column: "jobId", label: "Job" },
  customer: { table: "customers", column: "customerId", label: "Customer" },
} as const;

export function estimateParentId(row: {
  parentType?: unknown;
  leadId?: unknown;
  jobId?: unknown;
  customerId?: unknown;
}) {
  const type = estimateParentTypeSchema.parse(row.parentType);
  return estimateIdSchema.parse(row[estimateParentContexts[type].column]);
}

export const estimateParentNumberSQL = `CASE
  WHEN e."parentType" = 'lead' THEN 'LD-' || lpad(l."leadNumber"::text, 4, '0')
  WHEN e."parentType" = 'job' THEN 'J-' || lpad(j."jobNumber"::text, 4, '0')
  WHEN e."parentType" = 'customer' THEN 'CU-' || lpad(c."customerNumber"::text, 4, '0')
END`;
