import { documentPaymentOptionData } from "../../documents/document-payment-option/document-payment-option.data";

export const estimatePaymentOptionData = {
  ...documentPaymentOptionData,
  pasteLink: "Paste a payment link",
  squareDeposit: "Pay deposit with Square",
  hint: "Paste the HTTPS payment link provided by your payment provider. Verify the destination before sharing.",
  stories: {
    notice: "Fictional payment-option preview. Do not enter payment information. No payment provider is connected.",
    link: "https://payments.example.test/checkout/estimate-2048",
    longLink: `https://payments.example.test/checkout/${"estimate-review-".repeat(12)}?reference=EST-2048`,
    unsafeLink: "javascript:alert('not-executed')",
  },
} as const;
