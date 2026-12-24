import {BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException} from '@nestjs/common';
import {ConfigService} from '@nestjs/config';
import {normalizeEngineNumber, normalizePlate, normalizeVin, assessVehicleIdentityMatch} from '@bonbon/shared';
import type {Prisma,Vehicle} from '@prisma/client';
import {createHash, randomUUID} from 'node:crypto';
import {AuditService} from '../audit/audit.module';
import type {Actor} from '../auth/access.guard';
import {PrismaService} from '../database/prisma.module';
import {isUniqueViolation} from '../providers/provider-common';
import {BranchTransferContractService} from '../providers/ownership/ownership.service';
import {VehicleAccess} from './vehicle-access';
import type {CreateVehicleDto,EditVehicleDto,VehicleListingDto,VehicleMediaDto,VehiclePhotoOrderDto,VehiclePriceDto,VehicleReviewDto,VehicleTransferDto} from './vehicle.dto';
import {normalizeVehicleFile,type UploadedVehicleFile} from './vehicle-file';
import {VEHICLE_OBLIGATIONS,type VehicleObligations} from './vehicle-obligations';
import {parseDailyPrice,transferCanProceed,vehicleReviewTransition} from './vehicle-policy';

const mediaSelect = {
  id:true,kind:true,label:true,position:true,isCover:true,createdAt:true,
  evidence:{select:{id:true,legalOwnerName:true,relationType:true,documentKind:true,validFrom:true,validUntil:true,verificationStatus:true}},
} as const;
const mediaOrder = [{position:'asc'},{createdAt:'asc'}] as const;
const editable = ['DRAFT','NEEDS_RESUBMISSION','REJECTED','APPROVED'];
const historicalLink = {effectiveAt:'desc'} as const;
const hidden = {listingStatus:'HIDDEN',operationStatus:'INACTIVE'};
const textFields = ['brand','model','trimName','color','category','fuel','transmission','engineSpec','fuelConsumption','drivetrain','condition',
  'pickupLocation','handoverRules','usageLimits'] as const;

function details(body:EditVehicleDto|CreateVehicleDto):Prisma.InputJsonObject {
  const fields:Record<string,string|number|string[]>={year:body.year,seats:body.seats};
  for(const field of textFields) {
    const value=body[field];
    if (value===undefined||value===null) continue;
    if (!value.trim()) throw new BadRequestException();
    fields[field]=value.trim();
  }
  if(body.features) fields.features=body.features.map(x=>x.trim()).filter(Boolean);
  return fields;
}
function identifierUpdate(body:EditVehicleDto|CreateVehicleDto) {
  try {return {plate:normalizePlate(body.plate),engineNo:body.engineNo?normalizeEngineNumber(body.engineNo):null};}
  catch {throw new BadRequestException();}
}
function currentPrice(raw:string) {
  try {return parseDailyPrice(raw).toString();} catch {throw new BadRequestException();}
}
function dateIsValid(e:{validFrom:Date|null;validUntil:Date|null}, now=new Date()) {
  return (!e.validFrom || e.validFrom<=now) && (!e.validUntil || e.validUntil>now);
}

@Injectable()
export class VehiclesService {
  constructor(
    private readonly db:PrismaService,
    private readonly access:VehicleAccess,
    private readonly audit:AuditService,
    private readonly transferContract:BranchTransferContractService,
    private readonly config:ConfigService,
    @Inject(VEHICLE_OBLIGATIONS) private readonly obligations:VehicleObligations,
  ) {}

  private async lock(tx:Prisma.TransactionClient,id:string) {
    await tx.$queryRaw`SELECT id FROM vehicle WHERE id=${id}::uuid FOR UPDATE`;
    const vehicle=await tx.vehicle.findUnique({where:{id}});
    if (!vehicle) throw new NotFoundException();
    return vehicle;
  }

  private checkVersion(vehicle:Vehicle,version:number) {
    if (vehicle.version!==version || vehicle.listingStatus==='ARCHIVED') throw new ConflictException();
  }

  private async providerWrite(tx:Prisma.TransactionClient,actor:Actor,vehicle:Vehicle,version:number,submit=false) {
    await this.access.providerScope(tx,actor,vehicle.providerId,vehicle.branchId,submit?'vehicle:create_or_submit':'vehicle:update_existing',true);
    this.checkVersion(vehicle,version);
  }

  private assertEditable(vehicle:Vehicle) {
    if (!editable.includes(vehicle.reviewStatus)) throw new ConflictException();
  }

  private async change(tx:Prisma.TransactionClient,vehicle:Vehicle,data:Prisma.VehicleUncheckedUpdateInput={}) {
    return tx.vehicle.update({where:{id:vehicle.id},data:{...data,version:{increment:1}}});
  }

  private async record(tx:Prisma.TransactionClient,actor:Actor,correlationId:string,vehicle:Vehicle,action:string,reason?:string, extra:Prisma.InputJsonObject={}) {
    const {reviewStatus,listingStatus,operationStatus,duplicateFlags,branchId,version}=vehicle;
    const projection={reviewStatus,listingStatus,operationStatus,duplicateFlags,branchId,version};
    await tx.vehicleEvent.create({data:{id:randomUUID(),vehicleId:vehicle.id,actorId:actor.accountId,version,action,
      reason:reason?.trim(),snapshot:{...projection,...extra}}});
    await this.audit.record(tx,{actorId:actor.accountId,correlationId,action:'VEHICLE_'+action,resourceType:'vehicle',
      resourceId:vehicle.id,detail:projection});
  }

  private async savePrice(tx:Prisma.TransactionClient,vehicle:Vehicle,actor:Actor,price:string) {
    await tx.vehiclePrice.create({data:{id:randomUUID(),vehicleId:vehicle.id,actorId:actor.accountId,
      version:vehicle.version,dailyPrice:currentPrice(price)}});
  }

  private async profile(tx:Prisma.TransactionClient,vehicle:Vehicle) {
    const [media,price]=await Promise.all([
      tx.vehicleMedia.findMany({where:{vehicleId:vehicle.id,removedAt:null},orderBy:[...mediaOrder],select:mediaSelect}),
      tx.vehiclePrice.findFirst({where:{vehicleId:vehicle.id},orderBy:{version:'desc'},select:{id:true,version:true,dailyPrice:true,effectiveAt:true}}),
    ]);
    return {...vehicle,media,price,depositVnd:null,depositStatus:'POLICY_NOT_CONFIGURED'};
  }

  async create(actor:Actor,body:CreateVehicleDto,correlationId:string) {
    let vin:string;
    try {vin=normalizeVin(body.vin);} catch {throw new BadRequestException();}
    const identifiers=identifierUpdate(body);
    const spec=details(body);
    try {
      return await this.db.$transaction(async tx=>{
        const scope=await this.access.providerScope(tx,actor,body.providerId,body.branchId??null,'vehicle:create_or_submit',true);
        const operator=await tx.vehicleOperatorRelationship.findFirst({where:{normalizedVin:vin,status:'ACTIVE',endedAt:null},
          select:{providerId:true}});
        if (operator&&operator.providerId!==body.providerId) return null;
        const vehicle=await tx.vehicle.create({data:{id:randomUUID(),providerId:body.providerId,...scope,vin,...identifiers,
          details:spec,createdById:actor.accountId,managerId:actor.accountId}});
        await this.savePrice(tx,vehicle,actor,body.dailyPrice);
        await this.record(tx,actor,correlationId,vehicle,'CREATED');
        return this.profile(tx,vehicle);
      }).then(async result=>{
        if (result) return result;
        await this.auditVinConflict(actor,correlationId);
        throw new ConflictException();
      });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      await this.auditVinConflict(actor,correlationId);
      throw new ConflictException();
    }
  }

  private auditVinConflict(actor:Actor,correlationId:string) {
    return this.audit.record(this.db,{actorId:actor.accountId,correlationId,action:'VEHICLE_VIN_CONFLICT',resourceType:'vehicle'});
  }

  async list(actor:Actor,providerId:string,filter?:string) {
    const scope=await this.access.branches(this.db,actor,providerId);
    const branchIds=scope.branches.map(b=>b.id);
    if (filter&&!branchIds.includes(filter)) throw new ForbiddenException();
    return this.db.vehicle.findMany({
      where:{providerId,branchId:scope.providerType==='C2C'?null:filter??{in:branchIds}},
      take:100,orderBy:{createdAt:'desc'},
      select:{id:true,branchId:true,details:true,reviewStatus:true,listingStatus:true,operationStatus:true,
        prices:{take:1,orderBy:{version:'desc'},select:{dailyPrice:true}}},
    });
  }

  options(actor:Actor,providerId:string) {return this.access.branches(this.db,actor,providerId);}

  async detail(actor:Actor,id:string,staff=false) {
    const vehicle=await this.db.vehicle.findUnique({where:{id}});
    if (!vehicle) throw new NotFoundException();
    if (!staff) await this.access.providerScope(this.db,actor,vehicle.providerId,vehicle.branchId,'vehicle:read');
    const [profile,history,prices,transfers]=await Promise.all([
      this.profile(this.db,vehicle),
      this.db.vehicleEvent.findMany({where:{vehicleId:id,...(staff?{}:{action:{not:'NOTE'}})},orderBy:{createdAt:'desc'},take:100,
        select:{id:true,action:true,reason:true,version:true,createdAt:true,actorId:true,...(staff?{snapshot:true}:{})}}),
      this.db.vehiclePrice.findMany({where:{vehicleId:id},orderBy:{version:'desc'},take:100,
        select:{id:true,version:true,dailyPrice:true,effectiveAt:true}}),
      this.db.branchTransferHistory.findMany({where:{vehicleRefId:id,...(vehicle.businessId?{businessId:vehicle.businessId}:{})},
        take:100,orderBy:{transferredAt:'desc'}}),
    ]);
    const context=!staff ? await this.access.branches(this.db,actor,vehicle.providerId) : null;
    let canManage=false;
    let canSubmit=false;
    if (!staff) {
      canManage=await this.capability(actor,vehicle,'vehicle:update_existing');
      canSubmit=await this.capability(actor,vehicle,'vehicle:create_or_submit');
    }
    const media=staff||canManage?profile.media:profile.media.filter(item=>item.kind==='PHOTO');
    return {...profile,media,history,prices,transfers,canManage,canSubmit,branches:context?.branches??[]};
  }

  private async capability(actor:Actor,vehicle:Vehicle,capability:'vehicle:update_existing'|'vehicle:create_or_submit') {
    try {await this.access.providerScope(this.db,actor,vehicle.providerId,vehicle.branchId,capability);return true;}
    catch(error) {if(error instanceof ForbiddenException) return false;throw error;}
  }

  async update(actor:Actor,id:string,body:EditVehicleDto,correlationId:string) {
    return this.db.$transaction(async tx=>{
      const vehicle=await this.lock(tx,id);
      await this.providerWrite(tx,actor,vehicle,body.version);
      this.assertEditable(vehicle);
      const next=await this.change(tx,vehicle,{...identifierUpdate(body),details:details(body),...hidden,reviewStatus:'DRAFT'});
      await this.record(tx,actor,correlationId,next,'UPDATED');
      return this.profile(tx,next);
    });
  }

  async price(actor:Actor,id:string,body:VehiclePriceDto,correlationId:string) {
    return this.db.$transaction(async tx=>{
      const vehicle=await this.lock(tx,id);
      await this.providerWrite(tx,actor,vehicle,body.version);
      this.assertEditable(vehicle);
      const next=await this.change(tx,vehicle);
      await this.savePrice(tx,next,actor,body.dailyPrice);
      await this.record(tx,actor,correlationId,next,'PRICE_SET',undefined,{dailyPrice:body.dailyPrice});
      return this.profile(tx,next);
    });
  }

  async upload(actor:Actor,id:string,body:VehicleMediaDto,file:UploadedVehicleFile|undefined,correlationId:string) {
    // Authorization precedes image decoding. Recheck under the row lock before committing.
    const profile=await this.db.vehicle.findUnique({where:{id}});
    if (!profile) throw new NotFoundException();
    await this.access.providerScope(this.db,actor,profile.providerId,profile.branchId,'vehicle:update_existing');
    const content=await normalizeVehicleFile(file);
    const sha256=createHash('sha256').update(content).digest('hex');
    const label=body.label.trim();
    if (label.length<2) throw new BadRequestException();
    return this.db.$transaction(async tx=>{
      const vehicle=await this.lock(tx,id);
      await this.providerWrite(tx,actor,vehicle,Number(body.version));
      this.assertEditable(vehicle);
      const rows=await tx.vehicleMedia.findMany({where:{vehicleId:id,kind:body.kind,removedAt:null},select:{position:true,sha256:true}});
      const maximum=body.kind==='PHOTO'?this.config.get<number>('VEHICLE_MAX_PHOTOS')??12:8;
      if (rows.length>=maximum||rows.some(row=>row.sha256===sha256)) throw new ConflictException();
      let evidenceId:string|null=null;
      const mediaId=randomUUID();
      if (body.kind==='DOCUMENT') {
        const legalOwnerName=body.ownerName?.trim();
        if (!legalOwnerName||legalOwnerName.length<2||!body.relationType||!body.documentKind) throw new BadRequestException();
        const validFrom=body.validFrom?new Date(body.validFrom):null;
        const validUntil=body.validUntil?new Date(body.validUntil):null;
        if (validFrom&&validUntil&&validUntil<=validFrom) throw new BadRequestException();
        evidenceId=randomUUID();
        await tx.vehicleOwnershipEvidence.create({data:{id:evidenceId,providerId:vehicle.providerId,vehicleRefId:id,
          normalizedVin:vehicle.vin,normalizedPlate:vehicle.plate,normalizedEngineNo:vehicle.engineNo,legalOwnerName,
          operatorType:vehicle.providerType,relationType:body.relationType,documentKind:body.documentKind,
          storageKey:'vehicle-media/'+mediaId,sha256,mimeType:'image/png',sizeBytes:content.length,validFrom,validUntil,
          verificationStatus:'PENDING',submittedBy:actor.accountId}});
      }
      const position=rows.reduce((max,row)=>Math.max(max,row.position),-1)+1;
      await tx.vehicleMedia.create({data:{id:mediaId,vehicleId:id,kind:body.kind,label,evidenceId,sha256,content,position,
        isCover:body.kind==='PHOTO'&&rows.length===0}});
      const next=await this.change(tx,vehicle,{reviewStatus:'DRAFT',...hidden});
      await this.record(tx,actor,correlationId,next,'MEDIA_UPLOADED',undefined,{mediaId,kind:body.kind});
      return this.profile(tx,next);
    });
  }

  async orderPhotos(actor:Actor,id:string,body:VehiclePhotoOrderDto,correlationId:string) {
    return this.db.$transaction(async tx=>{
      const vehicle=await this.lock(tx,id);
      await this.providerWrite(tx,actor,vehicle,body.version);
      this.assertEditable(vehicle);
      const rows=await tx.vehicleMedia.findMany({where:{vehicleId:id,kind:'PHOTO',removedAt:null},select:{id:true}});
      if (rows.length!==body.photoIds.length||!body.photoIds.includes(body.coverId)||rows.some(row=>!body.photoIds.includes(row.id))) {
        throw new BadRequestException();
      }
      await tx.vehicleMedia.updateMany({where:{vehicleId:id,kind:'PHOTO',isCover:true,removedAt:null},data:{isCover:false}});
      for(const [position,photoId] of body.photoIds.entries()) {
        await tx.vehicleMedia.update({where:{id:photoId},data:{position,isCover:photoId===body.coverId}});
      }
      const next=await this.change(tx,vehicle,{reviewStatus:'DRAFT',...hidden});
      await this.record(tx,actor,correlationId,next,'PHOTO_ORDER_UPDATED',undefined,{coverId:body.coverId});
      return this.profile(tx,next);
    });
  }

  async removeMedia(actor:Actor,id:string,mediaId:string,version:number,correlationId:string) {
    return this.db.$transaction(async tx=>{
      const vehicle=await this.lock(tx,id);
      await this.providerWrite(tx,actor,vehicle,version);
      this.assertEditable(vehicle);
      const media=await tx.vehicleMedia.findFirst({where:{id:mediaId,vehicleId:id,removedAt:null},select:{id:true,isCover:true}});
      if (!media) throw new NotFoundException();
      await tx.vehicleMedia.update({where:{id:media.id},data:{removedAt:new Date(),isCover:false}});
      if (media.isCover) {
        const another=await tx.vehicleMedia.findFirst({where:{vehicleId:id,kind:'PHOTO',removedAt:null},orderBy:[...mediaOrder],select:{id:true}});
        if (another) await tx.vehicleMedia.update({where:{id:another.id},data:{isCover:true}});
      }
      const next=await this.change(tx,vehicle,{reviewStatus:'DRAFT',...hidden});
      await this.record(tx,actor,correlationId,next,'MEDIA_REMOVED',undefined,{mediaId});
      return this.profile(tx,next);
    });
  }

  async bytes(actor:Actor,id:string,mediaId:string,staff=false) {
    const vehicle=await this.db.vehicle.findUnique({where:{id}});
    if (!vehicle) throw new NotFoundException();
    if (!staff) await this.access.providerScope(this.db,actor,vehicle.providerId,vehicle.branchId,'vehicle:read');
    const item=await this.db.vehicleMedia.findFirst({
      where:{id:mediaId,vehicleId:id,...(staff?{}:{removedAt:null})},select:{kind:true},
    });
    if (!item) throw new NotFoundException();
    if (!staff&&item.kind==='DOCUMENT') {
      await this.access.providerScope(this.db,actor,vehicle.providerId,vehicle.branchId,'vehicle:update_existing');
    }
    const accessible=await this.db.vehicleMedia.findFirst({
      where:{id:mediaId,vehicleId:id,...(staff?{}:{removedAt:null})},select:{content:true,kind:true},
    });
    if (!accessible) throw new NotFoundException();
    return accessible;
  }

  private async requiredMedia(tx:Prisma.TransactionClient,vehicleId:string) {
    const media=await tx.vehicleMedia.findMany({where:{vehicleId,removedAt:null},select:mediaSelect});
    const documents=media.flatMap(item=>item.evidence&&dateIsValid(item.evidence)?[item.evidence]:[]);
    if (!media.some(item=>item.kind==='PHOTO'&&item.isCover) || !documents.length) throw new ConflictException();
    return {media,documents};
  }

  private async duplicates(tx:Prisma.TransactionClient,vehicle:Vehicle) {
    const fields=[{plate:vehicle.plate},...(vehicle.engineNo?[{engineNo:vehicle.engineNo}]:[])];
    const matches=await tx.vehicle.findMany({where:{id:{not:vehicle.id},OR:fields},select:{id:true,vin:true,plate:true,engineNo:true},take:50});
    const legacy=await tx.vehicleOperatorRelationship.findMany({
      where:{status:'ACTIVE',endedAt:null,providerId:{not:vehicle.providerId},
        OR:[{normalizedPlate:vehicle.plate},...(vehicle.engineNo?[{normalizedEngineNo:vehicle.engineNo}]:[])]},
      select:{id:true,vehicleRefId:true,normalizedPlate:true,normalizedEngineNo:true,normalizedVin:true},take:50,
    });
    const flags=new Set<string>(matches.map(match=>assessVehicleIdentityMatch(vehicle,match)));
    for(const match of legacy) flags.add(assessVehicleIdentityMatch(vehicle,{
      vin:match.normalizedVin,plate:match.normalizedPlate,engineNo:match.normalizedEngineNo,
    }));
    flags.delete('NO_MATCH');
    const registration=await tx.vehicleOwnershipEvidence.findMany({
      where:{vehicleRefId:vehicle.id,documentKind:'REGISTRATION_CERT_REF',
        vehicleMedia:{is:{vehicleId:vehicle.id,removedAt:null}}},select:{sha256:true},
    });
    const sameDocument=registration.length?await tx.vehicleOwnershipEvidence.findMany({
      where:{vehicleRefId:{not:vehicle.id},documentKind:'REGISTRATION_CERT_REF',sha256:{in:registration.map(x=>x.sha256)}},
      select:{vehicleRefId:true,id:true},take:50,
    }):[];
    if (sameDocument.length) flags.add('DOCUMENT_MATCH_REVIEW');
    return {flags:[...flags],candidateIds:[...new Set([
      ...matches.map(x=>x.id),...legacy.map(x=>x.vehicleRefId??x.id),...sameDocument.map(x=>x.vehicleRefId??x.id),
    ])]};
  }

  async submit(actor:Actor,id:string,version:number,correlationId:string) {
    return this.db.$transaction(async tx=>{
      const vehicle=await this.lock(tx,id);
      await this.providerWrite(tx,actor,vehicle,version,true);
      const reviewStatus=vehicleReviewTransition(vehicle.reviewStatus,'SUBMIT');
      if (!reviewStatus) throw new ConflictException();
      const {media}=await this.requiredMedia(tx,id);
      const {flags,candidateIds}=await this.duplicates(tx,vehicle);
      const next=await this.change(tx,vehicle,{reviewStatus,duplicateFlags:flags,...hidden});
      await this.record(tx,actor,correlationId,next,'SUBMITTED',undefined,{
        submittedDetails:vehicle.details??{},vin:vehicle.vin,plate:vehicle.plate,engineNo:vehicle.engineNo,
        mediaIds:media.map(x=>x.id),candidateIds,
      });
      return this.profile(tx,next);
    });
  }

  async staffList(state?:string,duplicates=false) {
    return this.db.vehicle.findMany({
      where:{reviewStatus:state??{not:'DRAFT'},...(duplicates?{duplicateFlags:{isEmpty:false}}:{})},
      orderBy:{updatedAt:'desc'},take:100,
      select:{id:true,providerId:true,providerType:true,branchId:true,details:true,duplicateFlags:true,reviewStatus:true,listingStatus:true},
    });
  }

  async review(actor:Actor,id:string,body:VehicleReviewDto,correlationId:string) {
    const reason=body.reason.trim();
    if (reason.length<3) throw new BadRequestException();
    return this.db.$transaction(async tx=>{
      const vehicle=await this.lock(tx,id);
      await this.access.independentStaff(tx,actor,vehicle);
      this.checkVersion(vehicle,body.version);
      if (body.action==='NOTE') {
        if (vehicle.reviewStatus==='DRAFT') throw new ConflictException();
        const next=await this.change(tx,vehicle);
        await this.record(tx,actor,correlationId,next,'NOTE',reason);
        return this.profile(tx,next);
      }
      const status=vehicleReviewTransition(vehicle.reviewStatus,body.action);
      if (!status) throw new ConflictException();
      let checkedDuplicates:Prisma.InputJsonObject={};
      if (body.action==='APPROVE') {
        const {flags,candidateIds}=await this.duplicates(tx,vehicle);
        if ((vehicle.duplicateFlags.length||flags.length)&&!body.resolveDuplicates) throw new ConflictException();
        checkedDuplicates={duplicateReviewFlags:flags,candidateIds};
        const {documents}=await this.requiredMedia(tx,id);
        await tx.vehicleOwnershipEvidence.updateMany({
          where:{id:{in:documents.map(doc=>doc.id)},verificationStatus:{not:'APPROVED'}},
          data:{verificationStatus:'APPROVED',reviewerId:actor.accountId,decisionReason:reason,decidedAt:new Date()},
        });
      }
      const next=await this.change(tx,vehicle,{reviewStatus:status,...hidden,duplicateFlags:status==='APPROVED'?[]:vehicle.duplicateFlags});
      await this.record(tx,actor,correlationId,next,body.action,reason,{previousDuplicateFlags:vehicle.duplicateFlags,...checkedDuplicates});
      return this.profile(tx,next);
    });
  }

  async listing(actor:Actor,id:string,body:VehicleListingDto,correlationId:string) {
    try {
      return await this.db.$transaction(async tx=>{
        const vehicle=await this.lock(tx,id);
        await this.providerWrite(tx,actor,vehicle,body.version);
        this.assertEditable(vehicle);
        let state={listingStatus:'ARCHIVED',operationStatus:'INACTIVE'};
        if (body.action==='PAUSE') {
          if (vehicle.listingStatus!=='PUBLISHED') throw new ConflictException();
          state={listingStatus:'PAUSED',operationStatus:'INACTIVE'};
        }
        if (body.action==='PUBLISH') {
          if (vehicle.reviewStatus!=='APPROVED'||vehicle.duplicateFlags.length||vehicle.listingStatus==='PUBLISHED') throw new ConflictException();
          const {documents}=await this.requiredMedia(tx,id);
          const evidence=documents.find(doc=>doc.verificationStatus==='APPROVED');
          if (!evidence) throw new ConflictException();
          const operator=await tx.vehicleOperatorRelationship.findFirst({where:{status:'ACTIVE',endedAt:null,
            OR:[{vehicleRefId:id},{normalizedVin:vehicle.vin}]},orderBy:historicalLink});
          if (operator && (operator.providerId!==vehicle.providerId||(operator.vehicleRefId&&operator.vehicleRefId!==id))) throw new ConflictException();
          if (operator && operator.evidenceId!==evidence.id) {
            await tx.vehicleOperatorRelationship.update({where:{id:operator.id},data:{status:'ENDED',endedAt:new Date()}});
          } else if (operator) {
            await tx.vehicleOperatorRelationship.update({where:{id:operator.id},data:{businessBranchId:vehicle.branchId,vehicleRefId:id}});
          }
          if (!operator || operator.evidenceId!==evidence.id) await tx.vehicleOperatorRelationship.create({data:{
            id:randomUUID(),providerId:vehicle.providerId,businessBranchId:vehicle.branchId,vehicleRefId:id,
            normalizedVin:vehicle.vin,normalizedPlate:vehicle.plate,normalizedEngineNo:vehicle.engineNo,
            relationType:evidence.relationType,evidenceId:evidence.id,status:'ACTIVE',
          }});
          state={listingStatus:'PUBLISHED',operationStatus:'READY'};
        }
        const next=await this.change(tx,vehicle,state);
        await this.record(tx,actor,correlationId,next,body.action);
        return this.profile(tx,next);
      });
    } catch(error) {
      if (isUniqueViolation(error)) throw new ConflictException();
      throw error;
    }
  }

  async publicVehicle(id:string) {
    const vehicle=await this.db.vehicle.findFirst({where:{id,listingStatus:'PUBLISHED',reviewStatus:'APPROVED',operationStatus:'READY'},
      include:{provider:{include:{c2cHost:true,business:true,ownerAccount:{select:{status:true}}}},branch:true}});
    if (!vehicle || vehicle.provider.status!=='APPROVED' || vehicle.provider.ownerAccount.status!=='ACTIVE' ||
        (vehicle.providerType==='C2C' && vehicle.provider.c2cHost?.verificationStatus!=='APPROVED') ||
        (vehicle.providerType==='B2C' && (vehicle.provider.business?.verificationStatus!=='APPROVED'||vehicle.branch?.status!=='ACTIVE'))) {
      throw new NotFoundException();
    }
    const operator=await this.db.vehicleOperatorRelationship.findFirst({where:{vehicleRefId:id,providerId:vehicle.providerId,status:'ACTIVE',endedAt:null},
      select:{evidence:{select:{verificationStatus:true,validFrom:true,validUntil:true}}}});
    if (!operator||operator.evidence.verificationStatus!=='APPROVED'||!dateIsValid(operator.evidence)) throw new NotFoundException();
    const [price,cover]=await Promise.all([
      this.db.vehiclePrice.findFirst({where:{vehicleId:id},orderBy:{version:'desc'},select:{id:true,dailyPrice:true,effectiveAt:true}}),
      this.db.vehicleMedia.findFirst({where:{vehicleId:id,isCover:true,kind:'PHOTO',removedAt:null},select:{id:true}}),
    ]);
    return {id,details:vehicle.details,price,coverId:cover?.id??null,depositVnd:null,depositStatus:'POLICY_NOT_CONFIGURED'};
  }

  async publicCover(id:string) {
    const record=await this.publicVehicle(id);
    if (!record.coverId) throw new NotFoundException();
    const media=await this.db.vehicleMedia.findFirst({where:{id:record.coverId,vehicleId:id,kind:'PHOTO',removedAt:null,isCover:true},select:{content:true}});
    if (!media) throw new NotFoundException();
    return media.content;
  }

  async transfer(actor:Actor,id:string,body:VehicleTransferDto,correlationId:string) {
    return this.db.$transaction(async tx=>{
      const vehicle=await this.lock(tx,id);
      if (!vehicle.businessId||!vehicle.branchId||vehicle.branchId===body.toBranchId||body.reason.trim().length<3) throw new BadRequestException();
      await this.access.providerScope(tx,actor,vehicle.providerId,vehicle.branchId,'vehicle:transfer_branch',true);
      await this.access.providerScope(tx,actor,vehicle.providerId,body.toBranchId,'vehicle:transfer_branch',true);
      this.checkVersion(vehicle,body.version);
      this.assertEditable(vehicle);
      if (!transferCanProceed(await this.obligations.resolve(tx,id))) throw new ConflictException();
      const history=await this.transferContract.recordTransfer(tx,actor,{
        businessId:vehicle.businessId,vehicleRefId:id,fromBranchId:vehicle.branchId,toBranchId:body.toBranchId,
        reason:body.reason,hasActiveCustomerCommitment:false,
      },correlationId);
      await tx.vehicleOperatorRelationship.updateMany({where:{vehicleRefId:id,status:'ACTIVE',endedAt:null},
        data:{businessBranchId:body.toBranchId}});
      const next=await this.change(tx,vehicle,{branchId:body.toBranchId});
      await this.record(tx,actor,correlationId,next,'BRANCH_TRANSFER',body.reason,{transferId:history.id,fromBranchId:vehicle.branchId});
      return this.profile(tx,next);
    });
  }
}
