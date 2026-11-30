import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { InvoiceReportPage } from "./invoice-report-page";
import type { InvoiceReportWorkspaceProps } from "./invoice-report-workspace";
import {
  defaultInvoiceReportPeriod,
  invoiceReportResponse,
  invoiceReportScope,
  invoiceReportTimezone,
  invoiceReportToday,
} from "./invoice-report-workspace.fixtures";
import { invoiceReportViews } from "./invoice-report-workspace.validation";

const args: InvoiceReportWorkspaceProps = {
  state: { kind: "ready", result: invoiceReportResponse({ view: "invoiced" }) },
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

function PageStory(props: InvoiceReportWorkspaceProps) {
  const [view, setView] = useState(props.view);
  const state =
    props.state.kind === "ready"
      ? {
          kind: "ready" as const,
          result: invoiceReportResponse({
            view,
            period: props.period,
            canReadMoney: props.canReadMoney,
          }),
        }
      : props.state;
  return (
    <InvoiceReportPage
      {...props}
      view={view}
      state={state}
      onViewChange={(next) => {
        setView(next);
        props.onViewChange(next);
      }}
    />
  );
}

const meta = {
  title: "Reports/InvoiceReportPage",
  component: InvoiceReportPage,
  parameters: { layout: "fullscreen" },
  args,
  render: (props) => <PageStory {...props} />,
} satisfies Meta<typeof InvoiceReportPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvasElement, args: storyArgs }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("main")).toBeVisible();
    await expect(canvas.getByRole("heading", { name: "Invoice reporting" })).toBeVisible();
    await userEvent.click(canvas.getByRole("tab", { name: "Outstanding" }));
    await expect(storyArgs.onViewChange).toHaveBeenLastCalledWith("outstanding");
    await expect(
      within(canvas.getByRole("group", { name: "Full amount due" })).getByText("$4,300.00"),
    ).toBeVisible();
  },
};

export const AccessDenied: Story = {
  args: { canRead: false },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("alert")).toHaveTextContent(
      "Your current access does not allow invoice reports.",
    );
  },
};
