import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

describe("admin sidebar route coverage", () => {
  it("has a page for every linked admin destination", () => {
    const root = process.cwd();
    const shell = readFileSync(path.join(root, "src/components/admin/admin-shell.tsx"), "utf8");
    const hrefs = [...shell.matchAll(/href: "(\/admin\/[^"]+)"/g)].map((match) => match[1]).filter((href): href is string => Boolean(href));
    const missing = hrefs.filter((href) => {
      const relative = href.replace(/^\/admin/, "");
      return !existsSync(path.join(root, "src/app/admin/(panel)", relative, "page.tsx"));
    });

    expect(hrefs.length).toBeGreaterThanOrEqual(20);
    expect(missing).toEqual([]);
  });
});
