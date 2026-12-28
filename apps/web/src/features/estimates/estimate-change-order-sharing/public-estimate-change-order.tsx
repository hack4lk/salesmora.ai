"use client";

import { useId } from "react";
import { estimateButton, estimatePanel } from "../estimate-ui";
import { EstimateChangeOrderPaper } from "./estimate-change-order-paper";
import { changeOrderSharingData as c, type EstimateChangeOrderDocument } from "./estimate-change-order-sharing.data";

export type PublicEstimateChangeOrderProps = {
  source: { state: "ready"; document: EstimateChangeOrderDocument } | { state: keyof typeof c.unavailable };
  onPrint?: () => void;
};

export function PublicEstimateChangeOrder({ source, onPrint }: PublicEstimateChangeOrderProps) {
  const id = useId();
  if (source.state !== "ready") return (
    <section className={`${estimatePanel} mx-auto grid w-full max-w-letter gap-3`} aria-labelledby={id}>
      <h1 id={id} className="m-0 text-xl font-semibold">{c.unavailable[source.state]}</h1>
      <p className="m-0 text-muted">{c.contact}</p>
    </section>
  );

  const { document } = source;
  const phone = document.business.phone.trim();
  const number = phone.replace(/[^+\d]/g, "");
  const email = document.business.email.trim();

  return <div className="grid min-w-0 gap-5">
    <header className="mx-auto grid w-full max-w-letter gap-2 print:hidden">
      <h1 className="m-0 text-2xl font-semibold wrap-anywhere">{c.publicHeading(document.business.name)}</h1>
      <p className="m-0 text-sm text-muted">{c.publicGuidance}</p>
      <div className="flex min-w-0 flex-wrap gap-x-4 gap-y-1 text-sm">
        {number && <a href={`tel:${number}`} className="text-primary underline wrap-anywhere focus-visible:focus-ring">{phone}</a>}
        {email && <a href={`mailto:${encodeURIComponent(email)}`} className="text-primary underline wrap-anywhere focus-visible:focus-ring">{email}</a>}
      </div>
      <button type="button" className={`${estimateButton} justify-self-start`} onClick={onPrint ?? (() => window.print())}>{c.print}</button>
    </header>
    <EstimateChangeOrderPaper document={document} />
  </div>;
}
