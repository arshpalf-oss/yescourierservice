import { z } from 'zod';
import { AppError } from '@/lib/errors';
export const BOOKING_FIELD_KEYS = ['sender.name','sender.phone','sender.address','receiver.name','receiver.phone','receiver.address','receiver.city','receiver.state','receiver.pin','serviceType','packages','actualWeightKg','volumetricWeightKg','parcelCategory','declaredValuePaise','paymentType','codAmountPaise','customerId','specialInstructions','internalNotes','bookingMode'] as const;
export type BookingFieldKey = typeof BOOKING_FIELD_KEYS[number];
export type FieldMode = 'required'|'optional'|'hidden';
export type BookingFieldPolicy = Record<BookingFieldKey, FieldMode>;
export const DEFAULT_BOOKING_FIELD_POLICY: BookingFieldPolicy = Object.fromEntries(BOOKING_FIELD_KEYS.map(key => [key, ['volumetricWeightKg','parcelCategory','codAmountPaise','customerId','specialInstructions','internalNotes'].includes(key) ? 'optional' : 'required'])) as BookingFieldPolicy;
const requestSchema = z.object({
  sender:z.object({name:z.string().trim().min(2).max(120).optional(),phone:z.string().regex(/^\+?[0-9]{10,15}$/).optional(),address:z.string().trim().min(5).max(400).optional()}),
  receiver:z.object({name:z.string().trim().min(2).max(120).optional(),phone:z.string().regex(/^\+?[0-9]{10,15}$/).optional(),address:z.string().trim().min(5).max(400).optional(),city:z.string().trim().min(2).max(100).optional(),state:z.string().trim().min(2).max(100).optional(),pin:z.string().regex(/^[0-9]{6}$/).optional()}),
  originBranchId:z.string().min(1),destinationBranchId:z.string().min(1),serviceType:z.enum(['standard','express']).optional(),packages:z.number().int().min(1).max(100).optional(),actualWeightKg:z.number().positive().max(500).optional(),volumetricWeightKg:z.number().positive().max(500).optional(),parcelCategory:z.string().trim().min(2).max(80).optional(),bookingMode:z.enum(['counter_dropoff','pickup']).optional(),declaredValuePaise:z.number().int().nonnegative().max(100000000).optional(),paymentType:z.enum(['prepaid','cash','credit','cod']).optional(),customerId:z.string().optional(),codAmountPaise:z.number().int().nonnegative().optional(),specialInstructions:z.string().trim().max(500).optional(),internalNotes:z.string().max(1000).optional()
});
function readPath(value:any,path:string):unknown{return path.split('.').reduce((node,key)=>node?.[key],value);}
function clearPath(value:any,path:string){const parts=path.split('.');const last=parts.pop()!;const parent=parts.reduce((node,key)=>node?.[key],value);if(parent)delete parent[last];}
export function validateBookingRequest(raw:unknown,policy:Partial<BookingFieldPolicy>|undefined,minimumBillableKg=0.5){
  const parsed=requestSchema.safeParse(raw);if(!parsed.success)return {success:false as const,issues:parsed.error.issues};
  const data=parsed.data as any;const issues:z.ZodIssue[]=[];const modes={...DEFAULT_BOOKING_FIELD_POLICY,...policy};
  for(const key of BOOKING_FIELD_KEYS){const mode=modes[key];if(mode==='required'){const value=readPath(data,key);if(value===undefined||value===null||value==='')issues.push({code:'custom',path:key.split('.'),message:`${key} is required by booking policy`});}else if(mode==='hidden')clearPath(data,key);}
  if(issues.length)return {success:false as const,issues};
  data.serviceType??='standard';data.packages??=1;data.actualWeightKg??=minimumBillableKg;data.declaredValuePaise??=0;data.paymentType??='prepaid';data.bookingMode??='counter_dropoff';data.parcelCategory??='parcel';
  if(data.paymentType==='cod'&&data.codAmountPaise===undefined)return {success:false as const,issues:[{code:'custom',path:['codAmountPaise'],message:'COD amount is required for COD shipments'}]};
  if(['cod','credit'].includes(data.paymentType)&&!data.customerId)return {success:false as const,issues:[{code:'custom',path:['customerId'],message:'Approved customer account is required for COD or credit'}]};
  return {success:true as const,data:data as import('@/lib/validation').BookingInput};
}
export function assertBookingPolicy(policy:unknown):BookingFieldPolicy{
  const schema=z.object(Object.fromEntries(BOOKING_FIELD_KEYS.map(key=>[key,z.enum(['required','optional','hidden'])])));
  const parsed=schema.safeParse(policy);if(!parsed.success)throw new AppError('BOOKING_POLICY_INVALID','Booking field policy is invalid',500);return parsed.data as BookingFieldPolicy;
}
