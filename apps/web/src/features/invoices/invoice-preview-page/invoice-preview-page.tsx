"use client";

import { useRef, useState } from "react";
import { FormFeedback } from "@salesmora/ui";
import { estimateButton } from "../../estimates/estimate-ui";
import { estimatePreviewPaperData as printCopy } from "../../estimates/estimate-preview-paper/estimate-preview-paper.data";
import { InvoicePaper } from "../invoice-paper/invoice-paper";
import { reviewInvoicePaper, type InvoicePaperSource } from "../invoice-paper/invoice-paper.preview";
import { invoicePreviewPageData as c } from "./invoice-preview-page.data";

export function InvoicePreviewPage({ source, backHref, onPrint }: {
  source: InvoicePaperSource; backHref: string; onPrint?: () => void | Promise<void>;
}) {
  const inFlight = useRef(false);
  const [printing, setPrinting] = useState(false);
  const [printFailed, setPrintFailed] = useState(false);
  const canPrint = reviewInvoicePaper(source) !== null;
  async function print() {
    if (inFlight.current || !canPrint) return;
    inFlight.current = true;
    setPrinting(true);
    setPrintFailed(false);
    try { if (onPrint) await onPrint(); else window.print(); }
    catch { setPrintFailed(true); }
    finally { inFlight.current = false; setPrinting(false); }
  }
  return <section className="grid min-w-0 gap-6">
    <header className="mx-auto grid w-full max-w-letter gap-3 print:hidden">
      <a href={backHref} className={`${estimateButton} justify-self-start`}>{source.state === "draft" ? c.backToEdit : c.backToInvoice}</a>
      <h1 className="m-0 text-heading font-semibold">{c.title}</h1>
      <p className="m-0 text-sm leading-6 text-muted">{source.state === "draft" ? c.draft : c.issued}</p>
    </header>
    <div className="min-w-0">
      <div className="mx-auto mb-4 grid w-full max-w-letter gap-3 print:hidden">
        <div><button type="button" className={estimateButton} disabled={!canPrint || printing} aria-busy={printing}
          onClick={() => { void print(); }}>{printing ? printCopy.printing : printCopy.print}</button></div>
        <p className="m-0 text-sm leading-6 text-muted">{printCopy.printHint}</p>
        {printFailed && <FormFeedback kind="error" message={printCopy.printFailed} />}
      </div>
      <InvoicePaper source={source} />
    </div>
  </section>;
}
