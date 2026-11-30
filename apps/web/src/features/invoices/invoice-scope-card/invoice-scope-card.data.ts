import { documentScopeCardData } from "../../documents/document-scope-card/document-scope-card.data";

export const invoiceScopeCardData = {
  ...documentScopeCardData,
  description: "Shown on the customer invoice. Keep staff-only details in the separate Internal notes card.",
  readOnly: "You can view this scope, but you cannot edit it.",
} as const;

export const invoiceScopeCardStoryData = {
  notice: "Component preview with fictional data. Nothing is saved or sent.",
  value: "Remove existing cabinets and countertops.\nInstall replacement cabinets and coordinate the final walkthrough.",
  updated: "Install replacement cabinets.\nConfirm site access before scheduling.",
  error: "Review the scope before continuing.",
} as const;
