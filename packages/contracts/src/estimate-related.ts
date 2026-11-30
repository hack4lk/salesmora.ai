import { z } from "zod";
import type { EstimateStatus, EstimateParentType } from "./estimate";

export const relatedEstimatesQuerySchema = z.object({
  workspaceId: z.uuid(),
  recordType: z.enum(["lead", "job", "customer"]),
  recordId: z.uuid(),
  includeHidden: z.boolean().default(false),
  page: z.number().int().min(1).max(100_000).default(1),
}).strict();
export type RelatedEstimatesQuery = z.infer<typeof relatedEstimatesQuerySchema>;

export type RelatedEstimateRow = {
  id: string;
  number: string;
  revision: number;
  name: string;
  status: EstimateStatus;
  archived: boolean;
  totalCents: number | null;
  href: string;
  parent: { type: EstimateParentType; number: string };
};
export type RelatedEstimatesResult = {
  rows: RelatedEstimateRow[];
  total: number;
  page: number;
  pageSize: number;
  canCreate: boolean;
  readVersion: string;
};

export const estimateCustomerParentsQuerySchema = z.object({
  workspaceId: z.uuid(),
  customerId: z.uuid(),
  type: z.enum(["lead", "job"]),
  q: z.string().trim().max(200).default(""),
}).strict();
export type EstimateCustomerParentsQuery = z.infer<typeof estimateCustomerParentsQuerySchema>;
export type EstimateParentOption = {
  id: string;
  number: string;
  name: string;
  detail: string;
  status: string;
};

export const estimateIntakeQuerySchema = z.object({
  workspaceId: z.uuid(),
  kind: z.enum(["customer", "lead", "job"]),
  q: z.string().trim().max(200).default(""),
  customerId: z.uuid().optional(),
}).strict();
export type EstimateIntakeQuery = z.infer<typeof estimateIntakeQuerySchema>;

export const estimateIntakeCustomerSchema = z.object({
  id: z.uuid(), name: z.string(), email: z.string(), serviceAddress: z.string(),
}).strict();
export const estimateIntakeRecordsSchema = z.array(z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("customer"), id: z.uuid(), customer: estimateIntakeCustomerSchema }).strict(),
  z.object({ kind: z.literal("lead"), id: z.uuid(), number: z.string(), name: z.string(),
    status: z.string(), customer: estimateIntakeCustomerSchema.nullable() }).strict(),
  z.object({ kind: z.literal("job"), id: z.uuid(), number: z.string(), name: z.string(),
    status: z.string(), customer: estimateIntakeCustomerSchema.nullable() }).strict(),
])).refine(records => records.every(record => record.kind !== "customer" || record.id === record.customer.id),
  { message: "Customer selection must match its customer identity." });
export type EstimateIntakeRecord = z.infer<typeof estimateIntakeRecordsSchema>[number];
