import { squareSandboxPaymentUrl } from "@salesmora/contracts";
import { reviewEstimatePaper, type EstimatePaperSource } from "../estimate-preview-paper/estimate-preview-paper.preview";

export type PublicEstimateSnapshot = Extract<EstimatePaperSource, { state: "snapshot" }>;
export type PublicEstimateUnavailableState =
  | "expired" | "revoked" | "withdrawn" | "replaced" | "not-found" | "rate-limited" | "error" | "unavailable";
/** The public host resolves token availability/expiry before supplying an authorized frozen snapshot. */
type EstimateReady = { state: "ready"; snapshot: PublicEstimateSnapshot;
  squareDeposit?: { status: "queued" | "ready"; paymentUrl?: string } };

export type PublicEstimateSource =
  | EstimateReady
  | { state: "loading" | PublicEstimateUnavailableState };
export type PublicEstimateReview =
  | EstimateReady
  | { state: "loading" | PublicEstimateUnavailableState; snapshot: null };

/** Never expose stale customer data in loading/inactive states or replace an invalid snapshot with a Draft. */
export function reviewPublicEstimate(source: PublicEstimateSource): PublicEstimateReview {
  if (source.state !== "ready") return { state: source.state, snapshot: null };
  if (source.snapshot.state !== "snapshot" || !reviewEstimatePaper(source.snapshot).canPrint) {
    return { state: "unavailable", snapshot: null };
  }
  const deposit = source.squareDeposit;
  const squareDeposit = deposit && source.snapshot.amounts.depositCents > 0 &&
    (deposit.status === "queued" || squareSandboxPaymentUrl.safeParse(deposit.paymentUrl).success) ? deposit : undefined;
  return { state: "ready", snapshot: source.snapshot, ...(squareDeposit && { squareDeposit }) };
}
