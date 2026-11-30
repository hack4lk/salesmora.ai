"use client";

import { DocumentScopeCard } from "../../documents/document-scope-card/document-scope-card";
import type { EstimateStatus } from "../estimate-preview.types";
import { estimateScopeCardData as c } from "./estimate-scope-card.data";

export type EstimateScopeCardProps = {
  value: string;
  status?: EstimateStatus;
  canEdit?: boolean;
  pending?: boolean;
  error?: string;
  onChange?: (value: string) => void;
};

export function EstimateScopeCard({
  value, status = "draft", canEdit = false, pending = false, error, onChange,
}: EstimateScopeCardProps) {
  return <DocumentScopeCard value={value} copy={c} canEdit={status === "draft" && canEdit}
    pending={pending} error={error} onChange={onChange} />;
}
