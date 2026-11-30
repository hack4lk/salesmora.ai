export const invoiceLinkedRecordData = {
  description: "An invoice belongs to an existing customer, directly or through a lead or job.",
  source: (number: string, revision: number) => `Selected estimate: ${number} · Accepted revision ${revision}.`,
  stories: {
    notice: "Component preview with fictional records. Nothing is saved or converted.",
    source: { number: "EST-2048", revision: 2 },
  },
} as const;
