"use client";

import { useEffect, useRef } from "react";
import { MaterialPicker, type MaterialPickerOption } from "../../materials/material-picker/material-picker";
import { estimateButton } from "../estimate-ui";
import type { EstimateItemsCatalog } from "./estimate-items-editor";
import { estimateItemsEditorData as c } from "./estimate-items-editor.data";

export function EstimateMaterialSelection({ id, catalog, hint, noPrices, error, onCancel, onSelect, onClear }: {
  id: string;
  catalog: EstimateItemsCatalog;
  hint: string;
  noPrices: string;
  error: string;
  onCancel: () => void;
  onSelect: (material: MaterialPickerOption) => void;
  onClear: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => { panel.current?.querySelector("input")?.focus(); }, []);

  return <div ref={panel} id={id} role="region" aria-labelledby={`${id}-title`}
    className="grid min-w-0 gap-4 rounded-xl border border-line bg-canvas p-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h3 id={`${id}-title`} className="m-0 text-base font-semibold">{c.catalogTitle}</h3>
      <button type="button" className={estimateButton} onClick={onCancel}>{c.cancelMaterial}</button>
    </div>
    <p className="m-0 text-sm leading-6 text-muted">{hint}</p>
    {!catalog.canViewPrices && <p className="m-0 text-sm leading-6 text-muted">{noPrices}</p>}
    <MaterialPicker search={catalog.search} selected={null} onSelect={onSelect} onClear={onClear} showPrices={catalog.canViewPrices} />
    {error && <p role="alert" className="m-0 text-sm text-error">{error}</p>}
  </div>;
}
