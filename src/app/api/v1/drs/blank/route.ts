import { drsBlankSchema } from "@/lib/validation/schemas";
import { apiRoute } from "@/lib/security/http";
import { blankDrsDocument } from "@/lib/pdf/drs";
import { pdfResponse } from "@/lib/pdf/response";
import { PERMISSIONS } from "@/lib/permissions";

export const GET = apiRoute(async (request, { actor, requestId }) => {
  const input = drsBlankSchema.parse(Object.fromEntries(request.nextUrl.searchParams));
  const pdf = await blankDrsDocument(input, actor);
  return pdfResponse(pdf, `YCS-blank-DRS-${input.branchId}-${input.date ?? "undated"}.pdf`, requestId);
}, { permission: PERMISSIONS.deliveryView });
