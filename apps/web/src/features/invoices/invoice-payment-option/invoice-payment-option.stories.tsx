import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fireEvent, fn, userEvent, within } from "storybook/test";
import { InvoicePaymentOption, type InvoicePaymentOptionProps } from "./invoice-payment-option";
import { invoicePaymentOptionData as c, invoicePaymentOptionStoryData as fixture } from "./invoice-payment-option.data";

function PaymentPreview(props: InvoicePaymentOptionProps) {
  const [value, setValue] = useState(props.value);
  return <InvoicePaymentOption {...props} value={value} onChange={props.onChange ? next => {
    setValue(next);
    props.onChange?.(next);
  } : undefined} />;
}

const meta = {
  title: "Invoices/InvoicePaymentOption",
  component: InvoicePaymentOption,
  tags: ["!dev"],
  args: { value: "", canEdit: true, onChange: fn() },
  decorators: [Story => <main className="mx-auto grid w-full max-w-3xl gap-4 p-4 sm:p-8">
    <p className="m-0 text-sm text-muted">{fixture.notice}</p><Story />
  </main>],
  render: args => <PaymentPreview {...args} />,
} satisfies Meta<typeof InvoicePaymentOption>;
export default meta;
type Story = StoryObj<typeof meta>;

export const OptionalField: Story = {
  tags: ["dev"],
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const input = canvas.getByRole("textbox", { name: c.field });
    await expect(input).toHaveValue("");
    await expect(canvas.getByText(c.hint)).toBeVisible();
    await userEvent.type(input, fixture.link);
    await expect(input).toHaveValue(fixture.link);
    await expect(args.onChange).toHaveBeenLastCalledWith(fixture.link);
  },
};

export const InvalidLink: Story = {
  args: { value: fixture.invalid, showErrors: true },
  play: async ({ canvasElement, args }) => {
    const input = within(canvasElement).getByRole("textbox", { name: c.field });
    await expect(input).toBeInvalid();
    await expect(input).toHaveAccessibleDescription(c.invalid);
    fireEvent.change(input, { target: { value: fixture.link } });
    await expect(args.onChange).toHaveBeenCalledWith(fixture.link);
    await expect(input).not.toBeInvalid();
    await expect(input).toHaveAccessibleDescription(c.hint);
  },
};

export const Pending: Story = {
  args: { value: fixture.link, pending: true },
  play: async ({ canvasElement, args }) => {
    const input = within(canvasElement).getByRole("textbox", { name: c.field });
    await expect(input).toBeDisabled();
    fireEvent.change(input, { target: { value: fixture.invalid } });
    await expect(args.onChange).not.toHaveBeenCalled();
    await expect(input).toHaveValue(fixture.link);
  },
};

export const NoEditGrant: Story = {
  args: { value: fixture.link, canEdit: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole("textbox")).not.toBeInTheDocument();
    await expect(canvas.queryByRole("link")).not.toBeInTheDocument();
  },
};

export const NoChangeHandler: Story = {
  args: { value: fixture.link, onChange: undefined },
  play: NoEditGrant.play,
};

export const KeyboardFocus: Story = {
  play: async ({ canvasElement }) => {
    const input = within(canvasElement).getByRole("textbox", { name: c.field });
    await userEvent.tab();
    await expect(input).toHaveFocus();
    await expect(input).toHaveClass("focus-visible:focus-ring");
    await expect(getComputedStyle(input).outlineWidth).toBe("3px");
    await expect(getComputedStyle(input).outlineStyle).toBe("solid");
  },
};
