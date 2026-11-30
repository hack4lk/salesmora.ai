import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ read: vi.fn() }));
const workspaceId = "00000000-0000-4000-8000-000000000101";
vi.mock("@salesmora/data", () => ({ readEstimateIntake: mocks.read }));
vi.mock("../../../../server/workspaces/store", () => ({ database: vi.fn() }));
vi.mock("../../../../server/authorization/permissions", () => ({ enabledPermissions: [] }));
vi.mock("../../../../server/estimates/http", () => ({
  estimateHeaders: { "Cache-Control": "private, no-store", Vary: "Cookie" },
  estimateRequest: (request: Request, run: (identity: { userId: string; workspaceId: string }) => Promise<Response>) =>
    run({ userId: "viewer", workspaceId }),
}));

import { GET } from "./route";

beforeEach(() => { mocks.read.mockReset(); });

describe("estimate intake search endpoint", () => {
  it("passes the authorized workspace and search context to the data service", async () => {
    mocks.read.mockResolvedValue([]);
    const response = await GET(new Request(`http://localhost/api/estimates/intake?workspace=${workspaceId}&kind=job&q=repair`));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.read).toHaveBeenCalledWith(undefined, { userId: "viewer", workspaceId }, [],
      { workspaceId, kind: "job", q: "repair" });
  });
  it("rejects malformed search input before querying", async () => {
    const response = await GET(new Request(`http://localhost/api/estimates/intake?workspace=${workspaceId}&kind=invoice`));
    expect(response.status).toBe(422);
    expect(mocks.read).not.toHaveBeenCalled();
  });
});
