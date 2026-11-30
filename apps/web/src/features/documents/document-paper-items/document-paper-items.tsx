import { MoneyText } from "@salesmora/ui";

export type DocumentPaperItem = {
  description: string;
  quantity: string;
  unit?: string;
  included: boolean;
  unitPriceCents: number | null;
  amountCents: number | null | undefined;
  invalid: boolean;
};

export type DocumentPaperItemsCopy = {
  items: string;
  noItems: string;
  description: string;
  quantity: string;
  unitPrice: string;
  amount: string;
  amountUnavailable: string;
  missing: string;
  included: string;
  invalidLine: string;
  unit: (unit: string) => string;
};

export function DocumentPaperItems({ items, copy: c }: { items: readonly DocumentPaperItem[]; copy: DocumentPaperItemsCopy }) {
  const amount = (cents: number | null | undefined) => cents === null || cents === undefined
    ? <span>{c.amountUnavailable}</span> : <MoneyText cents={cents} />;
  return <>
    <h2 className="m-0 mb-2 break-after-avoid text-base font-semibold print:mb-1 print:text-sm">{c.items}</h2>
    {!items.length ? <p className="m-0">{c.noItems}</p> : <>
      <table className="hidden w-full table-fixed border-collapse text-left text-sm sm:table print:table print:text-xs">
        <caption className="sr-only">{c.items}</caption>
        <thead className="print:table-header-group"><tr className="border-b border-ink">
          <th scope="col" className="w-1/2 py-2 pr-3 print:py-1">{c.description}</th>
          <th scope="col" className="py-2 pr-3 text-right print:py-1">{c.quantity}</th>
          <th scope="col" className="py-2 pr-3 text-right print:py-1">{c.unitPrice}</th>
          <th scope="col" className="py-2 text-right print:py-1">{c.amount}</th>
        </tr></thead>
        <tbody>{items.map((line, index) => <tr key={index} className="break-inside-avoid border-b border-line align-top">
          <th scope="row" className="py-2 pr-3 font-normal whitespace-pre-wrap wrap-anywhere print:py-1">
            {line.description.trim() ? line.description : c.missing}
            {line.unit && <span className="mt-1 block text-xs text-muted">{c.unit(line.unit)}</span>}
            {line.included && <span className="mt-1 block text-xs font-semibold">{c.included}</span>}
            {line.invalid && <span className="mt-1 block text-xs font-semibold">{c.invalidLine}</span>}
          </th>
          <td className="py-2 pr-3 text-right tabular-nums wrap-anywhere print:py-1">{line.quantity.trim() || c.amountUnavailable}</td>
          <td className="py-2 pr-3 text-right wrap-anywhere print:py-1">{amount(line.unitPriceCents)}</td>
          <td className="py-2 text-right wrap-anywhere print:py-1">{amount(line.amountCents)}</td>
        </tr>)}</tbody>
      </table>
      <ol className="m-0 grid list-none gap-4 p-0 sm:hidden print:hidden">{items.map((line, index) => <li key={index} className="min-w-0 border-b border-line pb-4">
        <p className="m-0 font-semibold whitespace-pre-wrap wrap-anywhere">{line.description.trim() ? line.description : c.missing}</p>
        {line.unit && <p className="m-0 mt-1 text-xs text-muted wrap-anywhere">{c.unit(line.unit)}</p>}
        {line.included && <p className="m-0 mt-1 text-xs font-semibold">{c.included}</p>}
        {line.invalid && <p className="m-0 mt-1 text-xs font-semibold">{c.invalidLine}</p>}
        <dl className="mb-0 mt-2 grid gap-2">{([
          [c.quantity, line.quantity.trim() || c.amountUnavailable],
          [c.unitPrice, amount(line.unitPriceCents)],
          [c.amount, amount(line.amountCents)],
        ] as const).map(([label, value]) => <div key={label} className="flex min-w-0 flex-wrap justify-between gap-x-3"><dt className="text-muted">{label}</dt><dd className="m-0 wrap-anywhere">{value}</dd></div>)}</dl>
      </li>)}</ol>
    </>}
  </>;
}
