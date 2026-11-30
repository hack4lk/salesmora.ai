"use client";

import { DocumentDetailsCard } from "../../documents/document-details-card/document-details-card";
import type { EstimateDetailsValues, EstimateMember, EstimateStatus } from "../estimate-preview.types";
import { estimateDetailsCardData as c } from "./estimate-details-card.data";
import type { EstimateDetailsErrors } from "./estimate-details-card.validation";

export type EstimateDetailsCardProps = {
  value: EstimateDetailsValues;
  number: string | null;
  revision?: number;
  status?: EstimateStatus;
  members: readonly EstimateMember[];
  canEdit?: boolean;
  canAssignOwner?: boolean;
  pending?: boolean;
  errors?: EstimateDetailsErrors;
  onChange?: (value: EstimateDetailsValues) => void;
};

export function EstimateDetailsCard({
  value, number, revision = 1, status = "draft", members, canEdit = false,
  canAssignOwner = false, pending = false, errors = {}, onChange,
}: EstimateDetailsCardProps) {
  return <DocumentDetailsCard value={value} number={number} revision={revision} members={members}
    copy={c} readOnlyDescription={status === "draft" ? c.readOnly : c.locked}
    editable={status === "draft" && canEdit} canAssignOwner={canAssignOwner} pending={pending}
    errors={errors} onChange={onChange} />;
}
