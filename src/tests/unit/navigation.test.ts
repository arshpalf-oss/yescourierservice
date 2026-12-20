import { describe, expect, it } from "vitest";
import { safeInternalPath } from "@/lib/navigation";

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
