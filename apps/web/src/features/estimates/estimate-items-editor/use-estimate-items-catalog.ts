"use client";

import { useCallback, useMemo } from "react";
import { materialListResultSchema } from "@salesmora/contracts";
import { useEstimateRequest } from "../use-estimate-request";
import type { EstimateItemsCatalog } from "./estimate-items-editor";

export function useEstimateItemsCatalog(workspaceId: string, { browseMaterials, viewMaterialPrices }: {
  browseMaterials: boolean;
  viewMaterialPrices: boolean;
}, failureMessage: string) {
  const request = useEstimateRequest();
  const search = useCallback<EstimateItemsCatalog["search"]>(async (q, signal) => {
    const params = new URLSearchParams({ workspace: workspaceId, q, pageSize: "25" });
    const result = await request(`/api/materials?${params}`, failureMessage, { signal, fresh: false }, materialListResultSchema.parse);
    return result.rows.map(({ id, name, unit, sku, priceCents }) => ({
      id, name, unit, sku, priceCents: viewMaterialPrices ? priceCents : null,
    }));
  }, [workspaceId, request, failureMessage, viewMaterialPrices]);
  return useMemo<EstimateItemsCatalog | undefined>(() =>
    browseMaterials ? { search, canViewPrices: viewMaterialPrices } : undefined,
  [browseMaterials, search, viewMaterialPrices]);
}
