import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

describe("rider portal route boundaries", () => {
  it("keeps public login outside the authenticated dashboard and run layout", () => {
    const root = path.resolve(process.cwd(), "src/app/rider");
    expect(existsSync(path.join(root, "layout.tsx"))).toBe(false);
    expect(existsSync(path.join(root, "login", "page.tsx"))).toBe(true);
    expect(existsSync(path.join(root, "(portal)", "layout.tsx"))).toBe(true);
    expect(existsSync(path.join(root, "(portal)", "dashboard", "page.tsx"))).toBe(true);
    expect(existsSync(path.join(root, "(portal)", "runs", "[id]", "page.tsx"))).toBe(true);
  });
});
