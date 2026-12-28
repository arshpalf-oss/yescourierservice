import { documentAttachmentSchema, documentListSchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute } from "@/lib/security/http";
import { listDocumentAttachments, uploadDocumentAttachment } from "@/lib/domain/documents";
import { DomainError } from "@/lib/domain/errors";

export const runtime = "nodejs";

export const GET = apiRoute(async (request, { actor, requestId }) => {
  const input = documentListSchema.parse(Object.fromEntries(request.nextUrl.searchParams));
  return apiJson(await listDocumentAttachments(input.entityType, input.entityId, actor), 200, requestId);
});

export const POST = apiRoute(async (request, { actor, requestId }) => {
  let form: FormData;
  try { form = await request.formData(); } catch { throw new DomainError("Use multipart form data with a file and document metadata", 400, "INVALID_MULTIPART"); }
  const file = form.get("file");
  if (!file || typeof file === "string" || typeof file.arrayBuffer !== "function") throw new DomainError("Choose a file to upload", 422, "VALIDATION_ERROR");
  const metadata = Object.fromEntries([...form.entries()].filter(([key]) => key !== "file"));
  const input = documentAttachmentSchema.parse({ ...metadata, originalName: file.name, mimeType: file.type, sizeBytes: file.size });
  const data = new Uint8Array(await file.arrayBuffer());
  return apiJson({ success: true, ...(await uploadDocumentAttachment(input, data, actor)) }, 201, requestId);
}, { rateLimit: { limit: 30, windowSeconds: 60 } });
