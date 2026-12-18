import { NextResponse } from "next/server";

export function pdfResponse(data: Uint8Array, filename: string, requestId: string) {
  return new NextResponse(Buffer.from(data), { status: 200, headers: {
    "content-type": "application/pdf", "content-length": String(data.byteLength),
    "content-disposition": `inline; filename="${filename.replace(/[^a-zA-Z0-9_.-]/g, "_")}"`,
    "cache-control": "private, no-store", "x-request-id": requestId,
  } });
}
