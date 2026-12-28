import { describe, expect, it } from "vitest";
import { safeInternalPath, sortNavigationItems } from "@/lib/navigation";

describe("navigation sorting", () => {
  it("sorts case-insensitively with stable ties and preserves workflow order without mutation", () => {
    const items = [{ id: 1, label: "beta" }, { id: 2, label: "Alpha" }, { id: 3, label: "alpha" }, { id: 4, label: "Gamma" }];
    expect(sortNavigationItems(items, "alpha").map((item) => item.id)).toEqual([2, 3, 1, 4]);
    expect(sortNavigationItems(items, "workflow")).toEqual(items);
    expect(sortNavigationItems(items, "workflow")).not.toBe(items);
    expect(items.map((item) => item.id)).toEqual([1, 2, 3, 4]);
  });
});

describe("safeInternalPath", () => {
  const origin = "https://yescourierservice.in";
  const fallback = "/admin/dashboard";

  it("preserves internal paths, queries and hashes", () => {
    expect(safeInternalPath("/admin/shipments?status=booked#results", fallback, origin)).toBe("/admin/shipments?status=booked#results");
  });

  it.each([
    null,
    "",
    "admin/dashboard",
    "//evil.example/path",
    "https://evil.example/path",
    "/\\evil.example/path",
    "/%5cevil.example/path",
    "/%2f%2fevil.example/path",
    "javascript:alert(1)",
    "/admin/\u0000dashboard",
  ])("rejects unsafe return path %s", (requested) => {
    expect(safeInternalPath(requested, fallback, origin)).toBe(fallback);
  });

  it("uses the fallback for malformed URLs and origins", () => {
    expect(safeInternalPath("/admin/dashboard", fallback, "not a valid origin")).toBe(fallback);
  });
});
