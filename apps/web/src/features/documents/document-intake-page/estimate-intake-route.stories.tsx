import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { getRouter } from "@storybook/nextjs-vite/navigation.mock";
import { expect, fn, userEvent, within } from "storybook/test";
import { EstimateIntakeRoute } from "./estimate-intake-route";

const workspaceId = "00000000-0000-4000-8000-000000000101";
const customer = { id: "00000000-0000-4000-8000-000000000102", name: "Jordan Lee", email: "jordan@example.test", serviceAddress: "14 Harbor Lane" };
const job = { kind: "job" as const, id: "00000000-0000-4000-8000-000000000103", number: "J-1048", name: "Kitchen refresh", status: "Open", customer };
const lead = { kind: "lead" as const, id: "00000000-0000-4000-8000-000000000104", number: "LD-2084", name: "Cabinet refinishing", status: "New", customer };
const missing = { ...lead, id: "00000000-0000-4000-8000-000000000105", number: "LD-2085", customer: null };
const reads = fn();
const signals: AbortSignal[] = [];
let status = 200;
const meta = {
  title: "Estimates/EstimateIntakeRoute",
  id: "documents-estimateintakeroute",
  component: EstimateIntakeRoute,
  parameters: { layout: "fullscreen", nextjs: { navigation: { pathname: "/estimates/new" } } },
  decorators: [Story => <main className="mx-auto max-w-6xl p-4 sm:p-8"><Story /></main>],
  args: { workspaceId, viewerId: "story-viewer", allowedKinds: ["customer", "job", "lead"] },
  beforeEach: () => {
    status = 200; reads.mockClear(); signals.length = 0; getRouter().push.mockClear();
    const original = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const path = String(input);
      if (!path.startsWith("/api/estimates/intake?")) return original(input, init);
      if (init?.method && init.method !== "GET") throw new Error("Intake must not create a Draft.");
      reads(path);
      if (init?.signal) signals.push(init.signal);
      if (status !== 200) return Response.json({ error: "Search unavailable." }, { status });
      const url = new URL(path, "http://localhost");
      const records = url.searchParams.get("kind") === "customer" ? [{ kind: "customer", id: customer.id, customer }]
        : url.searchParams.get("kind") === "job" ? [job] : [lead, missing];
      return Response.json(records.filter(record => !url.searchParams.get("customerId") || record.customer?.id === url.searchParams.get("customerId")));
    };
    return () => { globalThis.fetch = original; };
  },
} satisfies Meta<typeof EstimateIntakeRoute>;
export default meta;
type Story = StoryObj<typeof meta>;

export const DirectCustomer: Story = { play: async ({ canvasElement }) => {
  const c = within(canvasElement);
  await userEvent.click(c.getByRole("radio", { name: /No, choose/ }));
  await userEvent.click(await c.findByRole("radio", { name: /Jordan Lee/ }));
  await expect(getRouter().push).not.toHaveBeenCalled();
  await userEvent.click(c.getByRole("button", { name: "Continue to estimate details" }));
  await expect(getRouter().push).toHaveBeenCalledWith(`/estimates/new?workspace=${workspaceId}&customerId=${customer.id}&parentType=customer`);
} };

export const CustomerProfileJob: Story = {
  args: { customer },
  play: async ({ canvasElement }) => {
    const c = within(canvasElement);
    await userEvent.click(c.getByRole("radio", { name: /Yes, connect/ }));
    await userEvent.click(await c.findByRole("radio", { name: /J-1048/ }));
    await expect(reads).toHaveBeenCalledWith(expect.stringContaining(`customerId=${customer.id}`));
    await userEvent.click(c.getByRole("button", { name: "Continue to estimate details" }));
    await expect(getRouter().push).toHaveBeenCalledWith(`/estimates/new?workspace=${workspaceId}&customerId=${customer.id}&jobId=${job.id}`);
  },
};

export const AssignedJobOnly: Story = {
  args: { allowedKinds: ["job"] },
  play: async ({ canvasElement }) => {
    const c = within(canvasElement);
    await expect(c.queryByRole("radio", { name: /No, choose/ })).not.toBeInTheDocument();
    await userEvent.click(c.getByRole("radio", { name: /Yes, connect/ }));
    await userEvent.click(await c.findByRole("radio", { name: /J-1048/ }));
    await userEvent.click(c.getByRole("button", { name: "Continue to estimate details" }));
    await expect(getRouter().push).toHaveBeenCalledWith(`/estimates/new?workspace=${workspaceId}&customerId=${customer.id}&jobId=${job.id}`);
  },
};

export const MissingCustomer: Story = { play: async ({ canvasElement }) => {
  const c = within(canvasElement);
  await userEvent.click(c.getByRole("radio", { name: /Yes, connect/ }));
  await userEvent.click(c.getByRole("tab", { name: "Leads" }));
  await userEvent.click(await c.findByRole("radio", { name: /LD-2085/ }));
  await expect(c.getByRole("button", { name: "Continue to estimate details" })).toBeDisabled();
  await expect(getRouter().push).not.toHaveBeenCalled();
} };

export const AccessLost: Story = {
  beforeEach: () => { status = 404; },
  play: async ({ canvasElement }) => {
    const c = within(canvasElement);
    await userEvent.click(c.getByRole("radio", { name: /No, choose/ }));
    await expect(await c.findByRole("alert")).toHaveTextContent("Access unavailable");
    await expect(c.getByRole("button", { name: "Continue to estimate details" })).toBeDisabled();
  },
};

export const SearchCancellation: Story = { play: async ({ canvasElement }) => {
  const c = within(canvasElement);
  await userEvent.click(c.getByRole("radio", { name: /Yes, connect/ }));
  await c.findByRole("radio", { name: /J-1048/ });
  await userEvent.type(c.getByRole("searchbox", { name: "Search Jobs" }), "k");
  await expect(signals[0].aborted).toBe(true);
  await expect(reads).toHaveBeenCalledWith(expect.stringContaining("q=k"));
} };

export const SelectionChanged: Story = {
  args: { selectionChanged: true },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("alert")).toHaveTextContent("Choose a record again");
  },
};
