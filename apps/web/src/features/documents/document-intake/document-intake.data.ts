import type { DocumentIntakeCustomer, DocumentIntakeEstimate, DocumentIntakeEstimateSearch, DocumentIntakeRecord, DocumentIntakeSearch } from "./document-intake";

export const documentIntakeData = {
  title: "Is this tied to a Job or Lead?",
  description: "Choose a connection, or prepare this directly for an existing customer.",
  invoiceTitle: "How would you like to start?",
  invoiceDescription: "Choose a customer, existing work, or an Accepted estimate.",
  linked: "Yes, connect to existing work",
  invoiceLinked: "Choose a Job or Lead",
  linkedHelp: "Select a Job or Lead and use its customer details.",
  direct: "No, choose a customer",
  invoiceDirect: "Choose a customer",
  directHelp: "No Job or Lead needed. Continue in this document's form.",
  convert: "Convert an estimate",
  convertHelp: "Start with an Accepted estimate and review its details.",
  connection: "Document connection",
  context: (name: string) => `Creating for ${name}`,
  contextHelp: "Started from this customer's profile. Only their Jobs and Leads are shown.",
  kind: { customer: "Customer", job: "Job", lead: "Lead", estimate: "estimate" },
  plural: { customer: "customers", job: "Jobs", lead: "Leads", estimate: "estimates" },
  recordType: "Record type",
  picker: "Connect to existing work",
  customerPicker: "Who is this for?",
  estimatePicker: "Choose an Accepted estimate",
  estimatePickerHelp: "Select an Accepted estimate to review before converting it to an invoice.",
  pickerHelp: (kind: string) => `The selected ${kind} supplies the customer and service context. You can review document details next.`,
  customerHelp: (document: string) => `Choose an existing customer. No Lead or Job will be created for this ${document}.`,
  search: (kind: string) => `Search ${kind}`,
  customerPlaceholder: "Name, email or address",
  recordPlaceholder: "Number, project or customer",
  estimatePlaceholder: "Number, estimate or customer",
  revision: (revision: number) => `Revision ${revision}`,
  accepted: "Accepted",
  available: (kind: string) => `Available ${kind}`,
  count: (count: number, kind: string) => `${count} ${kind} shown.`,
  loading: "Loading available records...",
  empty: "No matching records",
  emptyHelp: "Try another search or connection. Only permitted records for this customer context are shown.",
  loadError: "Records could not be loaded. Try again.",
  invalidEstimates: "Estimate results contain invalid data. Try again.",
  unavailable: "Access unavailable. Ask a workspace administrator or choose another permitted connection.",
  retry: "Try again",
  noSources: "You do not have access to a customer, Job or Lead that can be used for this document.",
  noCustomer: "No active customer linked",
  customerNeeded: "Active customer needed",
  missingCustomer: "This record has no active linked customer. Update its customer or choose another record.",
  summary: "Your starting point",
  document: "Document",
  documentNames: { estimate: "Estimate", invoice: "Invoice" },
  connectionLabel: "Connection",
  customer: "Customer",
  contact: "Contact",
  notSelected: "Not selected",
  chooseContact: "Select a record first",
  customerOnly: "Customer only / No Job or Lead",
  chooseRecord: (kind: string) => `Choose a ${kind}`,
  chooseEstimate: "Choose an Accepted estimate",
  startOver: "Start over",
  continue: (document: string) => `Continue to ${document} details`,
  convertDraft: "Convert to invoice Draft",
  openInvoiceDraft: "Open invoice Draft",
  openIssuedInvoice: "Open issued invoice",
  unavailableInvoice: "This estimate was already converted. The linked invoice is unavailable.",
  reviewRevision: (number: string, revision: number, name: string) => `${number} · Revision ${revision} · ${name}`,
  currentCustomer: "Current linked customer",
  reviewLoading: "Loading estimate details…",
  reviewInvalid: "The selected estimate details are incomplete or invalid. Return to selection or try again.",
  reviewUnavailable: "The selected estimate is unavailable with your current access.",
  conversionCreating: "Creating Draft…",
  unverifiedCustomer: "The estimate did not record this customer, or the linked customer has changed. Check that the current customer is correct before converting.",
  conversionEffects: "The estimate stays unchanged. The Draft's payment link starts blank.",
  reviewChanged: "The estimate or its customer changed. Refresh the estimates and review the current details before converting.",
  reviewLoadError: "Estimate details could not be loaded. Try again.",
  refreshEstimates: "Refresh estimates",
  chooseConnection: "Choose whether this is tied to a Job or Lead to continue.",
  chooseInvoiceStart: "Choose how to start your invoice.",
  ready: (name: string) => `Ready to continue with ${name}. Nothing will be saved or sent yet.`,
} as const;

export const documentIntakeCustomers: readonly DocumentIntakeCustomer[] = [
  { id: "30000000-0000-4000-8000-000000000001", name: "Jordan Lee", email: "jordan@example.test", serviceAddress: "14 Harbor Lane" },
  { id: "30000000-0000-4000-8000-000000000002", name: "Priya Shah", email: "priya@example.test", serviceAddress: "82 Bay Street" },
];
const [jordan, priya] = documentIntakeCustomers;
export const documentIntakeFixtures: readonly DocumentIntakeRecord[] = [
  { kind: "job", id: "job-1048", number: "J-1048", name: "Kitchen refresh", status: "In progress", customer: jordan },
  { kind: "job", id: "job-1040", number: "J-1040", name: "Water heater replacement", status: "Scheduled", customer: priya },
  { kind: "lead", id: "lead-2084", number: "LD-2084", name: "Cabinet refinishing", status: "Qualified", customer: jordan },
  { kind: "lead", id: "lead-2086", number: "LD-2086", name: "Bathroom repair inquiry", status: "New", customer: null },
  { kind: "customer", id: jordan.id, customer: jordan },
  { kind: "customer", id: priya.id, customer: priya },
];

export const documentIntakeSearchFixture: DocumentIntakeSearch = async request => documentIntakeFixtures.filter(record =>
  record.kind === request.kind && (!request.customerId || record.customer?.id === request.customerId)
  && JSON.stringify(record).toLowerCase().includes(request.query.toLowerCase()));

export const documentIntakeEstimateFixtures: readonly DocumentIntakeEstimate[] = [
  { kind: "estimate", id: "20000000-0000-4000-8000-000000000001", number: "EST-2048", name: "Kitchen refresh", status: "accepted", revision: 2, totalCents: 100000, customer: jordan },
  { kind: "estimate", id: "20000000-0000-4000-8000-000000000002", number: "EST-2051", name: "Water heater replacement", status: "accepted", revision: 1, totalCents: 45000, customer: priya },
];
export const documentIntakeEstimateSearchFixture: DocumentIntakeEstimateSearch = async request =>
  documentIntakeEstimateFixtures.filter(estimate =>
    (!request.customerId || estimate.customer.id === request.customerId)
    && JSON.stringify(estimate).toLowerCase().includes(request.query.toLowerCase()));

export const directConversionWorkspace = "10000000-0000-4000-8000-000000000001";
export const directConversionStoryNotice = "Component preview with fictional data. No invoice is created or converted.";
export const directConversionEstimate: DocumentIntakeEstimate = {
  ...documentIntakeEstimateFixtures[0],
  id: "20000000-0000-4000-8000-000000000001",
  customer: { ...jordan, id: "30000000-0000-4000-8000-000000000001" },
};
export const directConversionReview = {
  workspaceId: directConversionWorkspace,
  estimateId: directConversionEstimate.id,
  number: directConversionEstimate.number,
  revision: directConversionEstimate.revision,
  name: directConversionEstimate.name,
  totalCents: directConversionEstimate.totalCents,
  expectedVersion: 1,
  snapshotHash: "a".repeat(64),
  customer: { id: directConversionEstimate.customer.id, name: directConversionEstimate.customer.name },
  expectedCustomerVersion: 1,
  parentType: "customer" as const,
  parentId: directConversionEstimate.customer.id,
  expectedParentVersion: 1,
  customerAssociationUnverified: false,
};
export async function documentIntakeEstimateReviewFixture(estimateId: string) {
  const estimate = documentIntakeEstimateFixtures.find(item => item.id === estimateId);
  if (!estimate) throw new Error(documentIntakeData.reviewUnavailable);
  return {
    ...directConversionReview, estimateId, number: estimate.number, name: estimate.name,
    revision: estimate.revision, totalCents: estimate.totalCents,
    customer: { id: estimate.customer.id, name: estimate.customer.name }, parentId: estimate.customer.id,
  };
}
