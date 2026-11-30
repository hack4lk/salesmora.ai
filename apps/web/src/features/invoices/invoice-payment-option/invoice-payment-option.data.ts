import { documentPaymentOptionData } from "../../documents/document-payment-option/document-payment-option.data";

export const invoicePaymentOptionData = {
  ...documentPaymentOptionData,
  hint: "Paste the HTTPS payment link from your provider. Verify the destination before sharing. Opening it does not mark the invoice paid.",
} as const;

export const invoicePaymentOptionStoryData = {
  notice: "Fictional payment-option preview. No payment provider is connected and nothing is saved or sent.",
  link: "https://payments.example.test/checkout/invoice-2048",
  invalid: "http://payments.example.test/pay",
} as const;
