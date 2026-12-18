import {
  BarcodeFormat, BinaryBitmap, DecodeHintType, HybridBinarizer, MultiFormatReader,
  QRCodeWriter, RGBLuminanceSource,
} from "@zxing/library";
import { describe, expect, it } from "vitest";

function decodeMatrix(matrix: { get(x: number, y: number): boolean; getWidth(): number; getHeight(): number }) {
  const width = matrix.getWidth();
  const height = matrix.getHeight();
  const pixels = new Uint8ClampedArray(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      pixels[y * width + x] = matrix.get(x, y) ? 0 : 255;
    }
  }
  const source = new RGBLuminanceSource(pixels, width, height);
  const bitmap = new BinaryBitmap(new HybridBinarizer(source));
  const hints = new Map();
  hints.set(DecodeHintType.TRY_HARDER, true);
  return new MultiFormatReader().decode(bitmap, hints).getText();
}

describe("ZXing scanner payloads", () => {
  it("round-trips a bag QR payload with the pinned decoder", () => {
    const payload = "YCS-GROUP:YCS-BAG-0001";
    const matrix = new QRCodeWriter().encode(payload, BarcodeFormat.QR_CODE, 320, 320, new Map());
    expect(decodeMatrix(matrix)).toBe(payload);
  });

  it("round-trips an AWB QR payload with the pinned decoder", () => {
    const payload = "YCS-2026-00000001";
    const matrix = new QRCodeWriter().encode(payload, BarcodeFormat.QR_CODE, 320, 320, new Map());
    expect(decodeMatrix(matrix)).toBe(payload);
  });
});
