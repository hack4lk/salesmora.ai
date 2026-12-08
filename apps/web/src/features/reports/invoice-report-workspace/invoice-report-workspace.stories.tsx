import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import type { InvoiceReportWorkspaceProps } from "./invoice-report-workspace";
import { InvoiceReportWorkspace } from "./invoice-report-workspace";
import { invoiceReportWorkspaceData } from "./invoice-report-workspace.data";
import { reportEvidenceTableData } from "../report-evidence-table/report-evidence-table.data";
import {
  defaultInvoiceReportPeriod,
  invoiceReportResponse,
  invoiceReportScope,
  invoiceReportTimezone,
  invoiceReportToday,
} from "./invoice-report-workspace.fixtures";
import {
  invoiceReportViews,
  type InvoiceEvidenceKind,
} from "./invoice-report-workspace.validation";

function WorkspaceStory(props: InvoiceReportWorkspaceProps) {
  const [view, setView] = useState(props.view);
  const [period, setPeriod] = useState(props.period);
  const [evidenceKind, setEvidenceKind] =
    useState<InvoiceEvidenceKind | undefined>();
  const state =
    props.state.kind === "ready"
      ? {
          kind: "ready" as const,
          result: invoiceReportResponse({
            view,
            evidenceKind,
            period,
            canReadMoney: props.canReadMoney,
          }),
        }
      : props.state;
  return (
    <InvoiceReportWorkspace
      {...props}
      state={state}
      view={view}
      period={period}
      onViewChange={(next) => {
        setView(next);
        setEvidenceKind(undefined);
        props.onViewChange(next);
      }}
      onPeriodApply={(next) => {
        setPeriod(next);
        setEvidenceKind(undefined);
        props.onPeriodApply(next);
      }}
      onEvidence={(kind) => {
        setEvidenceKind(kind);
        props.onEvidence(kind);
      }}
    />
  );
}

const defaultArgs: InvoiceReportWorkspaceProps = {
  state: {
    kind: "ready",
    result: invoiceReportResponse({ view: "invoiced" }),
  },
  view: "invoiced",
  availableViews: invoiceReportViews,
  period: defaultInvoiceReportPeriod,
  today: invoiceReportToday,
  timezone: invoiceReportTimezone,
  scopeLabel: invoiceReportScope,
  canRead: true,
  canReadMoney: true,
  canExport: true,
  onViewChange: fn(),
  onPeriodApply: fn(),
  onEvidence: fn(),
  onRecord: fn(),
  onExport: fn(),
  onPageChange: fn(),
  onPageSizeChange: fn(),
  onRetry: fn(),
};

const meta = {
  title: "Reports/InvoiceReportWorkspace",
  component: InvoiceReportWorkspace,
  tags: ["autodocs"],
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <main className="min-h-screen bg-canvas p-4 sm:p-8">
        <div className="mx-auto max-w-7xl">
          <Story />
        </div>
      </main>
    ),
  ],
  args: defaultArgs,
  render: (args) => <WorkspaceStory {...args} />,
} satisfies Meta<typeof InvoiceReportWorkspace>;

export default meta;
type Story = StoryObj<typeof meta>;

export const InvoicedAndVoided: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole("tab", { name: "Invoiced", selected: true }),
    ).toBeVisible();
    await expect(canvas.getByText("$6,250.00")).toBeVisible();
    await expect(
      canvas.queryByRole("columnheader", { name: "Issued total" }) ??
        canvas.getAllByText("Issued total", { exact: true, selector: "dt" })[0],
    ).toBeVisible();
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      canvas.getByRole("button", {
        name: "Actions: Currently void",
      }),
    );
    await userEvent.click(await body.findByRole("menuitem", { name: "View supporting evidence" }));
    await expect(
      canvas.queryByRole("columnheader", { name: "Voided date" }) ??
        canvas.getAllByText("Voided date", { exact: true, selector: "dt" })[0],
    ).toBeVisible();
    await expect(
      within(canvas.getByRole("group", { name: "Voided value" })).getByText("$2,450.00"),
    ).toBeVisible();
    await expect(args.onEvidence).toHaveBeenLastCalledWith("voided");
    const record = canvas.getByRole("button", {
      name: "View record: INV-1044 / Deck repairs",
    });
    await userEvent.click(record);
    await expect(args.onRecord).toHaveBeenLastCalledWith(
      "00000000-0000-4000-8000-000000000144",
    );
  },
};

export const OutstandingAndOverdue: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("tab", { name: "Outstanding" }));
    await expect(canvas.getByText("$4,300.00")).toBeVisible();
    await expect(
      canvas.queryByRole("columnheader", { name: "Full amount due" }) ??
        canvas.getAllByText("Full amount due", { exact: true, selector: "dt" })[0],
    ).toBeVisible();
    await expect(
      canvas.queryByRole("textbox", { name: "From" }),
    ).not.toBeInTheDocument();
    await userEvent.click(canvas.getByRole("tab", { name: "Overdue" }));
    await expect(
      within(canvas.getByRole("group", { name: "Full amount overdue" })).getByText("$500.00"),
    ).toBeVisible();
    await expect(
      canvas.queryByRole("columnheader", { name: "Full amount overdue" }) ??
        canvas.getAllByText("Full amount overdue", { exact: true, selector: "dt" })[0],
    ).toBeVisible();
    await expect(args.onViewChange).toHaveBeenLastCalledWith("overdue");
  },
};

export const ManuallyPaid: Story = {
  args: {
    view: "paid",
    state: {
      kind: "ready",
      result: invoiceReportResponse({ view: "paid" }),
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole("tab", { name: "Manually paid", selected: true }),
    ).toBeVisible();
    await expect(canvas.getByText("$4,150.00")).toBeVisible();
    await expect(
      canvas.queryByRole("columnheader", { name: "Payment date" }) ??
        canvas.getAllByText("Payment date", { exact: true, selector: "dt" })[0],
    ).toBeVisible();
    await expect(
      canvas.queryByRole("columnheader", { name: "Recorded by" }) ??
        canvas.getAllByText("Recorded by", { exact: true, selector: "dt" })[0],
    ).toBeVisible();
  },
};

export const MoneyUnavailable: Story = {
  args: {
    canReadMoney: false,
    canExport: false,
    state: {
      kind: "ready",
      result: invoiceReportResponse({
        view: "invoiced",
        canReadMoney: false,
      }),
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(invoiceReportWorkspaceData.unavailableMoney)).toBeVisible();
    await expect(canvas.getByText("Issued invoices", { exact: true })).toBeVisible();
    await expect(canvas.queryByText("Invoiced value", { exact: true })).not.toBeInTheDocument();
    await expect(canvas.queryByText(reportEvidenceTableData.exportDenied)).not.toBeInTheDocument();
    await expect(canvas.getByRole("button", { name: reportEvidenceTableData.export })).toBeDisabled();
    await expect(
      canvas.queryByRole("columnheader", { name: "Issued total" }),
    ).not.toBeInTheDocument();
    await expect(canvas.queryByText("$6,250.00")).not.toBeInTheDocument();
  },
};

export const Empty: Story = {
  render: (args) => (
    <InvoiceReportWorkspace
      {...args}
      state={{
        kind: "ready",
        result: invoiceReportResponse({ view: "invoiced", empty: true }),
      }}
    />
  ),
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole("heading", { name: "No matching records" }),
    ).toBeVisible();
  },
};

export const Loading: Story = {
  args: { state: { kind: "loading" } },
};

export const Error: Story = {
  args: {
    state: {
      kind: "error",
      message: "Invoice report data could not be loaded. Try again.",
    },
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Retry report" }));
    await expect(args.onRetry).toHaveBeenCalledOnce();
  },
};

export const AccessDenied: Story = {
  args: { canRead: false },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole("alert"),
    ).toHaveTextContent("Your current access does not allow invoice reports.");
  },
};

export const InvalidProjection: Story = {
  render: (args) => <InvoiceReportWorkspace {...args} />,
  args: {
    state: {
      kind: "ready",
      result: {
        ...invoiceReportResponse({ view: "outstanding" }),
        outstanding: {
          ...invoiceReportResponse({ view: "outstanding" }).outstanding,
          count: 99,
        },
      },
    },
    view: "outstanding",
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(
        "Invoice report results do not match the current period, scope, totals or evidence. Reload the report.",
      ),
    ).toHaveTextContent(
      "Invoice report results do not match the current period, scope, totals or evidence. Reload the report.",
    );
  },
};

export const PeriodAndKeyboardNavigation: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const invoiced = canvas.getByRole("tab", { name: "Invoiced" });
    invoiced.focus();
    await userEvent.keyboard("{ArrowRight}");
    await expect(canvas.getByRole("tab", { name: "Outstanding" })).toHaveFocus();
    await userEvent.keyboard("{ArrowRight}");
    await expect(canvas.getByRole("tab", { name: "Overdue" })).toHaveFocus();
    await userEvent.keyboard("{End}");
    await expect(
      canvas.getByRole("tab", { name: "Manually paid" }),
    ).toHaveFocus();
    await expect(
      canvas.getByLabelText("Start date", { exact: false }),
    ).toBeVisible();
    await expect(args.onViewChange).toHaveBeenLastCalledWith("paid");
  },
};
