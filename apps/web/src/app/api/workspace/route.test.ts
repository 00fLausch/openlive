import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const paths = vi.hoisted(() => ({ workspace: "" }));
vi.mock("@openlive/db", () => ({ PATHS: paths }));
import { GET } from "./route";

let root: string;
beforeAll(() => { root = mkdtempSync(join(tmpdir(), "openlive-workspace-")); paths.workspace = join(root, "workspace"); });
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("workspace endpoint", () => {
  it("creates the default agent folder and validates it", async () => {
    const response = await GET(new Request("http://localhost/api/workspace?default=1"));
    expect(await response.json()).toEqual({ ok: true, path: paths.workspace });
    expect(statSync(paths.workspace).isDirectory()).toBe(true);
    const check = await GET(new Request(`http://localhost/api/workspace?path=${encodeURIComponent(paths.workspace)}`));
    expect(await check.json()).toEqual({ ok: true });
  });
  it("still rejects a missing custom folder", async () => {
    const response = await GET(new Request(`http://localhost/api/workspace?path=${encodeURIComponent(join(root, "missing"))}`));
    expect(await response.json()).toEqual({ ok: false, reason: "missing" });
  });
});
