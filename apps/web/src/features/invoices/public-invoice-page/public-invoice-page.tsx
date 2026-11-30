"use client";

import { useEffect, useState } from "react";
import { PublicInvoiceView } from "../public-invoice-view/public-invoice-view";
import { reviewPublicInvoice, type PublicInvoiceSource } from "../public-invoice-view/public-invoice-view.preview";
import { loadPublicInvoice } from "./public-invoice-page.api";

export type PublicInvoiceLoadResult =
  | Extract<PublicInvoiceSource, { state: "ready" }>
  | { state: "error" | "unavailable" };

export type PublicInvoiceLoader = (
  token: string,
  signal: AbortSignal,
) => Promise<PublicInvoiceLoadResult>;

export type PublicInvoicePageProps = {
  token: string;
  load?: PublicInvoiceLoader;
};

export function PublicInvoicePage({ token, load = loadPublicInvoice }: PublicInvoicePageProps) {
  return <PublicInvoiceRequest key={token} token={token} load={load} />;
}

function PublicInvoiceRequest({ token, load }: { token: string; load: PublicInvoiceLoader }) {
  const [response, setResponse] = useState<{ load: PublicInvoiceLoader; source: PublicInvoiceSource } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    void load(token, controller.signal).then(result => {
      if (active) setResponse({ load, source: reviewPublicInvoice(result) });
    }).catch(() => {
      if (active && !controller.signal.aborted) setResponse({ load, source: { state: "error" } });
    });
    return () => {
      active = false;
      controller.abort();
    };
  }, [load, token]);

  const source = response && response.load === load ? response.source : { state: "loading" as const };
  return <PublicInvoiceView source={source} />;
}
