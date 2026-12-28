"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import MuiTextField from "@mui/material/TextField";
import { fieldClasses, FormFeedback, MoneyText, TextField } from "@salesmora/ui";
import { estimateItemLimits } from "@salesmora/domain";
import type { MaterialPickerOption } from "../../materials/material-picker/material-picker";
import { EstimateInternalNotesCard } from "../estimate-internal-notes-card/estimate-internal-notes-card";
import { EstimateChangeOrderAmount } from "../estimate-change-orders/estimate-change-orders";
import { estimateButton, estimateInput, estimatePanel } from "../estimate-ui";
import { estimateItemsEditorData } from "../estimate-items-editor/estimate-items-editor.data";
import type { EstimateItemsCatalog } from "../estimate-items-editor/estimate-items-editor";
import { estimateItemFromMaterial } from "../estimate-items-editor/estimate-items-editor.materials";
import { EstimateMaterialSelection } from "../estimate-items-editor/estimate-material-selection";
import {
  changeOrderDraftData as c,
  newChangeOrderDraftLine,
  type ChangeOrderAgreedItem,
  type ChangeOrderDraftLine,
  type ChangeOrderDraftLineKind,
  type ChangeOrderDraftReview,
  type ChangeOrderDraftValues,
} from "./estimate-change-order-draft.data";

export type EstimateChangeOrderDraftProps = {
  source: {
    estimateNumber: string;
    revision: number;
    customerName: string;
    agreedTotalCents: number;
    items: readonly ChangeOrderAgreedItem[];
  };
  value: ChangeOrderDraftValues;
  review: ChangeOrderDraftReview;
  pending?: boolean;
  catalog?: EstimateItemsCatalog;
  onChange?: (value: ChangeOrderDraftValues) => void;
  onReload?: () => void;
};

type LineReview = NonNullable<ChangeOrderDraftReview["lines"]>[string];

function OrderLine({
  line, position, items, review, disabled, onChange, onDelete, fieldsetRef,
}: {
  line: ChangeOrderDraftLine;
  position: number;
  items: readonly ChangeOrderAgreedItem[];
  review?: LineReview;
  disabled: boolean;
  onChange: (line: ChangeOrderDraftLine) => void;
  onDelete?: () => void;
  fieldsetRef: (element: HTMLFieldSetElement | null) => void;
}) {
  const id = useId();
  const source = line.kind !== "add" ? items.find(item => item.id === line.sourceItemId) : undefined;
  const errors = review?.errors;
  const availableQuantity = review?.availableQuantity ?? source?.availableQuantity;
  return <fieldset ref={fieldsetRef} disabled={disabled} className="m-0 grid min-w-0 gap-4 rounded-xl border border-line p-4">
    <legend className="max-w-full px-1 text-sm font-semibold wrap-anywhere">{c.line(c.lineKinds[line.kind], position)}</legend>
    {line.kind !== "add" && <>
      <div className="grid min-w-0 gap-1">
        <label htmlFor={`${id}-item`} className="text-sm font-semibold">{c.agreedItem}</label>
        <select id={`${id}-item`} className={estimateInput} value={line.sourceItemId} required
          aria-invalid={!!errors?.sourceItemId} aria-describedby={`${id}-availability`}
          onChange={event => onChange({ ...line, sourceItemId: event.target.value })}>
          <option value="">{c.chooseItem}</option>
          {!!line.sourceItemId && !source && <option value={line.sourceItemId} disabled>{c.unavailableItem}</option>}
          {items.map(item => <option key={item.id} value={item.id}>{c.itemName(item.description, item.sourceOrderNumber)}</option>)}
        </select>
        <p id={`${id}-availability`} className={`m-0 text-sm ${errors?.sourceItemId ? "text-error" : "text-muted"}`}>
          {errors?.sourceItemId ?? (availableQuantity !== undefined && c.availableQuantity(availableQuantity))}
          {source?.unitPriceCents != null && !errors?.sourceItemId && <> · <MoneyText cents={source.unitPriceCents} /> per unit</>}
        </p>
      </div>
      <TextField label={line.kind === "replace" ? c.quantityToReplace : c.quantityToRemove} value={line.affectedQuantity} required
        error={!!errors?.affectedQuantity} helperText={errors?.affectedQuantity}
        slotProps={{ htmlInput: { inputMode: "decimal", maxLength: 30 } }}
        onChange={event => onChange({ ...line, affectedQuantity: event.target.value })} />
    </>}
    {line.kind !== "remove" && <>
      {line.unit && <p className="m-0 text-sm text-muted">{estimateItemsEditorData.catalogUnit(line.unit)}</p>}
      <TextField label={c.description} value={line.description} required error={!!errors?.description} helperText={errors?.description}
        slotProps={{ htmlInput: { maxLength: 200 } }} onChange={event => onChange({ ...line, description: event.target.value })} />
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <TextField label={c.newQuantity} value={line.quantity} required error={!!errors?.quantity} helperText={errors?.quantity}
          slotProps={{ htmlInput: { inputMode: "decimal", maxLength: 30 } }}
          onChange={event => onChange({ ...line, quantity: event.target.value })} />
        <TextField label={c.unitPrice} value={line.unitPrice} required disabled={line.included} error={!!errors?.unitPrice} helperText={errors?.unitPrice}
          slotProps={{ htmlInput: { inputMode: "decimal", maxLength: 30 } }}
          onChange={event => onChange({ ...line, unitPrice: event.target.value })} />
      </div>
      <div className="flex flex-wrap gap-4 text-sm">
        <label className="flex items-center gap-2"><input type="checkbox" checked={!!line.taxable}
          onChange={event => onChange({ ...line, taxable: event.target.checked })} />{estimateItemsEditorData.taxable}</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={!!line.included}
          onChange={event => onChange({ ...line, included: event.target.checked, ...(event.target.checked && { unitPrice: "0.00" }) })}
        />{estimateItemsEditorData.included}</label>
      </div>
    </>}
    {(onDelete || review?.deltaCents !== undefined) && (
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        {onDelete && <button type="button" className={estimateButton} onClick={onDelete}
          aria-label={`${c.deleteLine} ${position}`}>{c.deleteLine}</button>}
        {review?.deltaCents !== undefined && <strong className="ml-auto">
          <EstimateChangeOrderAmount cents={review.deltaCents} />
        </strong>}
      </div>
    )}
  </fieldset>;
}

function PriceRow({ label, children, total = false }: { label: string; children: ReactNode; total?: boolean }) {
  return <div className={`flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 ${total ? "border-t border-line pt-2" : ""}`}>
    <dt className={total ? "font-semibold" : "text-muted"}>{label}</dt>
    <dd className={`m-0 font-semibold ${total ? "text-xl" : ""}`}>{children}</dd>
  </div>;
}

const lineKinds = ["add", "remove", "replace"] as const;

export function EstimateChangeOrderDraft({ source, value, review, pending = false, catalog, onChange, onReload }: EstimateChangeOrderDraftProps) {
  const id = useId();
  const stale = review.pricing.state === "stale";
  const editable = !!onChange && !stale;
  const disabled = !editable || pending;
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [catalogError, setCatalogError] = useState("");
  const [announcement, setAnnouncement] = useState("");
  const atLimit = value.lines.length >= estimateItemLimits.count;
  const catalogVisible = catalogOpen && !disabled && !atLimit;
  const fieldsets = useRef(new Map<string, HTMLFieldSetElement>());
  const focusLine = useRef<string | null>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const catalogButton = useRef<HTMLButtonElement>(null);
  const details = review.details;
  const pricing = review.pricing.state === "ready" ? review.pricing : null;

  useEffect(() => {
    if (!focusLine.current) return;
    fieldsets.current.get(focusLine.current)?.querySelector<HTMLElement>("select, input")?.focus();
    focusLine.current = null;
  }, [value.lines]);

  function edit(patch: Partial<ChangeOrderDraftValues>) {
    if (!disabled) onChange?.({ ...value, ...patch });
  }

  function addLine(line: ChangeOrderDraftLine) {
    focusLine.current = line.id;
    setCatalogOpen(false);
    setCatalogError("");
    edit({ lines: [...value.lines, line] });
  }

  function add(kind: ChangeOrderDraftLineKind) {
    if (!disabled && !atLimit) addLine(newChangeOrderDraftLine(kind));
  }

  function addMaterial(material: MaterialPickerOption) {
    if (disabled || atLimit || !catalog) return;
    const result = estimateItemFromMaterial(material, crypto.randomUUID(), catalog.canViewPrices);
    if (result.error) { setCatalogError(estimateItemsEditorData.catalogInvalid); return; }
    const { id, description, quantity, unitPrice, taxable, included, catalog: sourceMaterial } = result.item;
    addLine({ id, kind: "add", description, quantity, unitPrice, taxable, included, unit: sourceMaterial?.unit });
    setAnnouncement(estimateItemsEditorData.materialAdded(material.name));
  }

  function remove(lineId: string) {
    addButton.current?.focus();
    edit({ lines: value.lines.filter(line => line.id !== lineId) });
  }

  return <div className="@container grid min-w-0 gap-4" aria-busy={pending}>
    {stale && <div className="grid justify-items-start gap-2">
      <FormFeedback kind="error" message={c.stale} />
      {onReload && <button type="button" className={estimateButton} disabled={pending} onClick={onReload}>{c.reload}</button>}
    </div>}
    <div className="grid min-w-0 items-start gap-6 @3xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <div className="grid min-w-0 gap-6">
        <section aria-labelledby={`${id}-details`} className={`${estimatePanel} grid gap-4`}>
          <h2 id={`${id}-details`} className="m-0 text-lg font-semibold">{c.details}</h2>
          <TextField label={c.title} value={value.title} required disabled={disabled}
            error={!!details?.title} helperText={details?.title} slotProps={{ htmlInput: { maxLength: 100 } }}
            onChange={event => edit({ title: event.target.value })} />
          <TextField label={c.reason} value={value.reason} required disabled={disabled}
            error={!!details?.reason} helperText={details?.reason} slotProps={{ htmlInput: { maxLength: 250 } }}
            onChange={event => edit({ reason: event.target.value })} />
          <MuiTextField label={c.scope} value={value.scope} required disabled={disabled} multiline minRows={2}
            size="small" className={fieldClasses} error={!!details?.scope} helperText={details?.scope}
            slotProps={{ htmlInput: { maxLength: 2000 } }} onChange={event => edit({ scope: event.target.value })} />
          <div className="grid min-w-0 gap-1">
            <label htmlFor={`${id}-validity`} className="text-sm font-semibold">{c.validUntil}</label>
            <input id={`${id}-validity`} type="date" value={value.validUntil} className={estimateInput} disabled={disabled}
              aria-invalid={!!details?.validUntil} aria-describedby={details?.validUntil ? `${id}-date-error` : undefined}
              onChange={event => edit({ validUntil: event.target.value })} />
            {details?.validUntil && <p id={`${id}-date-error`} className="m-0 text-sm text-error">{details.validUntil}</p>}
          </div>
        </section>

        <section aria-labelledby={`${id}-lines`} className={`${estimatePanel} grid gap-4`}>
          <h2 id={`${id}-lines`} className="m-0 text-lg font-semibold">{c.lineItems}</h2>
          <p className="m-0 text-sm text-muted">{c.lineHint}</p>
          {editable && <div className="flex flex-wrap gap-2">
            {lineKinds.map(kind => <button key={kind} type="button" className={estimateButton} disabled={pending || atLimit}
              ref={kind === "add" ? addButton : undefined} onClick={() => add(kind)}>{kind === "add" ? c.addCustom : c.lineKinds[kind]}</button>)}
            {catalog && <button type="button" ref={catalogButton} className={estimateButton} disabled={pending || atLimit}
              aria-expanded={catalogVisible} aria-controls={`${id}-catalog`}
              onClick={() => { setCatalogError(""); setCatalogOpen(true); }}>{estimateItemsEditorData.addMaterial}</button>}
          </div>}
          {catalog && catalogVisible && <EstimateMaterialSelection id={`${id}-catalog`} catalog={catalog}
            hint={c.catalogHint} noPrices={c.catalogNoPrices} error={catalogError} onSelect={addMaterial} onClear={() => setCatalogError("")}
            onCancel={() => { setCatalogOpen(false); setCatalogError(""); catalogButton.current?.focus(); }} />}
          <p role="status" className="sr-only">{announcement}</p>
          {value.lines.length === 0 && <p className="m-0 text-sm text-muted">{c.noChanges}</p>}
          {value.lines.map((line, index) => <OrderLine key={line.id} line={line} position={index + 1} items={source.items}
            review={review.lines?.[line.id]} disabled={disabled} onDelete={editable ? () => remove(line.id) : undefined}
            fieldsetRef={element => {
              if (element) fieldsets.current.set(line.id, element);
              else fieldsets.current.delete(line.id);
            }}
            onChange={next => edit({ lines: value.lines.map(item => item.id === next.id ? next : item) })} />)}
        </section>

        <EstimateInternalNotesCard value={value.internalNotes} canEdit={editable} pending={pending}
          error={details?.internalNotes} onChange={internalNotes => edit({ internalNotes })} />
      </div>

      <aside className="grid min-w-0 gap-6">
        <section aria-labelledby={`${id}-pricing`} className={`${estimatePanel} grid gap-4`}>
          <h2 id={`${id}-pricing`} className="m-0 text-lg font-semibold">{c.pricing}</h2>
          <dl aria-live="polite" className="m-0 grid gap-2 rounded-xl bg-canvas p-4">
            <PriceRow label={c.agreedTotal}><MoneyText cents={source.agreedTotalCents} /></PriceRow>
            <PriceRow label={c.proposedChange}><EstimateChangeOrderAmount cents={pricing?.deltaCents ?? null} /></PriceRow>
            <PriceRow label={c.proposedTotal} total><MoneyText cents={pricing?.proposedTotalCents} /></PriceRow>
          </dl>
          {!pricing && !stale && <p className="m-0 text-sm text-muted">{c.pricingUnavailable}</p>}
        </section>
        <section aria-labelledby={`${id}-estimate`} className={`${estimatePanel} grid gap-4`}>
          <h2 id={`${id}-estimate`} className="m-0 text-lg font-semibold">{c.estimate}</h2>
          <dl className="m-0 grid gap-3 text-sm">
            <div><dt className="text-muted">{c.estimateNumber}</dt>
              <dd className="m-0 wrap-anywhere">{c.revision(source.estimateNumber, source.revision)}</dd></div>
            <div><dt className="text-muted">{c.customer}</dt><dd className="m-0 wrap-anywhere">{source.customerName}</dd></div>
          </dl>
        </section>
      </aside>
    </div>
  </div>;
}
