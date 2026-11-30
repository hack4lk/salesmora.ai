import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { ApiRequestError } from "../../api/api-request";
import { DocumentIntake, type DocumentIntakeRecord, type DocumentIntakeSearch } from "./document-intake";
import {
  directConversionWorkspace, documentIntakeCustomers, documentIntakeData, documentIntakeEstimateFixtures,
  documentIntakeEstimateReviewFixture, documentIntakeEstimateSearchFixture,
  documentIntakeFixtures as fixtures, documentIntakeSearchFixture as search,
} from "./document-intake.data";

const [jordan] = documentIntakeCustomers;
function failFirstActiveSearch(): DocumentIntakeSearch {
  let failed = false;
  return async (request, signal) => {
    await Promise.resolve();
    if (signal.aborted) return [];
    if (!failed) { failed = true; throw new Error(documentIntakeData.loadError); }
    return search(request, signal);
  };
}
const meta = {
  title: "Estimates/DocumentIntake",
  id: "documents-documentintake",
  excludeStories: [
    "InvoiceFromLead", "InvoiceForExistingCustomer", "InvoiceStartingChoices",
    "InvoiceStartingWithCustomer", "InvoiceStartingWithWork", "InvoiceConversionCustomerScope",
    "InvoiceConversionSelectionReset", "InvoiceConversionUnavailable", "InvoiceConversionLoading",
    "InvoiceConversionSearchError", "InvoiceConversionEmpty", "InvoiceConversionInvalidResult",
    "InvoiceConversionStaleResults", "CustomerProfilePreselected", "MobileCustomerIntake",
  ],
  component: DocumentIntake,
  parameters: { layout: "fullscreen" },
  decorators: [Story => <div className="mx-auto max-w-6xl bg-canvas p-4 sm:p-8"><Story /></div>],
  args: {
    documentType: "estimate",
    workspaceId: directConversionWorkspace,
    viewerId: "intake-story-viewer",
    allowedKinds: ["customer", "job", "lead"],
    search,
    onContinue: fn(),
  },
} satisfies Meta<typeof DocumentIntake>;
export default meta;
type Story = StoryObj<typeof meta>;

async function expectInlineRecord(input: HTMLElement) {
  const row = input.closest("label");
  if (!row) throw new Error("Record selection row is missing.");
  const title = row.querySelector("strong");
  const details = title?.nextElementSibling;
  if (!title || !details) throw new Error("Record title or details are missing.");
  await expect(row.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  const copy = title.parentElement;
  if (!copy) throw new Error("Record text container is missing.");
  const badge = copy.nextElementSibling;
  const inputRect = input.getBoundingClientRect(), copyRect = copy.getBoundingClientRect();
  await expect(Math.abs((inputRect.top + inputRect.bottom) / 2 - (copyRect.top + copyRect.bottom) / 2)).toBeLessThanOrEqual(1);
  if (badge) {
    const badgeRect = badge.getBoundingClientRect();
    await expect(copyRect.right).toBeLessThanOrEqual(badgeRect.left);
    await expect(Math.abs((copyRect.top + copyRect.bottom) / 2 - (badgeRect.top + badgeRect.bottom) / 2)).toBeLessThanOrEqual(1);
  }
  if (input.ownerDocument.defaultView && input.ownerDocument.defaultView.innerWidth >= 640) {
    const titleRect = title.getBoundingClientRect(), detailsRect = details.getBoundingClientRect();
    await expect(titleRect.right).toBeLessThanOrEqual(detailsRect.left);
    const titleText = input.ownerDocument.createRange();
    titleText.selectNodeContents(title);
    if (titleText.getClientRects().length === 1) {
      await expect(detailsRect.left - titleText.getBoundingClientRect().right).toBeLessThanOrEqual(12.5);
    }
    await expect(Math.abs((titleRect.top + titleRect.bottom) / 2 - (detailsRect.top + detailsRect.bottom) / 2)).toBeLessThanOrEqual(1);
    if (badge) {
      const badgeRect = badge.getBoundingClientRect();
      await expect(detailsRect.right).toBeLessThanOrEqual(badgeRect.left);
      await expect(Math.abs((detailsRect.top + detailsRect.bottom) / 2 - (badgeRect.top + badgeRect.bottom) / 2)).toBeLessThanOrEqual(1);
    }
  }
}

export const InitialQuestion: Story = {
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    await expect(c.getByRole("button", { name: "Continue to estimate details" })).toBeDisabled();
    await expect(c.queryByRole("searchbox")).not.toBeInTheDocument();
    await expect(args.onContinue).not.toHaveBeenCalled();
  },
};

export const EstimateFromJob: Story = {
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    await userEvent.click(c.getByRole("radio", { name: /Yes, connect/ }));
    const job = await c.findByRole("radio", { name: /J-1048/ });
    await expectInlineRecord(job);
    await expectInlineRecord(c.getByRole("radio", { name: /J-1040/ }));
    await userEvent.click(job);
    await userEvent.click(c.getByRole("button", { name: "Continue to estimate details" }));
    await expect(args.onContinue).toHaveBeenCalledWith(fixtures[0]);
  },
};

export const InvoiceFromLead: Story = {
  args: { documentType: "invoice" },
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    await userEvent.click(c.getByRole("radio", { name: /Yes, connect/ }));
    await userEvent.click(c.getByRole("tab", { name: "Leads" }));
    const lead = await c.findByRole("radio", { name: /LD-2084/ });
    await expectInlineRecord(lead);
    await userEvent.click(lead);
    await userEvent.click(c.getByRole("button", { name: "Continue to invoice details" }));
    await expect(args.onContinue).toHaveBeenCalledWith(fixtures[2]);
  },
};

export const InvoiceForExistingCustomer: Story = {
  args: { documentType: "invoice" },
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    await userEvent.click(c.getByRole("radio", { name: /No, choose/ }));
    await userEvent.type(c.getByRole("searchbox", { name: "Search customers" }), "priya");
    await userEvent.click(await c.findByRole("radio", { name: /Priya Shah/ }));
    await userEvent.click(c.getByRole("button", { name: "Continue to invoice details" }));
    await expect(args.onContinue).toHaveBeenCalledWith(fixtures[5]);
    await expect(c.queryByRole("radio", { name: /Jordan Lee jordan/ })).not.toBeInTheDocument();
  },
};

export const InvoiceStartingChoices: Story = {
  args: {
    documentType: "invoice",
    conversion: { search: documentIntakeEstimateSearchFixture, direct: { review: documentIntakeEstimateReviewFixture, onConvert: fn() } },
  },
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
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
    await userEvent.click(choices[2]);
    await userEvent.type(c.getByRole("searchbox", { name: "Search estimates" }), "2048");
    await waitFor(() => expect(c.queryByRole("radio", { name: /EST-2051/ })).not.toBeInTheDocument());
    const estimate = await c.findByRole("radio", { name: /EST-2048/ });
    await expectInlineRecord(estimate);
    await expect(c.getByRole("button", { name: "Convert to invoice Draft" })).toBeDisabled();
    await userEvent.click(estimate);
    await expect(c.getByText("Revision 2 / Jordan Lee /", { exact: false })).toBeVisible();
    await waitFor(() => expect(c.getByRole("button", { name: "Convert to invoice Draft" })).toBeEnabled());
    await userEvent.click(c.getByRole("button", { name: "Convert to invoice Draft" }));
    await expect(args.conversion?.direct.onConvert).toHaveBeenCalledWith(await documentIntakeEstimateReviewFixture(documentIntakeEstimateFixtures[0].id));
    await expect(args.onContinue).not.toHaveBeenCalled();
  },
};

export const InvoiceStartingWithCustomer: Story = {
  args: {
    documentType: "invoice",
    conversion: { search: documentIntakeEstimateSearchFixture, direct: { review: documentIntakeEstimateReviewFixture, onConvert: fn() } },
  },
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    await userEvent.click(c.getByRole("radio", { name: /Choose a customer/ }));
    await userEvent.click(await c.findByRole("radio", { name: /Priya Shah/ }));
    await userEvent.click(c.getByRole("button", { name: "Continue to invoice details" }));
    await expect(args.onContinue).toHaveBeenCalledWith(fixtures[5]);
    await expect(args.conversion?.direct.onConvert).not.toHaveBeenCalled();
  },
};

export const InvoiceStartingWithWork: Story = {
  args: {
    documentType: "invoice",
    conversion: { search: documentIntakeEstimateSearchFixture, direct: { review: documentIntakeEstimateReviewFixture, onConvert: fn() } },
  },
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    await userEvent.click(c.getByRole("radio", { name: /Choose a Job or Lead/ }));
    await userEvent.click(c.getByRole("tab", { name: "Leads" }));
    await userEvent.click(await c.findByRole("radio", { name: /LD-2084/ }));
    await userEvent.click(c.getByRole("button", { name: "Continue to invoice details" }));
    await expect(args.onContinue).toHaveBeenCalledWith(fixtures[2]);
    await expect(args.conversion?.direct.onConvert).not.toHaveBeenCalled();
  },
};

export const InvoiceConversionCustomerScope: Story = {
  args: {
    documentType: "invoice",
    customer: jordan,
    conversion: { search: async () => documentIntakeEstimateFixtures, direct: { review: documentIntakeEstimateReviewFixture, onConvert: fn() } },
  },
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    await userEvent.click(c.getByRole("radio", { name: /Convert an estimate/ }));
    await userEvent.click(await c.findByRole("radio", { name: /EST-2048/ }));
    await expect(c.queryByRole("radio", { name: /EST-2051/ })).not.toBeInTheDocument();
    await waitFor(() => expect(c.getByRole("button", { name: "Convert to invoice Draft" })).toBeEnabled());
    await userEvent.click(c.getByRole("button", { name: "Convert to invoice Draft" }));
    await expect(args.conversion?.direct.onConvert).toHaveBeenCalledWith(await documentIntakeEstimateReviewFixture(documentIntakeEstimateFixtures[0].id));
  },
};

export const InvoiceConversionSelectionReset: Story = {
  args: {
    documentType: "invoice",
    conversion: { search: documentIntakeEstimateSearchFixture, direct: { review: documentIntakeEstimateReviewFixture, onConvert: fn() } },
  },
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    await userEvent.click(c.getByRole("radio", { name: /Convert an estimate/ }));
    await userEvent.click(await c.findByRole("radio", { name: /EST-2048/ }));
    await userEvent.click(c.getByRole("radio", { name: /Choose a Job or Lead/ }));
    await c.findByRole("radio", { name: /J-1048/ });
    await expect(c.getByRole("button", { name: "Continue to invoice details" })).toBeDisabled();
    await userEvent.click(c.getByRole("radio", { name: /Convert an estimate/ }));
    await c.findByRole("radio", { name: /EST-2048/ });
    await expect(c.getByRole("button", { name: "Convert to invoice Draft" })).toBeDisabled();
    await expect(args.conversion?.direct.onConvert).not.toHaveBeenCalled();
    await expect(args.onContinue).not.toHaveBeenCalled();
  },
};

export const InvoiceConversionUnavailable: Story = {
  args: {
    documentType: "invoice",
    conversion: { search: async () => { throw new ApiRequestError("Forbidden", 403, undefined); }, direct: { review: documentIntakeEstimateReviewFixture, onConvert: fn() } },
  },
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    await userEvent.click(c.getByRole("radio", { name: /Convert an estimate/ }));
    await expect(await c.findByRole("alert")).toHaveTextContent("Access unavailable.");
    await expect(c.getByRole("button", { name: "Convert to invoice Draft" })).toBeDisabled();
    await expect(args.conversion?.direct.onConvert).not.toHaveBeenCalled();
  },
};

export const InvoiceConversionLoading: Story = {
  args: {
    documentType: "invoice",
    conversion: { search: () => new Promise(() => {}), direct: { review: documentIntakeEstimateReviewFixture, onConvert: fn() } },
  },
  play: async ({ canvasElement }) => {
    const c = within(canvasElement);
    await userEvent.click(c.getByRole("radio", { name: /Convert an estimate/ }));
    await expect(c.getByText("Loading available records...")).toBeVisible();
    await expect(c.getByRole("button", { name: "Convert to invoice Draft" })).toBeDisabled();
  },
};

export const InvoiceConversionSearchError: Story = {
  args: {
    documentType: "invoice",
    conversion: { search: async () => { throw new Error(documentIntakeData.loadError); }, direct: { review: documentIntakeEstimateReviewFixture, onConvert: fn() } },
  },
  play: async ({ canvasElement }) => {
    const c = within(canvasElement);
    await userEvent.click(c.getByRole("radio", { name: /Convert an estimate/ }));
    await expect(await c.findByRole("alert")).toHaveTextContent(documentIntakeData.loadError);
    await expect(c.getByRole("button", { name: "Try again" })).toBeVisible();
    await expect(c.getByRole("button", { name: "Convert to invoice Draft" })).toBeDisabled();
  },
};

export const InvoiceConversionEmpty: Story = {
  args: {
    documentType: "invoice",
    conversion: { search: async () => [], direct: { review: documentIntakeEstimateReviewFixture, onConvert: fn() } },
  },
  play: async ({ canvasElement }) => {
    const c = within(canvasElement);
    await userEvent.click(c.getByRole("radio", { name: /Convert an estimate/ }));
    await expect(await c.findByText("No matching records")).toBeVisible();
    await expect(c.getByRole("button", { name: "Convert to invoice Draft" })).toBeDisabled();
  },
};

export const InvoiceConversionInvalidResult: Story = {
  args: {
    documentType: "invoice",
    conversion: { search: async () => [{ ...documentIntakeEstimateFixtures[0], revision: 0 }], direct: { review: documentIntakeEstimateReviewFixture, onConvert: fn() } },
  },
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    await userEvent.click(c.getByRole("radio", { name: /Convert an estimate/ }));
    await expect(await c.findByRole("alert")).toHaveTextContent(documentIntakeData.invalidEstimates);
    await expect(c.getByRole("button", { name: "Convert to invoice Draft" })).toBeDisabled();
    await expect(args.conversion?.direct.onConvert).not.toHaveBeenCalled();
  },
};

export const InvoiceConversionStaleResults: Story = {
  args: {
    documentType: "invoice",
    conversion: {
      search: async request => {
        await new Promise(resolve => setTimeout(resolve, request.query ? 10 : 150));
        return documentIntakeEstimateSearchFixture(request, new AbortController().signal);
      },
      direct: { review: documentIntakeEstimateReviewFixture, onConvert: fn() },
    },
  },
  play: async ({ canvasElement }) => {
    const c = within(canvasElement);
    await userEvent.click(c.getByRole("radio", { name: /Convert an estimate/ }));
    await userEvent.type(c.getByRole("searchbox", { name: "Search estimates" }), "2051");
    await expect(await c.findByRole("radio", { name: /EST-2051/ })).toBeVisible();
    await new Promise(resolve => setTimeout(resolve, 200));
    await expect(c.queryByRole("radio", { name: /EST-2048/ })).not.toBeInTheDocument();
  },
};

export const EstimateHidesInvoiceConversion: Story = {
  args: {
    documentType: "estimate",
    conversion: { search: documentIntakeEstimateSearchFixture, direct: { review: documentIntakeEstimateReviewFixture, onConvert: fn() } },
  },
  play: async ({ canvasElement }) => {
    const c = within(canvasElement);
    await expect(c.getByRole("radio", { name: /Yes, connect/ })).toBeVisible();
    await expect(c.getByRole("radio", { name: /No, choose/ })).toBeVisible();
    await expect(c.queryByRole("radio", { name: /Convert an estimate/ })).not.toBeInTheDocument();
  },
};

export const EstimateForExistingCustomer: Story = {
  ...InvoiceForExistingCustomer,
  args: { documentType: "estimate" },
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    await userEvent.click(c.getByRole("radio", { name: /No, choose/ }));
    const customer = await c.findByRole("radio", { name: /Jordan Lee/ });
    await expectInlineRecord(customer);
    await expectInlineRecord(c.getByRole("radio", { name: /Priya Shah/ }));
    await userEvent.click(customer);
    await userEvent.click(c.getByRole("button", { name: "Continue to estimate details" }));
    await expect(args.onContinue).toHaveBeenCalledWith(fixtures[4]);
  },
};

export const CustomerProfilePreselected: Story = {
  args: { documentType: "invoice", customer: jordan },
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    await expect(c.getByText("Creating for Jordan Lee")).toBeVisible();
    await userEvent.click(c.getByRole("radio", { name: /No, choose/ }));
    await waitFor(() => expect(c.getByRole("button", { name: "Continue to invoice details" })).toBeEnabled());
    await userEvent.click(c.getByRole("button", { name: "Continue to invoice details" }));
    await expect(args.onContinue).toHaveBeenCalledWith(fixtures[4]);
  },
};

export const CustomerProfileScopesWork: Story = {
  args: { customer: jordan, search: async request => fixtures.filter(record => record.kind === request.kind) },
  play: async ({ canvasElement }) => {
    const c = within(canvasElement);
    await userEvent.click(c.getByRole("radio", { name: /Yes, connect/ }));
    await expect(await c.findByRole("radio", { name: /J-1048/ })).toBeVisible();
    await expect(c.queryByRole("radio", { name: /J-1040/ })).not.toBeInTheDocument();
    await userEvent.click(c.getByRole("tab", { name: "Leads" }));
    await expect(await c.findByRole("radio", { name: /LD-2084/ })).toBeVisible();
    await expect(c.queryByRole("radio", { name: /LD-2086/ })).not.toBeInTheDocument();
  },
};

export const LeadNeedsCustomer: Story = {
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    await userEvent.click(c.getByRole("radio", { name: /Yes, connect/ }));
    await userEvent.click(c.getByRole("tab", { name: "Leads" }));
    await userEvent.click(await c.findByRole("radio", { name: /LD-2086/ }));
    await expect(c.getByRole("alert")).toHaveTextContent("This record has no active linked customer.");
    await expect(c.getByRole("button", { name: "Continue to estimate details" })).toBeDisabled();
    await expect(args.onContinue).not.toHaveBeenCalled();
  },
};

export const ChangingConnectionClearsSelection: Story = {
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    await userEvent.click(c.getByRole("radio", { name: /Yes, connect/ }));
    await userEvent.click(await c.findByRole("radio", { name: /J-1048/ }));
    await expect(c.getByRole("button", { name: "Continue to estimate details" })).toBeEnabled();
    await userEvent.click(c.getByRole("radio", { name: /No, choose/ }));
    await c.findByRole("radio", { name: /Jordan Lee/ });
    await expect(c.getByRole("button", { name: "Continue to estimate details" })).toBeDisabled();
    await userEvent.click(c.getByRole("button", { name: "Start over" }));
    await expect(c.getByRole("radio", { name: /Yes, connect/ })).toHaveFocus();
    await expect(c.queryByRole("searchbox")).not.toBeInTheDocument();
    await expect(args.onContinue).not.toHaveBeenCalled();
  },
};

export const EmptyResults: Story = {
  args: { search: async () => [] },
  play: async ({ canvasElement }) => {
    const c = within(canvasElement);
    await userEvent.click(c.getByRole("radio", { name: /No, choose/ }));
    await expect(await c.findByText("No matching records")).toBeVisible();
    await expect(c.getByRole("button", { name: "Continue to estimate details" })).toBeDisabled();
  },
};

export const SearchingClearsSelection: Story = {
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    await userEvent.click(c.getByRole("radio", { name: /Yes, connect/ }));
    await userEvent.click(await c.findByRole("radio", { name: /J-1048/ }));
    await userEvent.type(c.getByRole("searchbox"), "unmatched");
    await expect(await c.findByText("No matching records")).toBeVisible();
    await expect(c.getByRole("button", { name: "Continue to estimate details" })).toBeDisabled();
    await expect(args.onContinue).not.toHaveBeenCalled();
  },
};

export const Loading: Story = {
  args: { search: async (_query, signal) => new Promise<readonly DocumentIntakeRecord[]>((resolve) => {
    signal.addEventListener("abort", () => resolve([]), { once: true });
  }) },
  play: async ({ canvasElement }) => {
    const c = within(canvasElement);
    await userEvent.click(c.getByRole("radio", { name: /Yes, connect/ }));
    await expect(await c.findByRole("status")).toHaveTextContent("Loading available records");
    await expect(c.getByRole("button", { name: "Continue to estimate details" })).toBeDisabled();
  },
};

export const LoadErrorAndRetry: Story = {
  args: { search: failFirstActiveSearch() },
  play: async ({ canvasElement }) => {
    const c = within(canvasElement);
    await userEvent.click(c.getByRole("radio", { name: /Yes, connect/ }));
    await expect(await c.findByRole("alert")).toHaveTextContent("Records could not be loaded.");
    await userEvent.click(c.getByRole("button", { name: "Try again" }));
    await expect(await c.findByRole("radio", { name: /J-1048/ })).toBeVisible();
  },
};

export const AccessUnavailable: Story = {
  args: { search: async () => { throw new ApiRequestError("Forbidden", 403, undefined); } },
  play: async ({ canvasElement }) => {
    const c = within(canvasElement);
    await userEvent.click(c.getByRole("radio", { name: /No, choose/ }));
    await expect(await c.findByRole("alert")).toHaveTextContent("Access unavailable.");
    await expect(c.getByRole("button", { name: "Continue to estimate details" })).toBeDisabled();
    await expect(c.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
  },
};

export const AssignedJobsOnly: Story = {
  args: { allowedKinds: ["job"] },
  play: async ({ canvasElement }) => {
    const c = within(canvasElement);
    await expect(c.queryByRole("radio", { name: /No, choose/ })).not.toBeInTheDocument();
    await userEvent.click(c.getByRole("radio", { name: /Yes, connect/ }));
    await c.findByRole("radio", { name: /J-1048/ });
    await expect(c.getByRole("tab", { name: "Jobs" })).toHaveAttribute("aria-selected", "true");
    await expect(c.queryByRole("tab", { name: "Leads" })).not.toBeInTheDocument();
  },
};

export const NoPermittedSources: Story = {
  args: { allowedKinds: [] },
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    await expect(c.getByRole("alert")).toHaveTextContent("You do not have access");
    await expect(c.queryByRole("radio")).not.toBeInTheDocument();
    await expect(c.getByRole("button", { name: "Continue to estimate details" })).toBeDisabled();
    await expect(args.onContinue).not.toHaveBeenCalled();
  },
};

export const KeyboardTabsResetSelection: Story = {
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    await userEvent.click(c.getByRole("radio", { name: /Yes, connect/ }));
    await userEvent.click(await c.findByRole("radio", { name: /J-1048/ }));
    await userEvent.type(c.getByRole("searchbox"), "Kitchen");
    await userEvent.click(await c.findByRole("radio", { name: /J-1048/ }));
    const jobs = c.getByRole("tab", { name: "Jobs" }), leads = c.getByRole("tab", { name: "Leads" });
    await expect(jobs).toHaveAttribute("aria-selected", "true");
    jobs.focus();
    await userEvent.keyboard("{ArrowRight}{Enter}");
    await expect(leads).toHaveFocus();
    await expect(leads).toHaveAttribute("aria-selected", "true");
    await expect(c.getByRole("tabpanel", { name: "Leads" })).toBeVisible();
    await expect(c.getByRole("searchbox")).toHaveValue("");
    await expect(await c.findByRole("radio", { name: /LD-2084/ })).toBeVisible();
    await expect(c.queryByRole("radio", { name: /J-1048/ })).not.toBeInTheDocument();
    await expect(c.getByRole("button", { name: "Continue to estimate details" })).toBeDisabled();
    await expect(args.onContinue).not.toHaveBeenCalled();
  },
};

export const MobileCustomerIntake: Story = {
  ...CustomerProfilePreselected,
  globals: { viewport: { value: "phone", isRotated: false } },
};
