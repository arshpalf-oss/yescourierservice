import {createHmac,randomBytes} from 'node:crypto';
import {cookies} from 'next/headers';
import {connectDB} from '@/lib/db';
import {Session,User} from '@/models';
import type {RoleName} from '@/types/domain';
import {AppError} from '@/lib/errors';
export type Actor={id:string,role:RoleName,branchIds:string[],regionIds:string[]};
export function hashToken(v:string){const secret=process.env.SESSION_SECRET;if(!secret||secret.length<32)throw new Error('SESSION_SECRET must contain at least 32 characters');return createHmac('sha256',secret).update(v).digest('hex');}
export async function currentActor():Promise<Actor|null>{ await connectDB(); const cookieStore=await cookies();const raw=cookieStore.get('ycs_session')?.value; if(!raw)return null; const s=await Session.findOne({tokenHash:hashToken(raw),expiresAt:{$gt:new Date()}}).lean().exec() as any; if(!s)return null; const u=(await User.findOne({_id:s.userId,active:true}).lean()) as any; if(!u)return null; return {id:String(u._id),role:u.role as RoleName,branchIds:(u.branchIds||[]).map(String),regionIds:(u.regionIds||[]).map(String)}; }
export async function requireActor(roles?:RoleName[]){const a=await currentActor();if(!a)throw new AppError('UNAUTHENTICATED','Sign in required',401);if(roles&&!roles.includes(a.role))throw new AppError('FORBIDDEN','Permission denied',403);return a;}
export async function createSession(userId:string){await connectDB();const token=randomBytes(32).toString('base64url');await Session.create({tokenHash:hashToken(token),userId,expiresAt:new Date(Date.now()+8*60*60*1000)});(await cookies()).set('ycs_session',token,{httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:'lax',path:'/',expires:new Date(Date.now()+8*60*60*1000)});}
