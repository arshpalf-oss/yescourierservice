import {randomInt,randomUUID} from 'node:crypto';
import mongoose from 'mongoose';
import {connectDB} from '@/lib/db';
import {Shipment,ShipmentEvent,AdminAuditLog,Branch,Customer,CreditAccount,CreditLedger,Route} from '@/models';
import type {BookingInput} from '@/lib/validation';
import type {Actor} from '@/lib/auth';
import {AppError} from '@/lib/errors';
import {calculatePrice} from '@/domain/pricing';

export async function createBooking(input:BookingInput,actor:Actor){
  await connectDB();
  if(actor.role!=='super_admin'&&!actor.branchIds.includes(input.originBranchId))throw new AppError('SCOPE_DENIED','Booking branch is outside your scope',403);
  if(['credit','cod'].includes(input.paymentType)&&!['super_admin','branch_manager','hub_manager','national_ops_manager','finance_billing_staff'].includes(actor.role))throw new AppError('PAYMENT_PERMISSION','You cannot authorize credit or COD',403);
  const [origin,destination]=await Promise.all([Branch.findOne({_id:input.originBranchId,active:true}).lean(),Branch.findOne({_id:input.destinationBranchId,active:true}).lean()]);
  if(!origin||!destination)throw new AppError('BRANCH_INVALID','Select active origin and destination branches',422);const route=await Route.findOne({originBranchId:origin._id,destinationBranchId:destination._id,active:true}).lean().exec() as any;if(!route)throw new AppError('ROUTE_NOT_CONFIGURED','No active route is configured for this origin/destination pair',409);
  let customer:any;
  if(['credit','cod'].includes(input.paymentType)){
    if(!input.customerId)throw new AppError('CUSTOMER_REQUIRED','Approved customer account is required for credit/COD',422);
    customer=await Customer.findOne({_id:input.customerId,active:true}).lean().exec() as any;
    if(!customer)throw new AppError('CUSTOMER_INVALID','Active customer account not found',422);if(!(customer.branchIds||[]).some((id:any)=>String(id)===input.originBranchId))throw new AppError('CUSTOMER_SCOPE_DENIED','Customer account is not enabled at this origin branch',403);
    if(input.paymentType==='credit'&&customer.type!=='credit_approved')throw new AppError('CREDIT_NOT_APPROVED','Customer is not approved for credit',403);
    if(input.paymentType==='cod'&&(customer.type!=='cod_approved'||(input.codAmountPaise||0)>(customer.codLimitPaise||0)))throw new AppError('COD_NOT_APPROVED','Customer is not approved for this COD amount',403);
  }
  const price=await calculatePrice(input);const session=await mongoose.startSession();
  try{
    for(let i=0;i<4;i++){
      const awb=`YCS-${new Date().getFullYear()}-${randomInt(0,0x100000000).toString(16).toUpperCase().padStart(8,'0')}`;
      try{
        let result:any;
        await session.withTransaction(async()=>{
          if(input.paymentType==='credit'){const account=await CreditAccount.findOne({customerId:input.customerId,status:'active'}).session(session).exec() as any;if(!account)throw new AppError('CREDIT_ACCOUNT_MISSING','Active credit account is required',409);if(account.outstandingPaise+price.amountPaise>account.limitPaise)throw new AppError('CREDIT_LIMIT_EXCEEDED','Credit limit would be exceeded',409);const debit=await CreditAccount.updateOne({_id:account._id,status:'active',outstandingPaise:account.outstandingPaise},{$inc:{outstandingPaise:price.amountPaise}}).session(session);if(!debit.modifiedCount)throw new AppError('CREDIT_CONCURRENT_UPDATE','Credit account changed; retry booking',409);await CreditLedger.create([{customerId:input.customerId,accountId:account._id,kind:'shipment_debit',amountPaise:price.amountPaise,balanceAfterPaise:account.outstandingPaise+price.amountPaise,reason:'Shipment booking',actorId:actor.id,correlationId:randomUUID()}],{session});}
          const [shipment]=await Shipment.create([{...input,awb,routeId:route._id,expectedDeliveryAt:route.expectedHours?new Date(Date.now()+route.expectedHours*3600000):undefined,status:input.bookingMode==='pickup'?'pickup_requested':'booked',currentBranchId:input.originBranchId,custody:{type:'branch',ownerId:origin._id},correlationId:randomUUID(),priceSnapshot:price}],{session});
          await ShipmentEvent.create([{shipmentId:shipment._id,awb,oldStatus:'draft',newStatus:input.bookingMode==='pickup'?'pickup_requested':'booked',branchId:input.originBranchId,actorId:actor.id,correlationId:randomUUID(),occurredAt:new Date(),publicMessage:'Shipment booked'}],{session});
          await AdminAuditLog.create([{actorId:actor.id,action:'shipment.booked',entityType:'Shipment',entityId:shipment._id,branchId:input.originBranchId,correlationId:String(shipment.correlationId),metadata:{paymentType:input.paymentType,amountPaise:price.amountPaise}}],{session});
          result=shipment;
        });
        return result;
      }catch(e){if((e as {code?:number}).code!==11000)throw e;}
    }
    throw new AppError('AWB_GENERATION_FAILED','Could not allocate a unique AWB',503);
  }finally{await session.endSession();}
}
