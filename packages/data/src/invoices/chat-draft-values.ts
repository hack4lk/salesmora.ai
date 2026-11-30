import { invoiceDraftValuesSchema, type InvoiceDraftChatInput, type InvoiceDraftValues } from "@salesmora/contracts";
import { InvoiceDraftValidationError } from "./drafts";

function quoted(value: string, message: string, field: string) {
  if (!value) {
    if (/\b(?:clear|remove|delete|empty)\b/i.test(message) && message.toLowerCase().includes(field)) return;
    throw new InvoiceDraftValidationError(`Explicitly request clearing ${field}.`);
  }
  if (!message.includes(value)) throw new InvoiceDraftValidationError("Quote each changed value exactly in your request.");
}
function numberQuoted(value: string, message: string) {
  const tokens = message.match(/(?<![\w.,$-])\$?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?!\w|[.,]\d)/g) ?? [];
  if (!tokens.some(token => token.replace(/[$,]/g, "") === value))
    throw new InvoiceDraftValidationError("Quote each changed amount or quantity exactly in your request.");
}

type CatalogItem = { id: string; name: string; unit: string; sku: string; unitPrice: string };
export async function invoiceChatDraftValues(
  baseline: InvoiceDraftValues, input: InvoiceDraftChatInput, message: string,
  findCatalog: (ref: string) => Promise<CatalogItem>,
): Promise<InvoiceDraftValues> {
  const values = structuredClone(baseline), changes = input.changes;
  const labels = { name: "name", recipientName: "recipient", recipientEmail: "email", serviceAddress: "address",
    scope: "scope", internalNotes: "note", paymentLink: "payment link", message: "message",
    paymentTerms: "payment terms", termsNote: "terms", issueDate: "issue date", dueDate: "due date" };
  for (const field of ["name", "recipientName", "recipientEmail", "serviceAddress"] as const) {
    const value = changes[field];
    if (value !== null && value !== values.details[field]) { quoted(value, message, labels[field]); values.details[field] = value; }
  }
  for (const field of ["scope", "internalNotes", "paymentLink"] as const) {
    const value = changes[field];
    if (value !== null && value !== (values[field] ?? "")) { quoted(value, message, labels[field]); values[field] = value; }
  }
  for (const field of ["message", "paymentTerms", "termsNote", "issueDate", "dueDate"] as const) {
    const value = changes[field];
    if (value !== null && value !== values.terms[field]) { quoted(value, message, labels[field]); values.terms[field] = value; }
  }
  if (changes.taxRate !== null && changes.taxRate !== values.totals.taxRate) {
    numberQuoted(changes.taxRate, message); values.totals.taxRate = changes.taxRate;
  }
  if (changes.discount !== null && JSON.stringify(changes.discount) !== JSON.stringify(values.totals.discount)) {
    if (changes.discount.type === "none") {
      if (!/\b(?:remove|clear|no)\s+(?:the\s+)?discount\b/i.test(message))
        throw new InvoiceDraftValidationError("Explicitly request removing the discount.");
    } else numberQuoted(changes.discount.value, message);
    values.totals.discount = changes.discount;
  }
  if (changes.items !== null) {
    const used = new Set<number>();
    const items: InvoiceDraftValues["items"] = [];
    for (const item of changes.items) {
      const match = item.savedLineId?.match(/^saved-(\d+)$/);
      const index = match ? Number(match[1]) - 1 : -1;
      const saved = index >= 0 ? baseline.items[index] : undefined;
      if (item.savedLineId && (!saved || used.has(index)))
        throw new InvoiceDraftValidationError("Use each saved invoice line at most once.");
      if (saved) used.add(index);
      if (item.description !== saved?.description) quoted(item.description, message, "description");
      if (item.quantity !== saved?.quantity) numberQuoted(item.quantity, message);
      if (item.unit && item.unit !== (saved?.catalog?.unit ?? saved?.unit ?? "") && item.priceSource !== "catalog")
        quoted(item.unit, message, "unit");
      if (item.taxable !== (saved?.taxable ?? false)) {
        const negative = /\b(?:not\s+taxable|non[- ]taxable|no\s+tax|tax[- ]exempt)\b/i.test(message);
        if (item.taxable ? negative || !/\btax(?:able|ed)?\b/i.test(message) : !negative)
          throw new InvoiceDraftValidationError("Explicitly specify whether the line is taxable.");
      }
      if (item.included !== (saved?.included ?? false)) {
        const negative = /\b(?:not\s+included|remove\s+(?:the\s+)?included|charge\s+for)\b/i.test(message);
        if (item.included ? negative || !/\b(?:included|include|free|no charge)\b/i.test(message) : !negative)
          throw new InvoiceDraftValidationError("Explicitly specify whether the line is included.");
      }
      let price: string, catalog = saved?.catalog, unit = item.unit;
      if (saved && item.priceSource === "saved" && item.unitPrice === saved.unitPrice) {
        if (saved.catalog && item.unit && item.unit !== saved.catalog.unit)
          throw new InvoiceDraftValidationError("A catalog line keeps its catalog unit. Provide a price to use a different unit.");
        price = saved.unitPrice;
      }
      else if (item.priceSource === "user" && item.unitPrice && item.priceQuote &&
          item.priceQuote.replace(/[$,]/g, "") === item.unitPrice) {
        numberQuoted(item.unitPrice, message);
        quoted(item.priceQuote, message, "price");
        price = item.unitPrice;
        catalog = undefined;
      } else if (item.priceSource === "user" && item.included && item.unitPrice === "0" && item.priceQuote &&
          /^(?:free|no charge|included at no charge)$/i.test(item.priceQuote)) {
        quoted(item.priceQuote, message, "price");
        price = item.unitPrice;
        catalog = undefined;
      } else if (item.priceSource === "catalog" && item.catalogRef) {
        quoted(item.catalogRef, message, "catalog item");
        const found = await findCatalog(item.catalogRef);
        price = found.unitPrice;
        unit = found.unit;
        catalog = { id: found.id, name: found.name, unit: found.unit, sku: found.sku };
      } else throw new InvoiceDraftValidationError("Provide each line price explicitly or choose an accessible catalog item.");
      items.push({ description: item.description, quantity: item.quantity, unitPrice: price,
        taxable: item.taxable, included: item.included,
        ...(unit ? { unit } : {}),
        ...(catalog ? { catalog } : {}) });
    }
    for (const [index, item] of baseline.items.entries()) {
      if (!used.has(index) && (!/\b(?:remove|delete)\b/i.test(message) || !message.includes(item.description)))
        throw new InvoiceDraftValidationError("Explicitly identify every line to remove.");
    }
    values.items = items;
  }
  const parsed = invoiceDraftValuesSchema.safeParse(values);
  if (!parsed.success) throw new InvoiceDraftValidationError("Complete the invoice details and valid amounts before requesting a review.");
  return parsed.data;
}
