import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { ApiRequestError } from "../../api/api-request";
import {
  directConversionWorkspace, documentIntakeCustomers, documentIntakeEstimateFixtures, documentIntakeEstimateReviewFixture, documentIntakeEstimateSearchFixture,
  documentIntakeFixtures, documentIntakeSearchFixture,
} from "../document-intake/document-intake.data";
import { DocumentIntakePage } from "./document-intake-page";

const meta = {
  title: "Estimates/DocumentIntakePage",
  id: "documents-documentintakepage",
  excludeStories: [
    "InvoiceStartingChoices", "InvoiceEstimateSelection", "InvoiceCustomerSelection",
    "InvoiceWorkSelection", "InvoiceFromJob", "InvoiceFromCustomerProfile",
    "AccessUnavailable", "MobileInvoice",
  ],
  component: DocumentIntakePage,
  parameters: { layout: "fullscreen" },
  decorators: [Story => <main className="mx-auto min-h-screen max-w-6xl bg-canvas p-4 sm:p-8"><Story /></main>],
  args: {
    documentType: "estimate",
    workspaceId: directConversionWorkspace,
    viewerId: "intake-page-story-viewer",
    allowedKinds: ["customer", "job", "lead"],
    search: documentIntakeSearchFixture,
    onContinue: fn(),
  },
} satisfies Meta<typeof DocumentIntakePage>;
export default meta;
type Story = StoryObj<typeof meta>;

export const EstimateInitial: Story = {
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    await expect(c.getByRole("heading", { name: "Create estimate", level: 1 })).toBeVisible();
    const progress = within(c.getByRole("navigation", { name: "Estimate creation progress" }));
    await expect(progress.getByRole("button", { name: "1. Details" }).closest("li")).toHaveAttribute("aria-current", "step");
    await expect(progress.getByRole("button", { name: "2. Review" })).toBeDisabled();
    await expect(progress.getByRole("button", { name: "3. Send" })).toBeDisabled();
    await expect(c.getByRole("button", { name: "Continue to estimate details" })).toBeDisabled();
    await expect(args.onContinue).not.toHaveBeenCalled();
  },
};

export const InvoiceStartingChoices: Story = {
  args: {
    documentType: "invoice",
    conversion: { search: documentIntakeEstimateSearchFixture, direct: { review: documentIntakeEstimateReviewFixture, onConvert: fn() } },
  },
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    await expect(c.getByRole("heading", { name: "Create invoice", level: 1 })).toBeVisible();
    const progress = within(c.getByRole("navigation", { name: "Invoice creation progress" }));
    await expect(progress.getByRole("button", { name: "1. Details" }).closest("li")).toHaveAttribute("aria-current", "step");
    await expect(progress.getByRole("button", { name: "2. Review" })).toBeDisabled();
    await expect(progress.getByRole("button", { name: "3. Send" })).toBeDisabled();
    const choices = [
      c.getByRole("radio", { name: /Choose a customer/ }),
      c.getByRole("radio", { name: /Choose a Job or Lead/ }),
      c.getByRole("radio", { name: /Convert an estimate/ }),
    ];
    for (const choice of choices) await expect(choice).toBeVisible();
    const cards = choices.map(choice => {
      const card = choice.closest("label");
      if (!card) throw new Error("Starting choice card is missing.");
      return card.getBoundingClientRect();
    });
    if ((canvasElement.ownerDocument.defaultView?.innerWidth ?? 0) >= 640) {
      await expect(Math.abs(cards[0].top - cards[1].top)).toBeLessThanOrEqual(1);
      await expect(Math.abs(cards[0].top - cards[2].top)).toBeLessThanOrEqual(1);
      await expect(cards[0].right).toBeLessThanOrEqual(cards[1].left);
      await expect(cards[1].right).toBeLessThanOrEqual(cards[2].left);
    } else {
      await expect(cards[0].bottom).toBeLessThanOrEqual(cards[1].top);
      await expect(cards[1].bottom).toBeLessThanOrEqual(cards[2].top);
    }
    await expect(args.onContinue).not.toHaveBeenCalled();
    await expect(args.conversion?.direct.onConvert).not.toHaveBeenCalled();
  },
};

export const InvoiceEstimateSelection: Story = {
  args: {
    documentType: "invoice",
    conversion: { search: documentIntakeEstimateSearchFixture, direct: { review: documentIntakeEstimateReviewFixture, onConvert: fn() } },
  },
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    await userEvent.click(c.getByRole("radio", { name: /Convert an estimate/ }));
    await userEvent.click(await c.findByRole("radio", { name: /EST-2048/ }));
    await waitFor(() => expect(c.getByRole("button", { name: "Convert to invoice Draft" })).toBeEnabled());
    await userEvent.click(c.getByRole("button", { name: "Convert to invoice Draft" }));
    await expect(args.conversion?.direct.onConvert).toHaveBeenCalledWith(await documentIntakeEstimateReviewFixture(documentIntakeEstimateFixtures[0].id));
    await expect(args.onContinue).not.toHaveBeenCalled();
    await expect(c.getByRole("heading", { name: "Create invoice", level: 1 })).toBeVisible();
  },
};

export const InvoiceCustomerSelection: Story = {
  args: {
    documentType: "invoice",
    conversion: { search: documentIntakeEstimateSearchFixture, direct: { review: documentIntakeEstimateReviewFixture, onConvert: fn() } },
  },
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    await userEvent.click(c.getByRole("radio", { name: /Choose a customer/ }));
    await userEvent.click(await c.findByRole("radio", { name: /Jordan Lee/ }));
    await userEvent.click(c.getByRole("button", { name: "Continue to invoice details" }));
    await expect(args.onContinue).toHaveBeenCalledWith(documentIntakeFixtures[4]);
    await expect(args.conversion?.direct.onConvert).not.toHaveBeenCalled();
  },
};

export const InvoiceWorkSelection: Story = {
  args: {
    documentType: "invoice",
    conversion: { search: documentIntakeEstimateSearchFixture, direct: { review: documentIntakeEstimateReviewFixture, onConvert: fn() } },
  },
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    await userEvent.click(c.getByRole("radio", { name: /Choose a Job or Lead/ }));
    await userEvent.click(await c.findByRole("radio", { name: /J-1048/ }));
    await userEvent.click(c.getByRole("button", { name: "Continue to invoice details" }));
    await expect(args.onContinue).toHaveBeenCalledWith(documentIntakeFixtures[0]);
    await expect(args.conversion?.direct.onConvert).not.toHaveBeenCalled();
  },
};

export const InvoiceFromJob: Story = {
  args: { documentType: "invoice" },
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    await expect(c.getByRole("heading", { name: "Create invoice", level: 1 })).toBeVisible();
    await expect(c.getByRole("navigation", { name: "Invoice creation progress" })).toBeVisible();
    await userEvent.click(c.getByRole("radio", { name: /Yes, connect/ }));
    await userEvent.click(await c.findByRole("radio", { name: /J-1048/ }));
    await userEvent.click(c.getByRole("button", { name: "Continue to invoice details" }));
    await expect(args.onContinue).toHaveBeenCalledWith(documentIntakeFixtures[0]);
    await expect(c.getByRole("heading", { name: "Create invoice", level: 1 })).toBeVisible();
  },
};

export const EstimateFromLead: Story = {
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    await userEvent.click(c.getByRole("radio", { name: /Yes, connect/ }));
    await userEvent.click(c.getByRole("tab", { name: "Leads" }));
    await userEvent.click(await c.findByRole("radio", { name: /LD-2084/ }));
    await userEvent.click(c.getByRole("button", { name: "Continue to estimate details" }));
    await expect(args.onContinue).toHaveBeenCalledWith(documentIntakeFixtures[2]);
  },
};

export const InvoiceFromCustomerProfile: Story = {
  args: { documentType: "invoice", customer: documentIntakeCustomers[0] },
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    await expect(c.getByText("Creating for Jordan Lee")).toBeVisible();
    await userEvent.click(c.getByRole("radio", { name: /No, choose/ }));
    await waitFor(() => expect(c.getByRole("button", { name: "Continue to invoice details" })).toBeEnabled());
    await userEvent.click(c.getByRole("button", { name: "Continue to invoice details" }));
    await expect(args.onContinue).toHaveBeenCalledWith(documentIntakeFixtures[4]);
    await expect(c.queryByRole("radio", { name: /Priya Shah/ })).not.toBeInTheDocument();
  },
};

export const AssignedJobsOnly: Story = {
  args: { allowedKinds: ["job"] },
  play: async ({ canvasElement }) => {
    const c = within(canvasElement);
    await expect(c.queryByRole("radio", { name: /No, choose/ })).not.toBeInTheDocument();
    await userEvent.click(c.getByRole("radio", { name: /Yes, connect/ }));
    await expect(await c.findByRole("radio", { name: /J-1048/ })).toBeVisible();
    await expect(c.queryByRole("tab", { name: "Leads" })).not.toBeInTheDocument();
  },
};

export const SearchError: Story = {
  args: { search: async () => { throw new Error("Records could not be loaded. Try again."); } },
  play: async ({ canvasElement }) => {
    const c = within(canvasElement);
    await userEvent.click(c.getByRole("radio", { name: /No, choose/ }));
    await expect(await c.findByRole("alert")).toHaveTextContent("Records could not be loaded.");
    await expect(c.getByRole("button", { name: "Try again" })).toBeVisible();
    await expect(c.getByRole("button", { name: "Continue to estimate details" })).toBeDisabled();
  },
};

export const AccessUnavailable: Story = {
  args: { documentType: "invoice", search: async () => { throw new ApiRequestError("Forbidden", 403, undefined); } },
  play: async ({ canvasElement }) => {
    const c = within(canvasElement);
    await userEvent.click(c.getByRole("radio", { name: /Yes, connect/ }));
    await expect(await c.findByRole("alert")).toHaveTextContent("Access unavailable.");
    await expect(c.getByRole("button", { name: "Continue to invoice details" })).toBeDisabled();
  },
};

export const MobileInvoice: Story = {
  ...InvoiceFromCustomerProfile,
  globals: { viewport: { value: "phone", isRotated: false } },
};
