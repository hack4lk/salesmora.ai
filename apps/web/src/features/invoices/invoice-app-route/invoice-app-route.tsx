"use client";

import { useRouter } from "next/navigation";
import { useLayoutEffect } from "react";
import Link from "next/link";
import type { DocumentIntakeKind } from "../../documents/document-intake/document-intake";
import { estimateButton } from "../../estimates/estimate-ui";
import { InvoiceCreatePage } from "../invoice-create-page/invoice-create-page";
import { invoiceCreatePageData } from "../invoice-create-page/invoice-create-page.data";
import type { InvoiceRecoveryIdentity } from "../invoice-draft-editor/invoice-draft-recovery";
import { InvoiceDraftListPage } from "../invoice-draft-list-page/invoice-draft-list-page";
import { InvoicePaymentRecordingRoute } from "../invoice-payment-recording-page/invoice-payment-recording-route";
import { InvoiceReviewRoute } from "../invoice-review-page/invoice-review-route";
import { InvoiceVoidRoute } from "../invoice-void-page/invoice-void-route";
import { useWorkspaceAssistant } from "../../assistant/workspace-assistant/workspace-assistant";

type Props = {
  identity: InvoiceRecoveryIdentity;
  allowedKinds: readonly DocumentIntakeKind[];
  canCreate: boolean;
  canConvert: boolean;
  canRecordPayments: boolean;
  canVoid?: boolean;
  canExportQuickBooks?: boolean;
  canBrowseMaterials?: boolean;
  canViewMaterialPrices?: boolean;
  mode: "list" | "new" | "detail" | "review" | "payment" | "void";
  invoiceListMode?: "drafts" | "invoices";
  invoiceId?: string;
};

export function InvoiceAppRoute({
  identity, allowedKinds, canCreate, canConvert, canRecordPayments, canVoid, canExportQuickBooks,
  canBrowseMaterials = false, canViewMaterialPrices = false, mode, invoiceListMode, invoiceId,
}: Props) {
  const router = useRouter();
  const setPageContext = useWorkspaceAssistant()?.setPageContext;
  useLayoutEffect(() => {
    if (!setPageContext) return;
    setPageContext(invoiceId ? { key: `invoice:${invoiceId}`, label: "Invoice",
      recordRefs: [{ type: "invoice", id: invoiceId }] } : undefined);
    return () => setPageContext(undefined);
  }, [setPageContext, invoiceId]);
  const open = (id: string, kind: "draft" | "issued" = "draft") => router.push(kind === "issued"
    ? `/invoices/${encodeURIComponent(id)}/review` : `/invoices/${encodeURIComponent(id)}`);
  if (mode === "list") return <InvoiceDraftListPage identity={identity} canCreate={canCreate} listMode={invoiceListMode}
    onCreate={() => router.push("/invoices/new")} onOpen={open}
    onReview={id => router.push(`/invoices/${encodeURIComponent(id)}/review`)}
    canRecordPayments={canRecordPayments}
    onRecordPayment={id => router.push(`/invoices/${encodeURIComponent(id)}/payment`)} />;
  if (mode === "review" && invoiceId) return <InvoiceReviewRoute identity={identity} invoiceId={invoiceId}
    canExportQuickBooks={canExportQuickBooks} onBack={() => open(invoiceId)} onList={() => router.push("/invoices")}
    onPreview={() => router.push(`/invoices/${encodeURIComponent(invoiceId)}/preview?workspace=${encodeURIComponent(identity.workspaceId)}`)}
    onVoid={canVoid ? () => router.push(`/invoices/${encodeURIComponent(invoiceId)}/void`) : undefined} />;
  if (mode === "payment" && invoiceId) return <div className="grid gap-4">
    <Link className={`${estimateButton} w-fit`} href={`/invoices/${encodeURIComponent(invoiceId)}/review?workspace=${encodeURIComponent(identity.workspaceId)}`}>Back to invoice</Link>
    <InvoicePaymentRecordingRoute identity={identity} invoiceId={invoiceId} />
  </div>;
  if (mode === "void" && invoiceId) return <div className="grid gap-4">
    <Link className={`${estimateButton} w-fit`} href={`/invoices/${encodeURIComponent(invoiceId)}/review`}>Back to invoice</Link>
    <InvoiceVoidRoute identity={identity} invoiceId={invoiceId} />
  </div>;
  return <div className="grid gap-4">
    <Link className={`${estimateButton} w-fit`} href="/invoices">{invoiceCreatePageData.backToList}</Link>
    <InvoiceCreatePage identity={identity} allowedKinds={allowedKinds} canConvert={canConvert} initialInvoiceId={invoiceId}
      canBrowseMaterials={canBrowseMaterials} canViewMaterialPrices={canViewMaterialPrices}
      onExit={() => router.push("/invoices")} onNavigate={href => router.push(href)}
      onSaved={mode === "new" ? id => router.replace(`/invoices/${encodeURIComponent(id)}`) : undefined} />
  </div>;
}
