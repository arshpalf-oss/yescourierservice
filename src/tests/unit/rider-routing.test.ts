import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

describe("rider portal route boundaries", () => {
  const root = path.resolve(process.cwd(), "src/app/rider");

  it("keeps public login outside the authenticated dashboard and run layout", () => {
    expect(existsSync(path.join(root, "layout.tsx"))).toBe(false);
    expect(existsSync(path.join(root, "login", "page.tsx"))).toBe(true);
    expect(existsSync(path.join(root, "(portal)", "layout.tsx"))).toBe(true);
    expect(existsSync(path.join(root, "(portal)", "dashboard", "page.tsx"))).toBe(true);
    expect(existsSync(path.join(root, "(portal)", "runs", "[id]", "page.tsx"))).toBe(true);
  });

  it("uses redirecting page guards instead of API-style actor errors", () => {
    for (const relative of ["(portal)/layout.tsx", "(portal)/dashboard/page.tsx", "(portal)/runs/[id]/page.tsx"]) {
      const source = readFileSync(path.join(root, relative), "utf8");
      expect(source).toContain("requireRiderPageActor");
      expect(source).not.toContain("getActor(");
    }
  });
});
