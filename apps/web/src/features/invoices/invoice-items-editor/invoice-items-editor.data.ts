import type { ItemsEditorCopyOverrides } from "../../estimates/estimate-items-editor/estimate-items-editor";

export const invoiceItemsEditorData = {
  locked: "You can view these line items, but you cannot edit them.",
  catalogHint: "Select a material to copy its name, unit and available selling price. Changes here affect only this invoice.",
  catalogNoPrices: "You can select materials, but catalog prices are restricted. Enter an invoice price yourself.",
  catalogSnapshot: "Copied from Materials. Later catalog changes do not update this invoice.",
  emptyHint: "Add a custom line or select from Materials.",
  tooMany: "An invoice can contain at most 100 line items. Remove the extra lines.",
} satisfies ItemsEditorCopyOverrides;

export const invoiceItemsEditorStoryData = {
  notice: "Component preview with fictional line items. Nothing is saved or sent.",
  items: [
    { id: "installation", description: "Cabinet installation", quantity: "8", unitPrice: "85.00", taxable: false, included: false },
    { id: "materials", description: "Cabinet hardware", quantity: "1", unitPrice: "320.00", taxable: true, included: false },
  ],
} as const;
