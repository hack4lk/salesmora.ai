"use client";

import { MoneyText } from "@salesmora/ui";
import { DocumentPaymentOption, type DocumentPaymentOptionProps } from "../../documents/document-payment-option/document-payment-option";
import { DocumentPaymentChoices } from "../../documents/document-square-payment/document-square-payment";
import { estimatePaymentOptionData as c } from "./estimate-payment-option.data";

export type EstimatePaymentOptionProps = Omit<DocumentPaymentOptionProps, "copy" | "showCustomerCallout" | "methodChoice" | "hideLinkField"> & {
  squareDeposit?: { cents: number; selected: boolean; available?: boolean; onChange: (selected: boolean) => void };
};

export function EstimatePaymentOption({ squareDeposit, ...props }: EstimatePaymentOptionProps) {
  const showChoice = !!squareDeposit && props.canEdit && (squareDeposit.selected || (Number.isSafeInteger(squareDeposit.cents) && squareDeposit.cents > 0));
  return <DocumentPaymentOption {...props} copy={c} showCustomerCallout hideLinkField={showChoice && squareDeposit.selected}
    methodChoice={showChoice && <DocumentPaymentChoices manualLabel={c.pasteLink}
      squareLabel={<>{c.squareDeposit} <MoneyText cents={squareDeposit.cents} /></>}
      selected={squareDeposit.selected} squareDisabled={squareDeposit.available === false} disabled={props.pending} onChange={squareDeposit.onChange} />} />;
}
