import {
  BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, ServiceUnavailableException,
} from '@nestjs/common';
import {Prisma,type Booking} from '@prisma/client';
import {randomUUID} from 'node:crypto';
import {BUSINESS_POSITIONS,canPositionPerform} from '@bonbon/shared';
import type {Actor} from '../auth/access.guard';
import {lockAccount} from '../database/account-lock';
import {PrismaService} from '../database/prisma.module';
import {PricingSnapshotService} from '../pricing/pricing.module';
import {RolesService} from '../roles/roles.module';
import {rentalWindow,type RentalWindow} from '../search/availability';
import {SearchService} from '../search/search.service';
import {RentalPoliciesService} from '../rental-policies/rental-policies.service';
import {hasCurrentDriverDocuments} from '../users/identity-document-policy';
import {VehicleAccess} from '../vehicles/vehicle-access';
import {BookingClock,bookingTime,lockBookingVehicle} from './booking-clock';
import {BookingLedger} from './booking-ledger';
import {bookingTransition,type BookingDecision} from './booking-state';
import type {BookingListDto,CreateBookingDto} from './booking.dto';

type View='customer'|'provider'|'staff';
const positions=BUSINESS_POSITIONS.filter(position=>canPositionPerform(position,'booking:process'));
const bookingOrder=[{createdAt:'desc'},{id:'desc'}] as const;

class ScheduleConflict extends ConflictException {}

function windowFor(startDate:string,endDate:string) {
  try {return rentalWindow(startDate,endDate);}
  catch {throw new BadRequestException();}
}

function isScheduleConstraint(error:unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError &&
    (error.message.includes('booking_reservation_no_overlap') ||
     JSON.stringify(error.meta??{}).includes('23P01'));
}

function audience(view:View) {
  return view==='staff'?undefined:view==='customer'?{in:['BOTH']}:{in:['BOTH','PROVIDER']};
}

@Injectable()
export class BookingsService {
  private readonly log=new Logger(BookingsService.name);

  constructor(
    private readonly db:PrismaService,private readonly pricing:PricingSnapshotService,
    private readonly search:SearchService,private readonly policies:RentalPoliciesService,
    private readonly access:VehicleAccess,private readonly roles:RolesService,
    private readonly clock:BookingClock,private readonly ledger:BookingLedger,
  ) {}

  private async customerEligible(tx:Prisma.TransactionClient,accountId:string,now:Date) {
    const account=await tx.account.findUnique({where:{id:accountId},select:{
      status:true,rentalRestrictedAt:true,contacts:{where:{verifiedAt:{not:null}},select:{id:true},take:1},
      documentReviews:{orderBy:{version:'desc'},distinct:['kind'],select:{
        kind:true,version:true,status:true,validUntil:true,reviewerId:true,decidedAt:true,
      }},
    }});
    if (!account||account.status!=='ACTIVE'||account.rentalRestrictedAt||!account.contacts.length) return false;
    const reviews=account.documentReviews as Parameters<typeof hasCurrentDriverDocuments>[0];
    if (!hasCurrentDriverDocuments(reviews,now)) return false;
    // A later revocation of the reviewer role does not invalidate a decision made while authorized.
    const grants=await tx.roleGrant.findMany({where:{
      accountId:{in:account.documentReviews.flatMap(row=>row.reviewerId?[row.reviewerId]:[])},
      role:'STAFF',scopeId:null,branchId:null,profile:null,
    }});
    return account.documentReviews.every(row=>row.decidedAt&&row.reviewerId&&grants.some(grant=>
      grant.accountId===row.reviewerId&&grant.effectiveAt<=row.decidedAt!&&
      (!grant.expiresAt||grant.expiresAt>row.decidedAt!)&&(!grant.revokedAt||grant.revokedAt>row.decidedAt!),
    ));
  }

  async eligibility(actor:Actor) {
    return {eligible:await this.customerEligible(this.db,actor.accountId,(await bookingTime(this.db)).now)};
  }

  private async checkSchedule(tx:Prisma.TransactionClient,vehicleId:string,window:RentalWindow) {
    const [result]=await tx.$queryRaw<{busy:boolean}[]>`
      SELECT EXISTS (
        SELECT 1 FROM booking_reservation WHERE vehicle_id=${vehicleId}::uuid AND released_at IS NULL
        AND tstzrange(start_at,end_at,'[)') && tstzrange(${window.start}::timestamptz,${window.end}::timestamptz,'[)')
      ) AS busy
    `;
    if (result.busy) throw new ScheduleConflict();
  }

  async create(actor:Actor,body:CreateBookingDto,correlationId:string) {
    const window=windowFor(body.startDate,body.endDate);
    const booking=await this.db.$transaction(async tx=>{
      await lockBookingVehicle(tx,body.vehicleId);
      await lockAccount(tx,actor.accountId);
      const existing=await tx.booking.findUnique({
        where:{customerId_requestKey:{customerId:actor.accountId,requestKey:body.requestKey}},
        include:{price:true,policies:{select:{policyVersionId:true}}},
      });
      if (existing) {
        if (existing.vehicleId!==body.vehicleId||+existing.startAt!==+window.start||+existing.endAt!==+window.end||
          existing.price?.priceVersionId!==body.priceVersionId||
          !this.samePolicies(body.policyVersionIds,existing.policies.map(row=>row.policyVersionId))) throw new ConflictException();
        return existing;
      }
      const time=await bookingTime(tx);
      if (window.start<time.dayStart) throw new BadRequestException();
      if (!await this.customerEligible(tx,actor.accountId,time.now)) throw new ForbiddenException();
      const vehicle=await tx.vehicle.findUniqueOrThrow({where:{id:body.vehicleId},include:{provider:{select:{ownerAccountId:true}}}});
      if (vehicle.provider.ownerAccountId===actor.accountId) throw new ForbiddenException();
      await this.clock.reconcileLocked(tx,body.vehicleId,correlationId,window);
      await this.checkSchedule(tx,body.vehicleId,window);
      const snapshot=await this.pricing.capture(tx,body);
      if (!snapshot.policies.length||snapshot.priceVersionId!==body.priceVersionId||
        !this.samePolicies(body.policyVersionIds,snapshot.policies.map(row=>row.policyVersionId))) throw new ConflictException();
      const id=randomUUID();
      const booked=await tx.booking.create({data:{
        id,code:'BB-'+id.replaceAll('-','').toUpperCase(),requestKey:body.requestKey,customerId:actor.accountId,
        vehicleId:body.vehicleId,providerId:vehicle.providerId,businessId:vehicle.businessId,branchId:vehicle.branchId,
        startAt:window.start,endAt:window.end,pickupLocation:snapshot.pickupLocation,vehicleLabel:snapshot.vehicleLabel,
        price:{create:{
          priceVersionId:snapshot.priceVersionId,priceVersion:snapshot.priceVersion,priceEffectiveAt:snapshot.priceEffectiveAt,
          snapshotAt:snapshot.quoteCreatedAt,dailyPrice:snapshot.dailyPrice,rentalDays:snapshot.numberOfDays,
          rentAmount:snapshot.subtotal,currency:snapshot.currency,
          ...(snapshot.deposit?{depositAmount:snapshot.deposit.amount,depositPolicyVersionId:snapshot.deposit.policyVersionId}:{}),
        }},
        policies:{create:snapshot.policies.map(policy=>({...policy,effectiveAt:policy.effectiveAt!}))},
      }});
      await this.ledger.record(tx,booked,'REQUESTED',correlationId,{actorId:actor.accountId});
      return booked;
    });
    return this.detail(actor,booking.id,'customer',correlationId);
  }

  private samePolicies(given:string[],captured:string[]) {
    const ids=new Set(captured);
    return ids.size===given.length&&given.every(id=>ids.has(id));
  }

  private providerScope(accountId:string,now:Date):Prisma.BookingWhereInput {
    return {OR:[
      {businessId:null,provider:{type:'C2C',c2cHost:{accountId}}},
      {business:{employees:{some:{accountId,isOwner:true,status:'ACTIVE',revokedAt:null}}}},
      {branch:{assignments:{some:{
        employee:{accountId,status:'ACTIVE',revokedAt:null},position:{in:positions},status:'ACTIVE',
        revokedAt:null,effectiveAt:{lte:now},OR:[{expiresAt:null},{expiresAt:{gt:now}}],
      }}}},
    ]};
  }

  private async scope(actor:Actor,view:View):Promise<Prisma.BookingWhereInput> {
    if (view==='customer') return {customerId:actor.accountId};
    if (view==='provider') return this.providerScope(actor.accountId,(await bookingTime(this.db)).now);
    const roles=await this.roles.globalRoles(actor.accountId);
    if (!roles.includes('STAFF')&&!roles.includes('ADMIN')) throw new ForbiddenException();
    return {};
  }

  private summary(booking:Booking&{price:{depositAmount:Prisma.Decimal|null}|null}) {
    const {id,code,startAt,endAt,status,clockStatus,approvedAt,paymentExpiresAt,createdAt,vehicleLabel,vehicleId,pickupLocation}=booking;
    return {id,code,startAt,endAt,status,clockStatus,approvedAt,paymentExpiresAt,createdAt,vehicleLabel,vehicleId,pickupLocation,
      depositStatus:booking.price?.depositAmount==null?'OWNER_APPROVAL_REQUIRED':'APPROVED'};
  }

  async list(actor:Actor,view:View,query:BookingListDto) {
    const scope=await this.scope(actor,view);
    const where:Prisma.BookingWhereInput={AND:[scope,{status:query.status,code:query.code}]};
    const limit=query.limit??20;
    if (query.before&&!await this.db.booking.findFirst({where:{AND:[where,{id:query.before}]},select:{id:true}})) throw new NotFoundException();
    const rows=await this.db.booking.findMany({where,orderBy:[...bookingOrder],take:limit+1,
      ...(query.before?{cursor:{id:query.before},skip:1}:{}),
      include:{price:{select:{rentAmount:true,currency:true,depositAmount:true}},events:{
        where:{audience:audience(view)},take:1,orderBy:[{createdAt:'desc'},{id:'desc'}],
        select:{action:true,createdAt:true},
      }},
    });
    const items=rows.slice(0,limit).map(booking=>({...this.summary(booking),price:booking.price,notice:booking.events[0]??null}));
    return {items,next:rows.length>limit?items.at(-1)?.id:null};
  }

  async detail(actor:Actor,id:string,view:View,correlationId:string) {
    const scope=await this.scope(actor,view);
    const booking=await this.db.booking.findFirst({where:{AND:[scope,{id}]}});
    if (!booking) throw new NotFoundException();
    if (booking.status==='APPROVED_AWAITING_PAYMENT'&&
      (booking.clockStatus==='PENDING_COMMIT_TIMESTAMP'||(booking.paymentExpiresAt&&booking.paymentExpiresAt<=(await bookingTime(this.db)).now))) {
      await this.clock.reconcile(booking.vehicleId,correlationId).catch(()=>this.log.error('Read-time hold reconciliation failed'));
    }
    const fresh=await this.db.booking.findFirst({where:{AND:[await this.scope(actor,view),{id}]},include:{
      price:true,policies:{orderBy:{category:'asc'}},reservation:{select:{createdAt:true,releasedAt:true}},
      events:{where:{audience:audience(view)},orderBy:[{createdAt:'desc'},{id:'desc'}],take:100,select:{
        id:true,action:true,fromStatus:true,toStatus:true,reason:true,createdAt:true,
        ...(view==='staff'?{actorId:true,correlationId:true}:{}),
      }},
    }});
    if (!fresh) throw new NotFoundException();
    return {...this.summary(fresh),price:fresh.price,policies:fresh.policies,history:fresh.events,reservation:fresh.reservation,
      ...(view==='staff'?{customerId:fresh.customerId,providerId:fresh.providerId,branchId:fresh.branchId}:{}),
      serverNow:(await bookingTime(this.db)).now};
  }

  async decide(actor:Actor,id:string,action:BookingDecision,correlationId:string,reason?:string) {
    const view=action==='CANCEL'?'customer':'provider';
    const seed=await this.db.booking.findFirst({where:{AND:[await this.scope(actor,view),{id}]}});
    if (!seed) throw new NotFoundException();
    if (action==='REJECT'&&(!reason||reason.trim().length<3)) throw new BadRequestException();
    try {
      await this.db.$transaction(async tx=>{
        await lockBookingVehicle(tx,seed.vehicleId);
        await tx.$queryRaw`SELECT id FROM booking WHERE id=${id}::uuid FOR UPDATE`;
        const booking=await tx.booking.findUniqueOrThrow({where:{id}});
        const target=bookingTransition(booking.status,action);
        if (action!=='CANCEL') await this.authorizeProvider(tx,actor,booking);
        if (!target) throw new ConflictException();
        if (action==='APPROVE') {
          await this.approval(tx,actor,booking,correlationId);
          // Store explicit authoritative business timestamps atomically within the approval transaction.
          // Does not depend on pg_xact_commit_timestamp / xmin surviving vacuum freeze or logical restore.
          const updated=await tx.$executeRaw`
            WITH instant AS MATERIALIZED (SELECT clock_timestamp() AS at)
            UPDATE booking SET
              status='APPROVED_AWAITING_PAYMENT',
              clock_status='READY',
              approved_at=instant.at,
              payment_expires_at=instant.at+interval '30 minutes',
              clock_checked_at=instant.at,
              updated_at=instant.at
            FROM instant
            WHERE id=${id}::uuid AND status='REQUESTED'
          `;
          if (updated!==1) throw new ConflictException();
          const changed=await tx.booking.findUniqueOrThrow({where:{id}});
          await this.ledger.record(tx,changed,'APPROVE',correlationId,{
            actorId:actor.accountId,fromStatus:booking.status,
          });
          await this.ledger.record(tx,changed,'PAYMENT_WINDOW_READY',correlationId,{
            actorId:actor.accountId,fromStatus:changed.status,
          });
        } else {
          const changed=await tx.booking.update({where:{id},data:{status:target}});
          await this.ledger.record(tx,changed,action,correlationId,{
            actorId:actor.accountId,fromStatus:booking.status,reason:reason?.trim(),
          });
        }
      });
    } catch (error) {
      if (action==='APPROVE'&&(error instanceof ScheduleConflict||isScheduleConstraint(error))) {
        await this.db.$transaction(async tx=>{
          await lockBookingVehicle(tx,seed.vehicleId);
          const current=await tx.booking.findUniqueOrThrow({where:{id}});
          await this.authorizeProvider(tx,actor,current);
          await this.ledger.record(tx,current,'SCHEDULE_CONFLICT',correlationId,{
            actorId:actor.accountId,fromStatus:current.status,audience:'PROVIDER',
          });
        });
        throw new ConflictException();
      }
      throw error;
    }
    return this.detail(actor,id,view,correlationId);
  }

  private async authorizeProvider(tx:Prisma.TransactionClient,actor:Actor,booking:Booking) {
    if (actor.accountId===booking.customerId) throw new ForbiddenException();
    const vehicle=await tx.vehicle.findUniqueOrThrow({where:{id:booking.vehicleId}});
    if (vehicle.providerId!==booking.providerId||vehicle.branchId!==booking.branchId) throw new ForbiddenException();
    await this.access.providerScope(tx,actor,booking.providerId,booking.branchId,'booking:process',true);
  }

  private async approval(tx:Prisma.TransactionClient,actor:Actor,booking:Booking,correlationId:string) {
    await lockAccount(tx,booking.customerId);
    const {now,dayStart}=await bookingTime(tx);
    if (booking.startAt<dayStart) throw new ConflictException();
    if (!await this.customerEligible(tx,booking.customerId,now)) throw new ForbiddenException();
    const listing=await this.search.priceSource(booking.vehicleId,tx);
    if (!(await this.policies.applicable(tx,booking.vehicleId,listing.providerId,now)).length) throw new ConflictException();
    const window={start:booking.startAt,end:booking.endAt};
    await this.clock.reconcileLocked(tx,booking.vehicleId,correlationId,window);
    await this.checkSchedule(tx,booking.vehicleId,window);
    await tx.bookingApprovalMarker.create({data:{bookingId:booking.id,actorId:actor.accountId}});
    await tx.bookingReservation.create({data:{
      bookingId:booking.id,vehicleId:booking.vehicleId,startAt:window.start,endAt:window.end,
    }});
  }
}
