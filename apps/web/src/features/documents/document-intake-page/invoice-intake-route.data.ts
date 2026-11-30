const customer = {
  id: "00000000-0000-4000-8000-000000000102", name: "Jordan Lee",
  email: "jordan@example.test", serviceAddress: "14 Harbor Lane",
};

export const invoiceIntakeStoryData = {
  workspaceId: "00000000-0000-4000-8000-000000000101",
  customer,
  job: { kind: "job" as const, id: "00000000-0000-4000-8000-000000000103", number: "J-1048",
    name: "Kitchen refresh", status: "Open", customer },
  lead: { kind: "lead" as const, id: "00000000-0000-4000-8000-000000000104", number: "LD-2084",
    name: "Cabinet refinishing", status: "New", customer },
  missing: { kind: "lead" as const, id: "00000000-0000-4000-8000-000000000105", number: "LD-2085",
    name: "Bathroom inquiry", status: "New", customer: null },
};
