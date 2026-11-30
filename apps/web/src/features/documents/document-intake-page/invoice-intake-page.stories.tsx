import type { Meta } from "@storybook/nextjs-vite";
import { fn } from "storybook/test";
import { directConversionWorkspace, documentIntakeSearchFixture } from "../document-intake/document-intake.data";
import { DocumentIntakePage } from "./document-intake-page";
import * as stories from "./document-intake-page.stories";

const meta = {
  title: "Invoices/DocumentIntakePage",
  component: DocumentIntakePage,
  tags: ["!dev"],
  parameters: { layout: "fullscreen" },
  decorators: [Story => <main className="mx-auto min-h-screen max-w-6xl bg-canvas p-4 sm:p-8"><Story /></main>],
  args: {
    documentType: "invoice",
    workspaceId: directConversionWorkspace,
    viewerId: "intake-page-story-viewer",
    allowedKinds: ["customer", "job", "lead"],
    search: documentIntakeSearchFixture,
    onContinue: fn(),
  },
} satisfies Meta<typeof DocumentIntakePage>;
export default meta;

export const InvoiceStartingChoices = stories.InvoiceStartingChoices;
export const InvoiceEstimateSelection = { ...stories.InvoiceEstimateSelection, tags: ["dev"] };
export const InvoiceCustomerSelection = stories.InvoiceCustomerSelection;
export const InvoiceWorkSelection = stories.InvoiceWorkSelection;
export const InvoiceFromJob = stories.InvoiceFromJob;
export const InvoiceFromCustomerProfile = stories.InvoiceFromCustomerProfile;
export const AccessUnavailable = stories.AccessUnavailable;
export const MobileInvoice = stories.MobileInvoice;
