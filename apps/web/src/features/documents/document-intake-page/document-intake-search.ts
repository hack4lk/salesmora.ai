"use client";

import { useCallback } from "react";
import { estimateIntakeRecordsSchema } from "@salesmora/contracts";
import { apiRequest } from "../../api/api-request";
import type { DocumentIntakeSearch } from "../document-intake/document-intake";
import { documentIntakeRouteData as c } from "./document-intake-route.data";

export function useDocumentIntakeSearch(path: "/api/estimates/intake" | "/api/invoices/intake"): DocumentIntakeSearch {
  return useCallback(async (query, signal) => {
    const params = new URLSearchParams({
      workspace: query.workspaceId, kind: query.kind, q: query.query,
      ...(query.customerId ? { customerId: query.customerId } : {}),
    });
    return apiRequest(`${path}?${params}`, {
      signal, parse: raw => estimateIntakeRecordsSchema.parse(raw), failureMessage: c.searchError,
    });
  }, [path]);
}
