import { settingUpdateSchema } from "@/lib/validation/schemas";
import { apiJson, apiRoute, parseBody } from "@/lib/security/http";
import { getEditableSettings, updateSystemSetting } from "@/lib/domain/settings-admin";

export const GET = apiRoute(async (_request, { actor, requestId }) => apiJson({ settings: await getEditableSettings(actor) }, 200, requestId));
export const PATCH = apiRoute(async (request, { actor, requestId }) => {
  const { key, value, reason } = await parseBody(request, settingUpdateSchema);
  return apiJson({ setting: await updateSystemSetting(key, value, reason, actor) }, 200, requestId);
});
