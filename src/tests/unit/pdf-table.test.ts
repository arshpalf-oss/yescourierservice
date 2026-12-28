import { describe, expect, it } from "vitest";
import { PdfBuilder } from "@/lib/pdf/builder";

describe("PDF register tables", () => {
  it("rejects mismatched rows and widths before drawing", async () => {
    const pdf = await PdfBuilder.create("Table test", "YCS-TABLE");
    expect(() => pdf.table(["A", "B"], [["only-one"]], [255, 256])).toThrow(/rows must match/i);
    expect(() => pdf.table(["A", "B"], [["1", "2"]], [255])).toThrow(/widths must match/i);
  });

  it("accepts a complete bordered row", async () => {
    const pdf = await PdfBuilder.create("Table test", "YCS-TABLE");
    expect(() => pdf.table(["A", "B"], [["1", "2"]], [255, 256])).not.toThrow();
  });
});
