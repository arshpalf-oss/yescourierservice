import { NextResponse } from "next/server";
import { apiRoute, routeParams } from "@/lib/security/http";
import { downloadDocumentAttachment } from "@/lib/domain/documents";

export const GET = apiRoute(async (_request, { actor, requestId, routeContext }) => {
  const { id } = await routeParams<{ id: string }>(routeContext);
  const file = await downloadDocumentAttachment(id, actor);
  const filename = file.attachment.originalName.replace(/[^a-zA-Z0-9._-]/g, "_");
  return new NextResponse(Buffer.from(file.data), { status: 200, headers: { "content-type": file.contentType, "content-length": String(file.data.byteLength), "content-disposition": `attachment; filename="${filename}"`, "cache-control": "private, no-store", "x-request-id": requestId } });
});
