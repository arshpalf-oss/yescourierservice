// Provider boundaries keep domain operations independent of external vendors.
export type NotificationMessage={recipientRef:string,eventType:string,payload:Record<string,unknown>};
export interface NotificationProvider{send(message:NotificationMessage):Promise<{accepted:boolean;providerRef?:string}>}
export interface StorageProvider{put(input:{key:string;bytes:Uint8Array;contentType:string;maxBytes:number}):Promise<{objectKey:string}>;signedReadUrl(objectKey:string,expiresSeconds:number):Promise<string>}
export interface MapsProvider{estimate(input:{origin:{city:string;pin?:string};destination:{city:string;pin?:string}}):Promise<{distanceKm?:number;durationMinutes?:number}>}
export interface PartnerCourierProvider{createShipment(input:Record<string,unknown>):Promise<{partnerReference:string}>;track(reference:string):Promise<unknown>}
export interface BillingProvider{issueDocument(input:Record<string,unknown>):Promise<{reference:string}>}
export class InAppNotificationProvider implements NotificationProvider{async send(_message:NotificationMessage){return {accepted:true};}}
export class DisabledStorageProvider implements StorageProvider{async put(_input:{key:string;bytes:Uint8Array;contentType:string;maxBytes:number}):Promise<{objectKey:string}>{throw new Error('Proof-media storage is disabled');}async signedReadUrl(_objectKey:string,_expiresSeconds:number):Promise<string>{throw new Error('Proof-media storage is disabled');}}
