import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fireEvent, fn, userEvent, within } from "storybook/test";
import { InvoiceScopeCard, type InvoiceScopeCardProps } from "./invoice-scope-card";
import { invoiceScopeCardData as c, invoiceScopeCardStoryData as fixture } from "./invoice-scope-card.data";

function ScopePreview(props: InvoiceScopeCardProps) {
  const [value, setValue] = useState(props.value);
  return <InvoiceScopeCard {...props} value={value} onChange={props.onChange ? next => {
    setValue(next);
    props.onChange?.(next);
  } : undefined} />;
}

const meta = {
  title: "Invoices/InvoiceScopeCard",
  component: InvoiceScopeCard,
  tags: ["!dev"],
  args: { value: fixture.value, canEdit: true, onChange: fn() },
  decorators: [Story => <main className="mx-auto min-h-screen w-full max-w-2xl bg-canvas p-4 sm:p-8">
    <p className="mb-6 mt-0 text-sm leading-6 text-muted">{fixture.notice}</p>
    <Story />
  </main>],
  render: args => <ScopePreview {...args} />,
} satisfies Meta<typeof InvoiceScopeCard>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Editable: Story = {
  tags: ["dev"],
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const field = canvas.getByRole("textbox", { name: c.optionalLabel });
    await expect(canvas.getByText(c.description)).toBeVisible();
    await expect(field).toHaveAttribute("maxlength", String(c.limit));
    fireEvent.change(field, { target: { value: fixture.updated } });
    await expect(field).toHaveValue(fixture.updated);
    await expect(args.onChange).toHaveBeenCalledWith(fixture.updated);
  },
};

export const ReadOnly: Story = {
  args: { canEdit: false },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole("textbox")).not.toBeInTheDocument();
    await expect(canvas.getByRole("definition")).toHaveTextContent(fixture.value.replace(/\s+/g, " "));
    await expect(args.onChange).not.toHaveBeenCalled();
  },
};

export const EmptyReadOnly: Story = {
  args: { canEdit: false, value: " \n " },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("definition")).toHaveTextContent(c.notProvided);
  },
};

export const NoChangeHandler: Story = {
  args: { onChange: undefined },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole("textbox")).not.toBeInTheDocument();
    await expect(canvas.getByRole("definition")).toHaveTextContent(fixture.value.replace(/\s+/g, " "));
  },
};

export const ReadOnlyError: Story = {
  args: { canEdit: false, error: fixture.error },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("alert")).toHaveTextContent(fixture.error);
  },
};

export const Pending: Story = {
  args: { pending: true },
  play: async ({ canvasElement, args }) => {
    const field = within(canvasElement).getByRole("textbox", { name: c.optionalLabel });
    await expect(field).toBeDisabled();
    fireEvent.change(field, { target: { value: fixture.updated } });
    await expect(args.onChange).not.toHaveBeenCalled();
    await expect(field).toHaveValue(fixture.value);
  },
};

export const ValidationFeedback: Story = {
  args: { error: fixture.error },
  play: async ({ canvasElement }) => {
    const field = within(canvasElement).getByRole("textbox", { name: c.optionalLabel });
    await expect(field).toBeInvalid();
    await expect(field).toHaveAccessibleDescription(fixture.error);
  },
};

export const KeyboardFocus: Story = {
  play: async ({ canvasElement }) => {
    const field = within(canvasElement).getByRole("textbox", { name: c.optionalLabel });
    await userEvent.tab();
    await expect(field).toHaveFocus();
    await expect(field.closest(".MuiOutlinedInput-root")).toHaveClass("has-focus-visible:focus-ring");
  },
};
