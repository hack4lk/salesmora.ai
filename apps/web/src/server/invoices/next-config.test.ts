import { describe, expect, it, vi } from "vitest";

vi.mock("../lead-capture/public-config", () => ({
  capturePublicConfig: () => undefined,
}));

import config from "../../../next.config";

describe("public invoice routes", () => {
  it("omits token-bearing paths from request logging", () => {
    const logging = config.logging;
    if (!logging || !logging.incomingRequests || typeof logging.incomingRequests !== "object") {
      throw new Error("Request log filtering is unavailable.");
    }
    const ignored = logging.incomingRequests.ignore ?? [];
    for (const path of ["/i/example-token", "/api/public/invoices/example-token", "/api/public/invoices/example-token/logo"]) {
      expect(ignored.some(pattern => pattern.test(path))).toBe(true);
    }
  });

  it("configures private headers for public invoice pages and APIs", async () => {
    if (!config.headers) throw new Error("Response headers are unavailable.");
    const headers = await config.headers();
    for (const source of ["/i/:path*", "/api/public/invoices/:path*"]) {
      expect(headers.find(route => route.source === source)?.headers).toEqual(expect.arrayContaining([
        { key: "Referrer-Policy", value: "no-referrer" },
        { key: "Cache-Control", value: "private, no-store" },
        { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
      ]));
    }
  });
});
