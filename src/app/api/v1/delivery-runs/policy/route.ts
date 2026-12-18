import { connectDB } from '@/lib/db';
import { requireActor } from '@/lib/auth';
import { apiError } from '@/lib/errors';
import { SystemSetting } from '@/models';
export const runtime='nodejs';
export async function GET(){try{await requireActor(['delivery_rider','super_admin','national_ops_manager','regional_manager','branch_manager','hub_manager','dispatcher']);await connectDB();const row=await SystemSetting.findOne({key:'delivery.proof'}).lean().exec() as any;return Response.json({policy:row?.value||{recipientNameRequired:true,noteRequired:false,signatureEnabled:false,signatureRequired:false,photoEnabled:false,photoRequired:false}});}catch(error){return apiError(error);}}
