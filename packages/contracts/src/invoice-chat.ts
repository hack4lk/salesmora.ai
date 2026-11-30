import { z } from "zod";

export const invoiceChatReferenceSchema = z.union([
  z.uuid(),
  z.string().max(64).regex(/^INV-\d{4,}$/i)
    .refine(value => Number(value.slice(4)) > 0 && Number(value.slice(4)) <= 2147483647),
]);

export const invoiceChatQuerySchema = z.object({
  request: z.object({
    operation: z.literal("get"),
    invoiceRef: invoiceChatReferenceSchema.nullable(),
  }).strict(),
}).strict();
export const invoiceChatToolParameters = z.toJSONSchema(invoiceChatQuerySchema, { io: "input", target: "draft-7" });
delete invoiceChatToolParameters.$schema;

export const invoiceChatReadEvidenceSchema = z.object({
  ids: z.array(z.uuid()).max(50).refine(ids => new Set(ids).size === ids.length),
}).strict();
