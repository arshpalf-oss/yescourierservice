import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { readFile } from "node:fs/promises";
import { PDFDocument, PDFFont, PDFPage, rgb } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import QRCode from "qrcode";

const require = createRequire(import.meta.url);
let regularFont: Promise<Buffer> | undefined;
let boldFont: Promise<Buffer> | undefined;
function fontFile(name: string): Promise<Buffer> {
  const packageJson = require.resolve("dejavu-fonts-ttf/package.json");
  return readFile(join(dirname(packageJson), "ttf", name));
}

const ink = rgb(0.082, 0.114, 0.247);
const brand = rgb(0.192, 0.263, 0.549);
const muted = rgb(0.39, 0.42, 0.50);

export class PdfBuilder {
  private page!: PDFPage;
  private y = 800;
  private pageNumber = 0;
  private constructor(private readonly doc: PDFDocument, private readonly regular: PDFFont, private readonly bold: PDFFont, private readonly title: string, private readonly reference: string) {
    this.addPage();
  }

  static async create(title: string, reference: string) {
    regularFont ??= fontFile("DejaVuSans.ttf");
    boldFont ??= fontFile("DejaVuSans-Bold.ttf");
    const doc = await PDFDocument.create();
    doc.registerFontkit(fontkit);
    const [regularBytes, boldBytes] = await Promise.all([regularFont, boldFont]);
    const [regular, bold] = await Promise.all([doc.embedFont(regularBytes, { subset: true }), doc.embedFont(boldBytes, { subset: true })]);
    doc.setTitle(`${title} ${reference}`); doc.setAuthor("Yes Courier Service"); doc.setCreator("YCS Operations Platform");
    return new PdfBuilder(doc, regular, bold, title, reference);
  }

  private addPage() {
    this.page = this.doc.addPage([595.28, 841.89]);
    this.pageNumber += 1; this.y = 800;
    this.page.drawRectangle({ x: 0, y: 806, width: 595.28, height: 35.89, color: ink });
    this.page.drawText("YES COURIER SERVICE", { x: 42, y: 819, size: 10, font: this.bold, color: rgb(1, 1, 1) });
    this.page.drawText(this.title.slice(0, 70), { x: 42, y: 782, size: 16, font: this.bold, color: ink });
    this.page.drawText(this.reference, { x: 42, y: 764, size: 9, font: this.regular, color: muted });
    this.y = 738;
  }

  private ensure(height: number) { if (this.y - height < 48) this.addPage(); }
  space(height = 8) { this.y -= height; }
  line() { this.ensure(12); this.page.drawLine({ start: { x: 42, y: this.y }, end: { x: 553, y: this.y }, thickness: 0.6, color: rgb(0.82, 0.86, 0.85) }); this.y -= 12; }
  heading(text: string) { this.ensure(28); this.y -= 8; this.page.drawText(text, { x: 42, y: this.y, size: 11, font: this.bold, color: brand }); this.y -= 20; }
  text(text: unknown, options: { bold?: boolean; size?: number; color?: typeof muted } = {}) {
    const size = options.size ?? 9;
    const font = options.bold ? this.bold : this.regular;
    const lines = String(text ?? "—").split("\n");
    for (const line of lines) {
      const wrapped = this.wrap(line, font, size, 511);
      for (const item of wrapped) {
        this.ensure(size + 5);
        this.page.drawText(item, { x: 42, y: this.y, size, font, color: options.color ?? ink });
        this.y -= size + 4;
      }
    }
  }
  keyValue(key: string, value: unknown) {
    const lines = this.wrap(String(value ?? "—"), this.regular, 9, 385);
    lines.forEach((line, index) => {
      const previousPage = this.pageNumber;
      this.ensure(15);
      if (index === 0 || this.pageNumber !== previousPage) this.page.drawText(index === 0 ? key : `${key} (continued)`, { x: 42, y: this.y, size: 8, font: this.bold, color: muted });
      this.page.drawText(line, { x: 158, y: this.y, size: 9, font: this.regular, color: ink });
      this.y -= 12;
    });
    this.y -= 3;
  }
  async qr(value: string, size = 92) {
    this.ensure(size + 12);
    const image = await this.doc.embedPng(await QRCode.toBuffer(value, { type: "png", width: 256, margin: 1, errorCorrectionLevel: "M" }));
    this.page.drawImage(image, { x: 553 - size, y: this.y - size, width: size, height: size });
    this.y -= size + 12;
  }
  private wrap(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
    if (!text) return [""];
    const lines: string[] = [];
    let current = "";
    for (const word of text.split(/\s+/)) {
      const candidate = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) current = candidate;
      else {
        if (current) lines.push(current);
        current = word;
        while (font.widthOfTextAtSize(current, size) > maxWidth && current.length > 1) {
          let cut = current.length - 1;
          while (cut > 1 && font.widthOfTextAtSize(current.slice(0, cut), size) > maxWidth) cut -= 1;
          lines.push(current.slice(0, cut)); current = current.slice(cut);
        }
      }
    }
    if (current) lines.push(current);
    return lines;
  }
  async save(): Promise<Uint8Array> {
    const pages = this.doc.getPages();
    pages.forEach((page, index) => page.drawText(`Page ${index + 1} of ${pages.length}  |  Generated ${new Date().toISOString()}`, { x: 42, y: 25, size: 7, font: this.regular, color: muted }));
    return this.doc.save();
  }
}
