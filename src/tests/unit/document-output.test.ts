import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { PdfBuilder } from "@/lib/pdf/builder";
import { reportToCsv, type ReportResult } from "@/lib/domain/reports";

describe("document output", () => {
  it("generates a reloadable multi-page PDF with Unicode fonts, QR, and paginated long values", async () => {
    const pdf = await PdfBuilder.create("Verification ₹", "YCS-TEST-0001");
    pdf.keyValue("Multilingual", "नमस्कार · Yes Courier Service · Mathura, Uttar Pradesh");
    pdf.keyValue("Long value", "segment ".repeat(1200));
    await pdf.qr("YCS-TEST-0001", 92);

    const bytes = await pdf.save();
    expect(Buffer.from(bytes.subarray(0, 5)).toString()).toBe("%PDF-");
    const document = await PDFDocument.load(bytes);
    expect(document.getPageCount()).toBeGreaterThan(2);
    expect(document.getTitle()).toBe("Verification ₹ YCS-TEST-0001");
    expect(document.getAuthor()).toBe("Yes Courier Service");
  }, 30_000);

  it("escapes CSV formulas, quotes, newlines, dates, and empty values", () => {
    const report: ReportResult = {
      report: "test", generatedAt: new Date("2026-01-02T03:04:05.000Z").toISOString(),
      columns: ["name", "note", "amount", "when", "empty"],
      rows: [{ name: "=2+2", note: "He said \"hello\"\nnext line", amount: 12.5, when: new Date("2026-01-02T03:04:05.000Z"), empty: null }],
    };
    const csv = reportToCsv(report);
    expect(csv.startsWith("\uFEFF\"name\",\"note\",\"amount\",\"when\",\"empty\"\r\n")).toBe(true);
    expect(csv).toContain("\"'=2+2\"");
    expect(csv).toContain("\"He said \"\"hello\"\"\nnext line\"");
    expect(csv).toContain("\"2026-01-02T03:04:05.000Z\"");
    expect(csv.endsWith("\"2026-01-02T03:04:05.000Z\",\"\"")).toBe(true);
  });

  it("prefixes every spreadsheet formula marker", () => {
    const report: ReportResult = { report: "test", generatedAt: "", columns: ["value"], rows: [{ value: "+cmd" }, { value: "-cmd" }, { value: "@cmd" }] };
    const csv = reportToCsv(report);
    expect(csv).toContain("\"'+cmd\"");
    expect(csv).toContain("\"'-cmd\"");
    expect(csv).toContain("\"'@cmd\"");
  });
});
