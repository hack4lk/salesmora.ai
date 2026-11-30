import { estimateCreationFlowData } from "../../estimates/estimate-creation-flow/estimate-creation-flow.data";
import type { CreationFlowCopy } from "../../estimates/estimate-creation-flow/estimate-creation-flow";

export const invoiceCreationFlowData = {
  ...estimateCreationFlowData,
  progress: "Invoice creation progress",
  steps: {
    details: {
      label: "Details",
      title: "Define your invoice",
      description: "Confirm the client, scope, line items and due date. Add a payment link if you want to offer an external payment option.",
    },
    review: { label: "Review", title: "Review and confirm", description: "Review the invoice before continuing." },
    send: { label: "Send", title: "Send to your client", description: "Review delivery details before sending." },
  },
  send: "Send invoice",
} satisfies CreationFlowCopy;

export const invoiceCreationFlowStoryData = {
  notice: "Workflow preview only. Nothing is saved or sent.",
  error: "Review the invoice details before continuing.",
} as const;
