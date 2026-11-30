import { chromium } from "@playwright/test";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

describe.skipIf(process.env.INVOICE_BROWSER_REHEARSAL !== "1")("invoice issuance browser recovery", () => {
  it("persists one actor-bound command per invoice across tabs and prevents stale cleanup", async () => {
    const browser = await chromium.launch({ headless: true });
    const context = await browser.newContext();
    try {
      const first = await context.newPage(), second = await context.newPage();
      await Promise.all([first.goto("http://127.0.0.1:6006/iframe.html"), second.goto("http://127.0.0.1:6006/iframe.html")]);
      const moduleUrl = "/src/features/invoices/invoice-review-page/invoice-issuance-recovery.ts";
      const load = async (page: typeof first) => {
        await page.addScriptTag({ type: "module",
          content: `import * as recovery from "${moduleUrl}"; window.__issuanceRecovery = recovery;` });
        await page.waitForFunction(() => !!Reflect.get(window, "__issuanceRecovery"));
      };
      await Promise.all([load(first), load(second)]);
      const identity = { userId: "issuance-browser-fixture", workspaceId: "00000000-0000-4000-8000-000000000001" };
      const input = { workspaceId: identity.workspaceId, invoiceId: "00000000-0000-4000-8000-000000000002",
        expectedVersion: 1, reviewHash: "a".repeat(64), submissionId: "00000000-0000-4000-8000-000000000003" };
      const record = { userId: identity.userId, input };
      const competing = { ...record, input: { ...input, submissionId: "00000000-0000-4000-8000-000000000004" } };
      const outcomes = await Promise.all([first, second].map((page, index) => page.evaluate(async item => {
        const api = Reflect.get(window, "__issuanceRecovery");
        try { await api.savePendingIssuance(item); return "saved"; }
        catch { return "blocked"; }
      }, index ? competing : record)));
      expect(outcomes.sort()).toEqual(["blocked", "saved"]);
      const stored = await second.evaluate(async ({ identity, invoiceId }) => {
        const api = Reflect.get(window, "__issuanceRecovery");
        return api.readPendingIssuance(identity, invoiceId);
      }, { identity, invoiceId: input.invoiceId });
      expect([record, competing]).toContainEqual(stored);
      const other = stored.input.submissionId === record.input.submissionId ? competing : record;
      expect(await first.evaluate(async item => {
        const api = Reflect.get(window, "__issuanceRecovery");
        try { await api.removePendingIssuance(item); return "removed"; }
        catch { return "blocked"; }
      }, other)).toBe("blocked");
      await second.reload();
      await load(second);
      expect(await second.evaluate(async ({ identity, invoiceId }) => {
        const api = Reflect.get(window, "__issuanceRecovery");
        return api.readPendingIssuance(identity, invoiceId);
      }, { identity, invoiceId: input.invoiceId })).toEqual(stored);
      expect(await second.evaluate(async ({ identity, invoiceId }) => {
        const api = Reflect.get(window, "__issuanceRecovery");
        return api.readPendingIssuance({ ...identity, userId: "another-user" }, invoiceId);
      }, { identity, invoiceId: input.invoiceId })).toBeNull();
      expect(await second.evaluate(async ({ identity, invoiceId }) => {
        const api = Reflect.get(window, "__issuanceRecovery");
        return api.readPendingIssuance({ ...identity, workspaceId: "00000000-0000-4000-8000-000000000099" }, invoiceId);
      }, { identity, invoiceId: input.invoiceId })).toBeNull();
      await first.evaluate(async item => {
        const api = Reflect.get(window, "__issuanceRecovery");
        await api.removePendingIssuance(item);
      }, stored);
      expect(await second.evaluate(async ({ identity, invoiceId }) => {
        const api = Reflect.get(window, "__issuanceRecovery");
        return api.readPendingIssuance(identity, invoiceId);
      }, { identity, invoiceId: input.invoiceId })).toBeNull();
      await second.evaluate(() => {
        const api = Reflect.get(window, "__issuanceRecovery");
        api.subscribeToIssuanceRecovery(() => Reflect.set(window, "__issuanceChanged", true));
      });
      await first.evaluate(async item => {
        const api = Reflect.get(window, "__issuanceRecovery");
        await api.savePendingIssuance(item);
      }, record);
      await second.waitForFunction(() => Reflect.get(window, "__issuanceChanged") === true);
      expect(await second.evaluate(async ({ identity, invoiceId }) => {
        const api = Reflect.get(window, "__issuanceRecovery");
        return api.readPendingIssuance(identity, invoiceId);
      }, { identity, invoiceId: input.invoiceId })).toEqual(record);
      expect(await second.evaluate(async identity => {
        const api = Reflect.get(window, "__issuanceRecovery");
        return api.listPendingIssuances(identity);
      }, identity)).toEqual([record]);
    } finally { await context.close(); await browser.close(); }
  }, 30_000);

  it("runs live review and Draft navigation stories at desktop and mobile widths", async () => {
    const require = createRequire(import.meta.url);
    const addon = createRequire(require.resolve("@storybook/addon-a11y/package.json"));
    const browser = await chromium.launch({ headless: true });
    const stories = [
      "invoices-invoicereviewroute--issue-without-email", "invoices-invoicereviewroute--lost-issuance-response",
      "invoices-invoicereviewroute--incomplete", "invoices-invoicereviewroute--logo-unavailable",
      "invoices-invoicereviewroute--logo-loaded", "invoices-invoicereviewroute--cancel-uncertain-issuance",
      "invoices-invoicereviewroute--zero-total", "invoices-invoicedrafteditor--continue-after-save",
      "invoices-invoicedrafteditor--continue-save-fails", "invoices-invoicedrafteditor--continue-read-only-draft",
      "invoices-invoicedrafteditor--new-customer",
      "invoices-invoicedraftlistpage--pending-issuance",
    ];
    try {
      for (const story of stories) for (const width of [1440, 768, 320]) {
        const context = await browser.newContext({ viewport: { width, height: 900 } });
        const page = await context.newPage();
        const errors: string[] = [];
        page.on("pageerror", error => errors.push(error.message));
        page.on("console", message => {
          if (message.type() === "error" && !message.text().startsWith("Failed to load resource:")) errors.push(message.text());
        });
        try {
          await page.goto(`http://127.0.0.1:6006/iframe.html?id=${story}&viewMode=story`);
          await page.waitForFunction(() => {
            const phase = Reflect.get(window, "__STORYBOOK_PREVIEW__")?.currentRender?.phase;
            return phase === "finished" || phase === "errored";
          }, undefined, { timeout: 15_000 });
          expect(await page.evaluate(() => Reflect.get(window, "__STORYBOOK_PREVIEW__")?.currentRender?.phase), story).toBe("finished");
          expect(errors, `${story} ${width}px`).toEqual([]);
          expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${story} ${width}px`).toBeLessThanOrEqual(0);
          await page.addScriptTag({ path: addon.resolve("axe-core/axe.min.js") });
          const violations = await page.evaluate(async () => {
            const axe = Reflect.get(window, "axe");
            const result = await axe.run(document.querySelector("#storybook-root"), {
              runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa"] },
            });
            return result.violations.map((violation: { id: string }) => violation.id);
          });
          expect(violations, `${story} ${width}px`).toEqual([]);
        } finally { await context.close(); }
      }
    } finally { await browser.close(); }
  }, 180_000);
});
