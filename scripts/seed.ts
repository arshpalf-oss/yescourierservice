import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import {randomUUID} from 'node:crypto';
import {Branch,Region,User,Customer,Route,SystemSetting,RateCard,CustomerRateCard,CreditAccount,Shipment,ShipmentEvent} from '../src/models';

dotenv.config({path:'.env.local'});dotenv.config();

async function main(){
  if(!process.env.MONGODB_URI)throw new Error('Set MONGODB_URI in .env.local');
  await mongoose.connect(process.env.MONGODB_URI);
  const region=await Region.findOneAndUpdate({code:'NORTH'},{name:'North India',code:'NORTH',active:true},{upsert:true,new:true});
  const specs=[{code:'MTR01',name:'Mathura Central',city:'Mathura',state:'Uttar Pradesh',pin:'281001'},{code:'DEL01',name:'Delhi Central',city:'New Delhi',state:'Delhi',pin:'110001'},{code:'AGR01',name:'Agra Central',city:'Agra',state:'Uttar Pradesh',pin:'282001'}];
  const branches=[] as any[];
  for(const b of specs)branches.push(await Branch.findOneAndUpdate({code:b.code},{...b,address:`YCS ${b.name}, ${b.city}`,regionId:region._id,active:true,capabilities:['booking','pickup','origin','sorting','transit','destination','delivery','returns']},{upsert:true,new:true}));
  const adminEmail=process.env.BOOTSTRAP_ADMIN_EMAIL;const adminPassword=process.env.BOOTSTRAP_ADMIN_PASSWORD;let admin:any=null;
  if(adminEmail&&adminPassword){const passwordHash=await bcrypt.hash(adminPassword,12);admin=await User.findOneAndUpdate({email:adminEmail.toLowerCase()},{email:adminEmail.toLowerCase(),passwordHash,displayName:'YCS Initial Administrator',role:'super_admin',branchIds:branches.map(b=>b._id),regionIds:[region._id],active:true},{upsert:true,new:true});console.log('Bootstrap administrator created/updated. Rotate/remove bootstrap credentials after verifying access.');}
  const demoPassword=process.env.BOOTSTRAP_DEMO_STAFF_PASSWORD;
  if(demoPassword){const hash=await bcrypt.hash(demoPassword,12);const demoUsers=[{email:'manager.demo@ycs.local',displayName:'Demo Branch Manager',role:'branch_manager',branchIds:[branches[0]._id,branches[1]._id,branches[2]._id]},{email:'counter.demo@ycs.local',displayName:'Demo Counter Staff',role:'booking_counter_staff',branchIds:[branches[0]._id]},{email:'hub.demo@ycs.local',displayName:'Demo Hub Staff',role:'sorting_hub_staff',branchIds:[branches[1]._id]},{email:'dispatcher.demo@ycs.local',displayName:'Demo Dispatcher',role:'dispatcher',branchIds:[branches[1]._id]},{email:'rider.demo@ycs.local',displayName:'Demo Rider',role:'delivery_rider',branchIds:[branches[2]._id]},{email:'finance.demo@ycs.local',displayName:'Demo Finance',role:'finance_billing_staff',branchIds:[branches[0]._id]},{email:'auditor.demo@ycs.local',displayName:'Demo Auditor',role:'read_only_auditor',branchIds:branches.map(b=>b._id)}];for(const u of demoUsers)await User.findOneAndUpdate({email:u.email},{...u,passwordHash:hash,regionIds:[region._id],active:true},{upsert:true,new:true});console.log('Demo staff accounts created with the explicitly configured shared demo password. Use only in non-production, then rotate/delete.');}
  const walkin=await Customer.findOneAndUpdate({name:'Walk-in counter customers'},{name:'Walk-in counter customers',type:'walk_in',active:true},{upsert:true,new:true});
  const creditCustomer=await Customer.findOneAndUpdate({name:'YCS Demo Credit Customer'},{name:'YCS Demo Credit Customer',phone:'9876500001',type:'credit_approved',creditLimitPaise:5000000,branchIds:branches.map(b=>b._id),active:true},{upsert:true,new:true});
  const codCustomer=await Customer.findOneAndUpdate({name:'YCS Demo COD Customer'},{name:'YCS Demo COD Customer',phone:'9876500002',type:'cod_approved',codLimitPaise:10000000,branchIds:branches.map(b=>b._id),active:true},{upsert:true,new:true});
  await CreditAccount.findOneAndUpdate({customerId:creditCustomer._id},{customerId:creditCustomer._id,limitPaise:5000000,outstandingPaise:0,status:'active'},{upsert:true,new:true});
  for(let i=0;i<branches.length-1;i++)await Route.findOneAndUpdate({code:`NORTH-${branches[i].code}-${branches[i+1].code}`},{code:`NORTH-${branches[i].code}-${branches[i+1].code}`,originBranchId:branches[i]._id,destinationBranchId:branches[i+1]._id,viaBranchIds:[],serviceDays:[1,2,3,4,5,6],expectedHours:24,active:true},{upsert:true,new:true});
  await Route.findOneAndUpdate({code:'NORTH-MTR01-AGR01-DIRECT'},{code:'NORTH-MTR01-AGR01-DIRECT',originBranchId:branches[0]._id,destinationBranchId:branches[2]._id,viaBranchIds:[],serviceDays:[1,2,3,4,5,6],expectedHours:36,active:true},{upsert:true,new:true});
  const rates={minimumPaise:5000,perKgPaise:2500,minimumBillableKg:0.5,expressMultiplier:1.5,codPercent:1,codFixedPaise:3000,version:'seed-v1'};
  await SystemSetting.findOneAndUpdate({key:'pricing.default'},{key:'pricing.default',version:1,value:rates},{upsert:true,new:true});
  const rateCard=await RateCard.findOneAndUpdate({code:'NORTH-DEMO'},{code:'NORTH-DEMO',name:'North demo base rates',active:true,version:1,rules:[rates]},{upsert:true,new:true});
  await CustomerRateCard.findOneAndUpdate({customerId:creditCustomer._id,rateCardId:rateCard._id},{customerId:creditCustomer._id,rateCardId:rateCard._id,effectiveFrom:new Date(),active:true},{upsert:true,new:true});
  const awb=`YCS-${new Date().getFullYear()}-DA7A0001`;let sample=await Shipment.findOne({awb});
  if(!sample){const actorId=admin?admin._id:undefined;const now=Date.now();sample=await Shipment.create({awb,sender:{name:'Demo Sender',phone:'9876500101',address:'Demo Road, Mathura'},receiver:{name:'Demo Recipient',phone:'9876500102',address:'Sample Street, Agra',city:'Agra',state:'Uttar Pradesh',pin:'282001'},originBranchId:branches[0]._id,destinationBranchId:branches[2]._id,currentBranchId:branches[0]._id,customerId:walkin._id,serviceType:'standard',packages:1,actualWeightKg:1,declaredValuePaise:100000,paymentType:'prepaid',status:'sorted',custody:{type:'branch',ownerId:branches[0]._id},priceSnapshot:{amountPaise:5000,basePaise:5000,serviceSurchargePaise:0,codSurchargePaise:0,discountPaise:0,taxPaise:0,currency:'INR',chargeableWeightKg:1,ruleVersion:'seed-v1',calculatedAt:new Date()},correlationId:randomUUID()});const chain=[['draft','booked','Shipment booked'],['booked','received_at_origin_branch','Received at origin branch'],['received_at_origin_branch','inward_received','Inward scan completed'],['inward_received','sorted','Sorted for dispatch']];await ShipmentEvent.insertMany(chain.map(([oldStatus,newStatus,publicMessage],i)=>({shipmentId:sample!._id,awb,oldStatus,newStatus,branchId:branches[0]._id,actorId,occurredAt:new Date(now-(chain.length-i)*60000),correlationId:randomUUID(),publicMessage})));}
  console.log(`Seeded ${branches.length} branches, 1 region, routes, customer classes, credit account, rate card, sample shipment ${awb}.`);
  await mongoose.disconnect();
}
main().catch(async e=>{console.error(e);await mongoose.disconnect();process.exit(1)});
