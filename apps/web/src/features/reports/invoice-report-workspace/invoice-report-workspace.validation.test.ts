import { describe, expect, it } from "vitest";
import {
  defaultInvoiceReportPeriod,
  invoiceReportResponse,
  invoiceReportTimezone,
  invoiceReportToday,
} from "./invoice-report-workspace.fixtures";
import { validInvoiceReportResult } from "./invoice-report-workspace.validation";

describe("invoice report projection validation", () => {
  it("reconciles current issued totals separately from current voids", () => {
    const issued = invoiceReportResponse({ view: "invoiced" });
    expect(
      validInvoiceReportResult(
        issued,
        "invoiced",
        defaultInvoiceReportPeriod,
        true,
        invoiceReportToday,
        invoiceReportTimezone,
      ),
    ).toBe(true);

    const voided = invoiceReportResponse({
      view: "invoiced",
      evidenceKind: "voided",
    });
    expect(
      validInvoiceReportResult(
        voided,
        "invoiced",
        defaultInvoiceReportPeriod,
        true,
        invoiceReportToday,
        invoiceReportTimezone,
      ),
    ).toBe(true);
    expect(
      validInvoiceReportResult(
        { ...voided, voided: { ...voided.voided, count: 2 } },
        "invoiced",
        defaultInvoiceReportPeriod,
        true,
        invoiceReportToday,
        invoiceReportTimezone,
      ),
    ).toBe(false);
  });

  it("accepts safe aggregate totals above the per-invoice limit", () => {
    const result = invoiceReportResponse({ view: "outstanding" });
    const rows = result.evidence.rows.map((row) => ({
      ...row,
      totalCents: 100_000_000_000,
    }));
    const total = 200_000_000_000;
    expect(
      validInvoiceReportResult(
        {
          ...result,
          outstanding: { count: 2, money: { kind: "available", cents: total } },
          evidence: { ...result.evidence, rows },
        },
        "outstanding",
        defaultInvoiceReportPeriod,
        true,
        invoiceReportToday,
        invoiceReportTimezone,
      ),
    ).toBe(true);
    expect(
      validInvoiceReportResult(
        {
          ...result,
          outstanding: { count: 2, money: { kind: "available", cents: Number.MAX_SAFE_INTEGER + 1 } },
          evidence: { ...result.evidence, rows },
        },
        "outstanding",
        defaultInvoiceReportPeriod,
        true,
        invoiceReportToday,
        invoiceReportTimezone,
      ),
    ).toBe(false);
    expect(
      validInvoiceReportResult(
        {
          ...result,
          outstanding: { count: 2, money: { kind: "available", cents: total + 1 } },
          evidence: { ...result.evidence, rows: [{ ...rows[0]!, totalCents: 100_000_000_001 }, rows[1]!] },
        },
        "outstanding",
        defaultInvoiceReportPeriod,
        true,
        invoiceReportToday,
        invoiceReportTimezone,
      ),
    ).toBe(false);
  });

  it("requires as-of results to match today's snapshot and their evidence subset", () => {
    const overdue = invoiceReportResponse({ view: "overdue" });
    expect(
      validInvoiceReportResult(
        overdue,
        "overdue",
        defaultInvoiceReportPeriod,
        true,
        invoiceReportToday,
        invoiceReportTimezone,
      ),
    ).toBe(true);
    expect(
      validInvoiceReportResult(
        { ...overdue, overdue: { ...overdue.overdue, count: 2 } },
        "overdue",
        defaultInvoiceReportPeriod,
        true,
        invoiceReportToday,
        invoiceReportTimezone,
      ),
    ).toBe(false);
    expect(
      validInvoiceReportResult(
        { ...overdue, today: "2026-11-27" },
        "overdue",
        defaultInvoiceReportPeriod,
        true,
        invoiceReportToday,
        invoiceReportTimezone,
      ),
    ).toBe(false);
  });

  it("keeps unavailable monetary data out of evidence rows", () => {
    const result = invoiceReportResponse({
      view: "paid",
      canReadMoney: false,
    });
    expect(
      validInvoiceReportResult(
        result,
        "paid",
        defaultInvoiceReportPeriod,
        false,
        invoiceReportToday,
        invoiceReportTimezone,
      ),
    ).toBe(true);
    const first = result.evidence.rows[0];
    expect(first).toBeDefined();
    expect(
      validInvoiceReportResult(
        {
          ...result,
          evidence: {
            ...result.evidence,
            rows: [{ ...first!, totalCents: 195000 }],
          },
        },
        "paid",
        defaultInvoiceReportPeriod,
        false,
        invoiceReportToday,
        invoiceReportTimezone,
      ),
    ).toBe(false);
  });

  it("accepts zero-total issued invoices when monetary amounts are withheld", () => {
    const result = invoiceReportResponse({
      view: "invoiced",
      canReadMoney: false,
    });
    expect(
      validInvoiceReportResult(
        result,
        "invoiced",
        defaultInvoiceReportPeriod,
        false,
        invoiceReportToday,
        invoiceReportTimezone,
      ),
    ).toBe(true);
  });
});
