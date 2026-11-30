export const documentScopeCardData = {
  title: "Scope and assumptions",
  label: "Work scope",
  optionalLabel: "Work scope (optional)",
  hint: "Describe included work, site conditions, material allowances and exclusions.",
  limit: 5000,
  count: (count: number) => `${count.toLocaleString("en-US")} / 5,000 characters`,
  notProvided: "Not provided",
} as const;
