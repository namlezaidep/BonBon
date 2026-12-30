const {test, beforeEach, afterEach} = require('node:test');
const assert = require('node:assert/strict');
const {randomUUID, randomBytes} = require('node:crypto');
const {existsSync} = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../../..');
if (existsSync(path.join(root, '.env'))) process.loadEnvFile(path.join(root, '.env'));
if (
  process.env.BONBON_SYNTHETIC_ONLY !== 'true' ||
  process.env.BONBON_RUN_INTEGRATION !== 'true' ||
  new URL(process.env.DATABASE_URL || 'postgresql://none/invalid').pathname !== '/bonbon_test'
) {
  throw Error('Explicit isolated bonbon_test required');
}
const inboxKey = randomBytes(32).toString('hex');
process.env.BONBON_MOCK_INBOX_KEY = inboxKey;
process.env.BONBON_SYNTHETIC_ROLE_GRANTS = 'true';
require('reflect-metadata');
const {Test} = require('@nestjs/testing');
const request = require('supertest');
const sharp = require('sharp');
const {AppModule} = require('../dist/app.module');
const {configureApp} = require('../dist/bootstrap');
const {PrismaService} = require('../dist/database/prisma.module');
const {BranchTransferContractService} = require('../dist/providers/ownership/ownership.service');
const {VEHICLE_OBLIGATIONS} = require('../dist/vehicles/vehicle-obligations');
const {RENTAL_SCHEDULE} = require('../dist/search/availability');
const {BookingSchedule} = require('../dist/bookings/booking-schedule.module');
const {BookingClock} = require('../dist/bookings/booking-clock');
const {BookingLedger} = require('../dist/bookings/booking-ledger');

let app, db, transferContract;
let realSchedule;
const useRealSchedule = new Set();
const syntheticObligations = new Map();
const syntheticSchedules = new Map();
const password = 'Synthetic provider password 9912';
const sha = () => randomBytes(32).toString('hex');
const email = (prefix = 'prov') => `${prefix}-${randomUUID()}@example.invalid`;
const bearer = (token) => ({Authorization: 'Bearer ' + token});

const post = (route, body = {}, headers = {}) =>
  request(app.getHttpServer()).post('/api/v1/' + route).set(headers).send(body);
const patch = (route, body = {}, headers = {}) =>
  request(app.getHttpServer()).patch('/api/v1/' + route).set(headers).send(body);
const put = (route, body = {}, headers = {}) =>
  request(app.getHttpServer()).put('/api/v1/' + route).set(headers).send(body);
const remove = (route, body = {}, headers = {}) =>
  request(app.getHttpServer()).delete('/api/v1/' + route).set(headers).send(body);
const get = (route, headers = {}) =>
  request(app.getHttpServer()).get('/api/v1/' + route).set(headers);

async function createUser(prefix = 'u', roles = []) {
  const contact = email(prefix);
  assert.equal((await post('auth/register', {contact, password})).status, 202);
  const inbox = await post('auth/mock-inbox', {contact, purpose: 'VERIFY'}, {'X-BonBon-Mock-Key': inboxKey});
  assert.equal(inbox.status, 200);
  assert.equal((await post('auth/verify', {contact, code: inbox.body.code, password})).status, 204);
  const login = await post('auth/login', {contact, password});
  assert.equal(login.status, 200);
  const me = await get('me', bearer(login.body.accessToken));
  assert.equal(me.status, 200);
  const accountId = me.body.id;

  for (const role of roles) {
    await db.roleGrant.create({
      data: {
        id: randomUUID(),
        accountId,
        role,
        effectiveAt: new Date(Date.now() - 1000),
      },
    });
  }

  return {accountId, contact, token: login.body.accessToken};
}

function docPayload(kind, label) {
  return {
    kind,
    displayLabel: label,
    storageKey: `synthetic/${randomUUID()}/${kind.toLowerCase()}.pdf`,
    sha256: sha(),
    mimeType: 'application/pdf',
    sizeBytes: 12345,
  };
}

async function confirmHostFixture(providerId, reviewerId) {
  const host = await db.c2CHost.update({
    where:{providerId},data:{registrationStatus:'APPROVED',verificationStatus:'APPROVED'},
  });
  await db.provider.update({where:{id:providerId},data:{status:'APPROVED'}});
  return db.hostVerification.create({data:{
    id:randomUUID(),hostId:host.id,version:1,status:'APPROVED',reviewerId,decidedAt:new Date(),
    expiresAt:new Date(Date.now()+86400_000),
  }});
}

beforeEach(async () => {
  const fixture = await Test.createTestingModule({imports: [AppModule]})
    .overrideProvider(VEHICLE_OBLIGATIONS)
    .useValue({resolve: async (_tx,id) => syntheticObligations.get(id) ?? 'UNKNOWN'})
    .overrideProvider(RENTAL_SCHEDULE)
    .useValue({read: async (ids,range) => ids.every(id=>useRealSchedule.has(id))?realSchedule.read(ids,range):({
      complete: ids.every(id => syntheticSchedules.has(id)),
      records: ids.flatMap(id => syntheticSchedules.get(id) ?? []),
    })})
    .compile();
  app = fixture.createNestApplication();
  configureApp(app, 'http://localhost:4101');
  await app.init();
  db = app.get(PrismaService);
  transferContract = app.get(BranchTransferContractService);
  realSchedule = app.get(BookingSchedule);
});

test('Booking uses immutable snapshots and PostgreSQL serializes holds, commit-time expiry and recovery',async()=>{
  const host=await createUser('booking-host');
  const staff=await createUser('booking-kyc',['STAFF']);
  const first=await createUser('booking-first');
  const second=await createUser('booking-second');
  const unverified=await createUser('booking-cutoff');
  const owner=bearer(host.token);
  const reviewer=bearer(staff.token);
  const auth=(user)=>bearer(user.token);
  const registered=await post('hosts/register',{legalFullName:'Booking fixture'},owner);
  assert.equal(registered.status,201);
  const providerId=registered.body.providerId;
  await confirmHostFixture(providerId,staff.accountId);
  const id=randomUUID();
  const evidenceId=randomUUID();
  const vin='SYN'+randomBytes(7).toString('hex').toUpperCase();
  const raw=await sharp({create:{width:4,height:4,channels:3,background:'navy'}}).png().toBuffer();
  await db.$transaction(async tx=>{
    await tx.vehicle.create({data:{
      id,providerId,providerType:'C2C',vin,plate:'51A12346',createdById:host.accountId,managerId:host.accountId,
      details:{brand:'BonBon',model:'Booking fixture',year:2026,color:'Xanh',category:'Sedan',seats:5,
        transmission:'AT',fuel:'Điện',pickupLocation:'Điểm nhận giả lập'},
      reviewStatus:'APPROVED',listingStatus:'PUBLISHED',operationStatus:'READY',
    }});
    await tx.vehicleOwnershipEvidence.create({data:{
      id:evidenceId,providerId,vehicleRefId:id,normalizedVin:vin,legalOwnerName:'Fixture',
      operatorType:'C2C',relationType:'SOLE_OWNER',documentKind:'REGISTRATION_CERT_REF',storageKey:'fixture/'+evidenceId,
      sha256:sha(),mimeType:'image/png',sizeBytes:raw.length,verificationStatus:'APPROVED',submittedBy:host.accountId,
    }});
    await tx.vehicleOperatorRelationship.create({data:{
      id:randomUUID(),providerId,vehicleRefId:id,normalizedVin:vin,evidenceId,relationType:'SOLE_OWNER',status:'ACTIVE',
    }});
    await tx.vehiclePrice.create({data:{id:randomUUID(),vehicleId:id,actorId:host.accountId,version:1,dailyPrice:'450000'}});
    await tx.vehicleMedia.create({data:{id:randomUUID(),vehicleId:id,kind:'PHOTO',label:'Fixture',sha256:sha(),content:raw,isCover:true}});
  });
  useRealSchedule.add(id);
  const addReview=async(user,kind)=>db.identityDocumentReview.create({data:{
    id:randomUUID(),accountId:user.accountId,version:1,kind,status:'APPROVED',reviewerId:staff.accountId,
    reason:'Synthetic KYC evidence',decidedAt:new Date(),validUntil:new Date(Date.now()+86400_000),
  }});
  await addReview(first,'CCCD');await addReview(first,'GPLX');
  await addReview(second,'CCCD');await addReview(second,'GPLX');
  assert.equal((await get('bookings/eligibility',auth(first))).body.eligible,true);
  assert.equal((await get('bookings/eligibility',auth(unverified))).body.eligible,false);
  const getQuote=(day1,day2)=>post('pricing/quote',{vehicleId:id,startDate:day1,endDate:day2});
  const data=(quote)=>({
    vehicleId:id,startDate:quote.startDate,endDate:quote.endDate,requestKey:randomUUID(),priceVersionId:quote.priceVersionId,
    policyVersionIds:quote.policies.map(row=>row.policyVersionId),
  });
  const period=['2030-05-10','2030-05-12'];
  const noPolicy=await getQuote(...period);
  assert.deepEqual(noPolicy.body.policies,[]);
  assert.equal((await post('bookings',{...data(noPolicy.body),policyVersionIds:[randomUUID()]},auth(first))).status,409);
  assert.equal(await db.booking.count({where:{vehicleId:id}}),0);
  const draft=await post('vehicles/'+id+'/policies',{
    category:'RETURN',content:'Trao đổi với nhà cung cấp về điểm trả xe trước khi nhận xe.',
  },owner);
  assert.equal(draft.status,201);
  assert.equal((await post('policies/'+draft.body.id+'/submit',{version:1},owner)).status,201);
  assert.equal((await post('staff/rental-policies/'+draft.body.id+'/review',{
    version:1,action:'APPROVE',reason:'Synthetic approved operation clause',
  },reviewer)).status,201);

  const priced=(await getQuote(...period)).body;
  const candidate=data(priced);
  assert.equal((await post('bookings',candidate,auth(unverified))).status,403);
  await addReview(unverified,'CCCD');
  assert.equal((await post('bookings',candidate,auth(unverified))).status,403);
  await db.account.update({where:{id:first.accountId},data:{rentalRestrictedAt:new Date()}});
  assert.equal((await post('bookings',candidate,auth(first))).status,403);
  await db.account.update({where:{id:first.accountId},data:{rentalRestrictedAt:null}});
  assert.equal((await post('bookings',{...candidate,customerId:second.accountId},auth(first))).status,400);
  assert.equal((await post('bookings',{...candidate,endDate:period[0]},auth(first))).status,400);

  const a=await post('bookings',candidate,auth(first));
  const b=await post('bookings',data(priced),auth(second));
  const partial=await post('bookings',data((await getQuote('2030-05-11','2030-05-13')).body),auth(second));
  assert.equal(a.status,201,JSON.stringify(a.body));
  assert.equal(b.status,201);
  assert.equal(partial.status,201);
  assert.equal(a.body.status,'REQUESTED');
  assert.equal(a.body.price.rentAmount,'900000');
  assert.equal(a.body.price.depositAmount,null);
  assert.equal(a.body.policies.length,1);
  assert.equal((await post('bookings',candidate,auth(first))).body.id,a.body.id);
  assert.equal(await db.bookingReservation.count({where:{vehicleId:id}}),0);
  assert.equal((await get('bookings/'+a.body.id,auth(second))).status,404);
  assert.equal((await get('provider/bookings/'+a.body.id,auth(unverified))).status,404);
  assert.equal((await get('staff/bookings/'+a.body.id,auth(first))).status,403);
  assert.equal((await post('internal/bookings/expire',{},auth(first))).status,404);

  const price=await put('vehicles/'+id+'/pricing',{version:1,dailyPrice:'510000'},owner);
  assert.equal(price.status,200);
  assert.equal((await get('bookings/'+a.body.id,auth(first))).body.price.rentAmount,'900000');
  const action=(booking,operation,headers=owner,body={})=>post('provider/bookings/'+booking+'/'+operation,body,headers);
  assert.equal((await action(a.body.id,'approve',auth(first))).status,404);
  const scopeDashboard=await get('provider/bookings?status=REQUESTED',owner);
  assert.equal(scopeDashboard.body.items.filter(item=>item.vehicleId===id).length,3);
  await db.vehicle.update({where:{id},data:{listingStatus:'PAUSED',operationStatus:'INACTIVE'}});
  assert.equal((await action(a.body.id,'approve')).status,404);
  await db.vehicle.update({where:{id},data:{listingStatus:'PUBLISHED',operationStatus:'READY'}});
  const racing=await Promise.all([action(a.body.id,'approve'),action(b.body.id,'approve')]);
  assert.deepEqual(racing.map(res=>res.status).sort(),[201,409],JSON.stringify(racing.map(res=>res.body)));
  const winner=racing.find(res=>res.status===201).body;
  assert.equal(winner.status,'APPROVED_AWAITING_PAYMENT');
  assert.equal(winner.clockStatus,'READY');
  assert.equal(await db.bookingReservation.count({where:{vehicleId:id,releasedAt:null}}),1);
  const [proof]=await db.$queryRaw`SELECT
    (b.approved_at IS NOT NULL AND b.approved_at <= clock_timestamp()) AS exact,
    (b.payment_expires_at = b.approved_at + interval '30 minutes') AS duration,
    (m.booking_id = b.id) AS marker_present
    FROM booking b JOIN booking_approval_marker m ON m.booking_id=b.id WHERE b.id=${winner.id}::uuid`;
  assert.deepEqual(proof,{exact:true,duration:true,marker_present:true});
  await assert.rejects(()=>db.booking.update({where:{id:winner.id},data:{paymentExpiresAt:null}}));
  const live=await get('vehicles/availability?vehicleId='+id+'&startDate='+period[0]+'&endDate='+period[1]);
  assert.equal(live.body.items[0].status,'UNAVAILABLE');
  assert.equal((await action(partial.body.id,'approve')).status,409);

  const conflicting=await db.booking.findUniqueOrThrow({where:{id:partial.body.id}});
  await assert.rejects(()=>db.bookingReservation.create({data:{
    bookingId:conflicting.id,vehicleId:id,startAt:conflicting.startAt,endAt:conflicting.endAt,
  }}),/booking_reservation_no_overlap|23P01/i);

  const adjacent=await post('bookings',data((await getQuote('2030-05-12','2030-05-14')).body),auth(first));
  assert.equal(adjacent.status,201);
  assert.equal((await action(adjacent.body.id,'approve')).status,201);
  assert.equal((await action(adjacent.body.id,'approve')).status,409);
  assert.equal((await post('bookings/'+adjacent.body.id+'/cancel',{},auth(first))).status,409);
  assert.equal((await action(partial.body.id,'reject',owner,{reason:'  '})).status,400);
  assert.equal((await action(partial.body.id,'reject',owner,{reason:'Lịch đã kín'})).status,201);
  assert.equal((await action(partial.body.id,'reject',owner,{reason:'Lịch đã kín'})).status,409);
  assert.equal(await db.bookingReservation.count({where:{bookingId:partial.body.id}}),0);
  const cancelled=await post('bookings',data((await getQuote('2030-08-01','2030-08-02')).body),auth(first));
  assert.equal(cancelled.status,201);
  assert.equal((await post('bookings/'+cancelled.body.id+'/cancel',{},auth(second))).status,404);
  assert.equal((await post('bookings/'+cancelled.body.id+'/cancel',{},auth(first))).body.status,'CANCELLED');
  assert.equal((await post('bookings/'+cancelled.body.id+'/cancel',{},auth(first))).status,409);
  const cancelledRow=await db.booking.findUniqueOrThrow({where:{id:cancelled.body.id}});
  await assert.rejects(()=>db.bookingReservation.create({data:{
    bookingId:cancelledRow.id,vehicleId:id,startAt:cancelledRow.startAt,endAt:cancelledRow.endAt,
  }}),/holding state|23514/i);

  const cal=['2030-06-01','2030-06-03'];
  const historic=await post('bookings',data((await getQuote(...cal)).body),auth(first));
  const next=await post('bookings',data((await getQuote(...cal)).body),auth(second));
  const markHistoric=async bookingId=>db.$transaction(async tx=>{
    const row=await tx.booking.findUniqueOrThrow({where:{id:bookingId}});
    await tx.bookingApprovalMarker.create({data:{bookingId,actorId:host.accountId}});
    await tx.bookingReservation.create({data:{bookingId,vehicleId:id,startAt:row.startAt,endAt:row.endAt}});
    await tx.$executeRaw`WITH instant AS MATERIALIZED (SELECT clock_timestamp() AS at)
      UPDATE booking SET status='APPROVED_AWAITING_PAYMENT',clock_status='READY',
        approved_at=instant.at-interval '31 minutes',payment_expires_at=instant.at-interval '1 minute'
      FROM instant WHERE id=${bookingId}::uuid`;
  });
  await markHistoric(historic.body.id);
  assert.equal((await action(next.body.id,'approve')).status,201);
  assert.equal((await db.booking.findUniqueOrThrow({where:{id:historic.body.id}})).status,'EXPIRED');
  const workerCase=await post('bookings',data((await getQuote('2030-07-01','2030-07-02')).body),auth(first));
  await markHistoric(workerCase.body.id);
  await Promise.all([app.get(BookingClock).runBatch(),new BookingClock(db,app.get(BookingLedger)).runBatch()]);
  await app.get(BookingClock).runBatch();
  assert.equal((await db.booking.findUniqueOrThrow({where:{id:workerCase.body.id}})).status,'EXPIRED');
  assert.equal(await db.bookingEvent.count({where:{bookingId:workerCase.body.id,action:'EXPIRED'}}),1);
  assert.ok((await db.bookingReservation.findUniqueOrThrow({where:{bookingId:workerCase.body.id}})).releasedAt);
  assert.equal((await get('staff/bookings/'+winner.id,reviewer)).status,200);
  const byCode=await get('staff/bookings?code='+winner.code,reviewer);
  assert.deepEqual(byCode.body.items.map(item=>item.id),[winner.id]);
  await assert.rejects(()=>db.bookingPriceSnapshot.update({where:{bookingId:winner.id},data:{dailyPrice:'1'}}));
  await assert.rejects(()=>db.bookingPolicySnapshot.deleteMany({where:{bookingId:winner.id}}));
});
afterEach(async () => {
  if (app) await app.close();
});

test('Vehicle drafts require a verified provider and a canonical VIN remains unique under concurrent writes', async () => {
  const user = await createUser('vehicle-c2c', ['STAFF']);
  const reviewer = await createUser('vehicle-reviewer', ['STAFF']);
  const outsider = await createUser('vehicle-outsider');
  const admin=await createUser('policy-admin',['ADMIN']);
  const adminReviewer=await createUser('policy-admin-reviewer',['ADMIN']);
  const platformFixture=await db.rentalPolicy.findFirst({
    where:{vehicleId:null,category:'PICKUP'},include:{versions:{orderBy:{version:'desc'},take:1}},
  });
  if (platformFixture) {
    assert.equal((await remove('policies/'+platformFixture.id,{
      version:platformFixture.versions[0].version,
    },bearer(admin.token))).status,200);
  }
  const registered = await post('hosts/register', {legalFullName: 'Synthetic vehicle owner'}, bearer(user.token));
  assert.equal(registered.status, 201);
  const providerId = registered.body.providerId;
  const vin = 'SYN' + randomBytes(7).toString('hex').toUpperCase();
  const body = {providerId, vin, brand:'BonBon', model:'Fixture', year:2023, plate:'51A'+randomBytes(4).toString('hex'),
    color:'Trắng', seats:5, category:'Sedan', fuel:'Xăng', transmission:'AT',
    pickupLocation:'Điểm nhận xe giả lập', dailyPrice:'450000'};
  assert.equal((await post('vehicles', body, bearer(user.token))).status, 403);
  await confirmHostFixture(providerId,reviewer.accountId);
  const drafts = await Promise.all([post('vehicles', body, bearer(user.token)),
    post('vehicles', {...body,vin:vin.toLowerCase()}, bearer(user.token))]);
  assert.deepEqual(drafts.map(r=>r.status).sort(), [201,409]);
  const draft = drafts.find(r=>r.status===201).body;
  assert.equal(draft.reviewStatus,'DRAFT');
  assert.equal(draft.depositVnd,null);
  assert.equal((await get('vehicles/public/'+draft.id)).status,404);

  const url = 'vehicles/'+draft.id;
  const reviewUrl = 'staff/vehicles/'+draft.id+'/review';
  const owner = bearer(user.token);
  const staff = bearer(reviewer.token);
  const customer = bearer(outsider.token);
  let version = draft.version;
  const submit = () => post(url+'/submit', {version}, owner);
  const review = (action, headers = staff, resolveDuplicates = false) =>
    post(reviewUrl, {version, action, reason:'Đối chiếu hồ sơ giả lập', resolveDuplicates}, headers);
  const updateVersion = (result) => {
    assert.equal(result.status, 201, JSON.stringify(result.body));
    version = result.body.version;
    return result.body;
  };
  assert.equal((await submit()).status,409);
  assert.equal((await post(url+'/listing',{version,action:'PUBLISH'},owner)).status,409);
  assert.equal((await post(url+'/price',{version,dailyPrice:'500000'},customer)).status,403);
  assert.equal((await patch(url,{...body,version,reviewStatus:'APPROVED'},owner)).status,400);

  const png = (background) => sharp({create:{width:4,height:4,channels:3,background}}).png().toBuffer();
  const upload = (kind, file, label, metadata={}) => {
    const call = request(app.getHttpServer()).post('/api/v1/'+url+'/media').set(owner)
      .field('version',String(version)).field('kind',kind).field('label',label);
    for (const [key, value] of Object.entries(metadata)) call.field(key,value);
    return call.attach('file',file,{filename:'synthetic.png',contentType:'image/png'});
  };
  assert.equal((await upload('PHOTO',Buffer.from('invalid fixture'),'Ảnh lỗi')).status,400);
  const front = updateVersion(await upload('PHOTO',await png('blue'),'Ảnh trước')).media[0].id;
  const rear = updateVersion(await upload('PHOTO',await png('red'),'Ảnh sau')).media.find(x=>x.id!==front).id;
  updateVersion(await post(url+'/photos/order',{version,photoIds:[rear,front],coverId:rear},owner));
  const doc = updateVersion(await upload('DOCUMENT',await png('#'+randomBytes(3).toString('hex')),'Đăng ký giả lập',{
    ownerName:'Chủ xe giả lập',relationType:'SOLE_OWNER',documentKind:'REGISTRATION_CERT_REF',
  })).media.find(x=>x.kind==='DOCUMENT').id;
  assert.equal((await get(url+'/media/'+doc)).status,401);
  assert.equal((await get(url+'/media/'+doc,customer)).status,403);
  assert.match((await get(url+'/media/'+doc,owner)).headers['content-disposition'],/^attachment/);
  assert.equal((await get('staff/vehicles/'+draft.id+'/media/'+doc,staff)).status,200);
  updateVersion(await submit());
  assert.equal((await review('START', customer)).status,403);
  assert.equal((await review('START', owner)).status,403);
  updateVersion(await review('START'));
  assert.equal((await post(url+'/price',{version,dailyPrice:'500000'},owner)).status,409);
  updateVersion(await review('REQUEST_CHANGES'));
  updateVersion(await upload('DOCUMENT',await png('yellow'),'Bản bổ sung',{
    ownerName:'Chủ xe giả lập',relationType:'SOLE_OWNER',documentKind:'OTHER_EVIDENCE_REF',
  }));
  updateVersion(await submit());
  updateVersion(await review('START'));
  updateVersion(await review('REJECT'));
  assert.equal((await get('vehicles/public/'+draft.id)).status,404);
  updateVersion(await submit());
  updateVersion(await review('START'));
  updateVersion(await review('NOTE'));
  updateVersion(await review('APPROVE'));
  updateVersion(await post(url+'/listing',{version,action:'PUBLISH'},owner));

  const publicRoute = 'vehicles/public/'+draft.id;
  const published = await get(publicRoute);
  assert.equal(published.status,200);
  assert.deepEqual(Object.keys(published.body).sort(),['coverId','depositStatus','depositVnd','details','id','price']);
  assert.equal(published.body.coverId,rear);
  assert.equal((await get(publicRoute+'/cover')).headers['content-type'],'image/png');
  const historicalPriceId = published.body.price.id;
  updateVersion(await post(url+'/price',{version,dailyPrice:'510000'},owner));
  assert.equal((await get(publicRoute)).body.price.dailyPrice,'510000');
  assert.equal((await db.vehiclePrice.findUnique({where:{id:historicalPriceId}})).dailyPrice.toString(),'450000');
  await assert.rejects(() => db.vehiclePrice.update({where:{id:historicalPriceId},data:{dailyPrice:'1'}}));
  const mine = await get(url,owner);
  assert.equal(mine.body.history.some(x=>x.action==='NOTE'),false);
  assert.equal((await get('staff/vehicles/'+draft.id,staff)).body.history.some(x=>x.action==='NOTE'),true);
  assert.ok(await db.auditEvent.findFirst({where:{resourceId:draft.id,action:'VEHICLE_APPROVE'}}));

  const priceRoute=url+'/pricing';
  const quoteInput={vehicleId:draft.id,startDate:'2028-04-10',endDate:'2028-04-13'};
  assert.equal((await post('pricing/quote',{...quoteInput,subtotal:'1'})).status,400);
  assert.equal((await post('pricing/quote',{...quoteInput,endDate:'2028-04-09'})).status,400);
  assert.equal((await post('pricing/quote',{...quoteInput,vehicleId:randomUUID()})).status,404);
  assert.equal((await get(priceRoute)).body.currency,'VND');
  for (const dailyPrice of ['0','-10','100000000000000000000']) {
    assert.equal((await put(priceRoute,{version,dailyPrice},owner)).status,400);
  }
  assert.equal((await put(priceRoute,{version,dailyPrice:'700000'},customer)).status,403);
  assert.equal((await get(priceRoute+'/history',customer)).status,403);

  const content='Điểm nhận xe theo địa điểm công bố trong hồ sơ xe.';
  const requestPolicy=(category,content,headers=owner)=>post(url+'/policies',{category,content},headers);
  const policyList=()=>get(url+'/policies');
  assert.equal((await requestPolicy('PICKUP',content,customer)).status,403);
  const policy=await requestPolicy('PICKUP',content);
  assert.equal(policy.status,201);
  const policyId=policy.body.id;
  const policyPath='policies/'+policyId;
  const decision='staff/rental-policies/'+policyId+'/review';
  const reviewBody={version:1,action:'APPROVE',reason:'Đã đối chiếu nội dung'};
  assert.deepEqual((await policyList()).body,[]);
  assert.equal((await post(policyPath+'/submit',{version:1},owner)).status,201);
  assert.deepEqual((await policyList()).body,[]);
  assert.equal((await post(decision,reviewBody,owner)).status,403);
  assert.equal((await post(decision,reviewBody,staff)).status,201);
  assert.equal((await policyList()).body[0].source,'PROVIDER');
  const initialQuote=await post('pricing/quote',quoteInput);
  assert.equal(initialQuote.status,200);
  assert.equal(initialQuote.body.subtotal,'1530000');
  assert.equal(initialQuote.body.numberOfDays,3);
  const policyVersionId=initialQuote.body.policies[0].policyVersionId;
  const comparison=await Promise.all([
    put(priceRoute,{version,dailyPrice:'600000',reason:'Thay đổi giá mẫu'},owner),
    put(priceRoute,{version,dailyPrice:'600000',reason:'Thay đổi giá mẫu'},owner),
  ]);
  assert.deepEqual(comparison.map(r=>r.status).sort(),[200,409]);
  version=comparison.find(r=>r.status===200).body.version;
  const history=await get(priceRoute+'/history',owner);
  assert.equal(history.body[0].previousDailyPrice,'510000');
  assert.equal(history.body[0].reason,'Thay đổi giá mẫu');
  assert.equal(history.body[1].dailyPrice,'510000');
  const nextQuote=await post('pricing/quote',quoteInput);
  assert.equal(nextQuote.body.subtotal,'1800000');
  assert.notEqual(nextQuote.body.priceVersionId,initialQuote.body.priceVersionId);
  assert.equal((await db.vehiclePrice.findUnique({where:{id:initialQuote.body.priceVersionId}})).dailyPrice.toFixed(0),'510000');

  const revision=await put(policyPath,{version:1,content:content+' Điều khoản phụ phí mẫu.'},owner);
  assert.equal(revision.status,200);
  assert.equal(revision.body.version,2);
  assert.equal(revision.body.approvalRequirement,'OWNER_APPROVAL_REQUIRED');
  assert.equal((await post(policyPath+'/submit',{version:2},owner)).status,201);
  assert.equal((await post(decision,{...reviewBody,version:2},staff)).status,409);
  assert.equal((await policyList()).body[0].policyVersionId,policyVersionId);
  await assert.rejects(()=>db.rentalPolicyVersion.update({where:{id:policyVersionId},data:{content:'Rewrite'}}));
  await assert.rejects(()=>db.rentalPolicyVersion.delete({where:{id:policyVersionId}}));

  let platformId, platformVersion;
  const platform=await post('staff/rental-policies/platform',{category:'PICKUP',content},bearer(admin.token));
  if (platformFixture) {
    assert.equal(platform.status,409);
    platformId=platformFixture.id;
    const revised=await put('policies/'+platformId,{
      version:platformFixture.versions[0].version,content,
    },bearer(admin.token));
    assert.equal(revised.status,200);
    platformVersion=revised.body.version;
  } else {
    assert.equal(platform.status,201);
    platformId=platform.body.id;
    platformVersion=platform.body.versions[0].version;
  }
  const platformPath='policies/'+platformId;
  const platformReview={...reviewBody,version:platformVersion};
  assert.equal((await put(platformPath,{version:platformVersion,content},owner)).status,403);
  assert.equal((await post(platformPath+'/submit',{version:platformVersion},bearer(admin.token))).status,201);
  assert.equal((await post('staff/rental-policies/'+platformId+'/review',platformReview,bearer(admin.token))).status,403);
  assert.equal((await post('staff/rental-policies/'+platformId+'/review',platformReview,bearer(adminReviewer.token))).status,201);
  assert.equal((await policyList()).body[0].source,'PLATFORM');
  assert.equal((await post('pricing/quote',quoteInput)).body.policies[0].source,'PLATFORM');
  assert.equal((await remove(platformPath,{version:platformVersion},bearer(admin.token))).status,200);
  assert.equal((await policyList()).body[0].policyVersionId,policyVersionId);
  assert.equal((await remove(policyPath,{version:2},owner)).status,200);
  assert.deepEqual((await policyList()).body,[]);
  assert.equal((await db.rentalPolicyVersion.findUnique({where:{id:policyVersionId}})).content,content);

  updateVersion(await post(url+'/listing',{version,action:'PAUSE'},owner));
  assert.equal((await get(publicRoute)).status,404);
  assert.equal((await post('pricing/quote',quoteInput)).status,404);

  const otherHost = await post('hosts/register',{legalFullName:'Chủ xe giả lập khác'},customer);
  const otherId = otherHost.body.providerId;
  await db.c2CHost.update({where:{providerId:otherId},data:{registrationStatus:'APPROVED',verificationStatus:'APPROVED'}});
  await db.provider.update({where:{id:otherId},data:{status:'APPROVED'}});
  assert.equal((await post('vehicles',{...body,providerId:otherId},customer)).status,409);
});

test('Public catalog folds Vietnamese, paginates numerically and gates detail, images and schedule', async () => {
  const host = await createUser('catalog');
  const reviewer = await createUser('catalog-reviewer',['STAFF']);
  const registered = await post('hosts/register', {legalFullName:'Private catalog fixture'}, bearer(host.token));
  assert.equal(registered.status, 201);
  const providerId = registered.body.providerId;
  const approval = await confirmHostFixture(providerId,reviewer.accountId);
  const marker = randomBytes(5).toString('hex');
  const keyword = 'dong ' + marker;
  const raw = await sharp({create:{width:4,height:4,channels:3,background:'blue'}}).png().toBuffer();
  const makeVehicle = (dailyPrice, published = true) => db.$transaction(async tx => {
    const id = randomUUID(), photoId = randomUUID(), documentId = randomUUID();
    const vin = 'SYN' + randomBytes(7).toString('hex').toUpperCase(), plate = '51A12345';
    await tx.vehicle.create({data:{
      id,providerId,providerType:'C2C',vin,plate,createdById:host.accountId,managerId:host.accountId,
      details:{brand:'Đông '+marker,model:'Mẫu',category:'Sedan',seats:5,color:'Trắng',fuel:'Điện',
        transmission:'Tự động',pickupLocation:'Đà Nẵng',internalComment:'private-marker'},
      reviewStatus:published?'APPROVED':'DRAFT',listingStatus:published?'PUBLISHED':'HIDDEN',
      operationStatus:published?'READY':'INACTIVE',
    }});
    await tx.vehicleOwnershipEvidence.create({data:{
      id:documentId,providerId,vehicleRefId:id,normalizedVin:vin,legalOwnerName:'Private owner',
      operatorType:'C2C',relationType:'SOLE_OWNER',documentKind:'REGISTRATION_CERT_REF',storageKey:'fixture/'+documentId,
      sha256:sha(),mimeType:'image/png',sizeBytes:raw.length,verificationStatus:'APPROVED',submittedBy:host.accountId,
    }});
    await tx.vehicleOperatorRelationship.create({data:{
      id:randomUUID(),providerId,vehicleRefId:id,normalizedVin:vin,evidenceId:documentId,relationType:'SOLE_OWNER',status:'ACTIVE',
    }});
    await tx.vehiclePrice.create({data:{id:randomUUID(),vehicleId:id,actorId:host.accountId,version:1,dailyPrice}});
    await tx.vehicleMedia.createMany({data:[
      {id:photoId,vehicleId:id,kind:'PHOTO',label:'Fixture',sha256:sha(),content:raw,isCover:true},
      {id:randomUUID(),vehicleId:id,kind:'DOCUMENT',label:'Private fixture',sha256:sha(),content:raw,evidenceId:documentId},
    ]});
    return {id,photoId,documentId,vin};
  });
  const first = await makeVehicle('90000');
  const second = await makeVehicle('1000000');
  const draft = await makeVehicle('80000',false);
  const find = (params) => get('vehicles/search?'+new URLSearchParams({keyword,...params}));

  const firstPage = await find({keyword:'  DONG   '+marker,location:'da nang',category:'sedan',brand:'Đông '+marker,
    transmission:'tu dong',fuelType:'dien',seats:'5',providerType:'C2C',sortBy:'price',limit:'1'});
  assert.equal(firstPage.status,200,JSON.stringify(firstPage.body));
  assert.equal(firstPage.body.total,2);
  assert.deepEqual(firstPage.body.items.map(x=>x.id),[first.id]);
  assert.deepEqual((await find({sortBy:'price',limit:'1',page:'2'})).body.items.map(x=>x.id),[second.id]);
  assert.equal((await find({sortBy:'price',sortOrder:'desc',limit:'1'})).body.items[0].id,second.id);
  assert.equal((await find({maxPrice:'99999'})).body.total,1);
  assert.equal((await find({minPrice:'100',maxPrice:'10'})).status,400);
  assert.equal((await find({minPrice:'1e5'})).status,400);
  assert.equal((await find({limit:'25'})).status,400);
  assert.equal((await find({unknown:'1'})).status,400);
  assert.equal((await find({keyword:"%' OR 1=1 --"})).body.total,0);
  assert.equal((await find({keyword:'Đông '+marker,providerType:'B2C'})).body.total,0);
  assert.equal((await find({page:'3',limit:'1'})).body.total,2);
  assert.equal((await get('vehicles/public/'+draft.id+'/catalog')).status,404);
  assert.equal((await get('vehicles/public/'+randomUUID()+'/catalog')).status,404);
  const detailPath = 'vehicles/public/'+first.id;
  const detail = await get(detailPath+'/catalog');
  assert.equal(detail.status,200);
  assert.deepEqual(detail.body.photoIds,[first.photoId]);
  assert.deepEqual(detail.body.provider,{type:'C2C',name:null,verified:true});
  assert.ok(!JSON.stringify(detail.body).includes('Private'));
  assert.ok(!JSON.stringify(detail.body).includes(first.vin));
  assert.ok(!JSON.stringify(detail.body).includes('private-marker'));
  assert.equal((await get(detailPath+'/photos/'+first.photoId)).status,200);
  assert.equal((await get(detailPath+'/photos/'+second.photoId)).status,404);
  const document = await db.vehicleMedia.findUniqueOrThrow({where:{evidenceId:first.documentId},select:{id:true}});
  assert.equal((await get(detailPath+'/photos/'+document.id)).status,404);

  const dates = {startDate:'2028-04-10',endDate:'2028-04-12'};
  const lookup = (params={}) => get('vehicles/availability?'+new URLSearchParams({...dates,vehicleId:first.id,...params}));
  assert.equal((await lookup()).body.items[0].status,'UNKNOWN');
  assert.equal((await lookup({location:'ha noi'})).status,404);
  assert.equal((await lookup({endDate:'2028-04-09'})).status,400);
  assert.equal((await lookup({endDate:'2028-04-31'})).status,400);
  assert.equal((await find({startDate:dates.startDate})).status,400);
  syntheticSchedules.set(first.id, [{
    vehicleId:first.id,start:new Date('2028-04-09T17:00:00Z'),end:new Date('2028-04-11T17:00:00Z'),
    status:'CONFIRMED',releasedAt:null,
  }]);
  const both = await Promise.all([lookup(),lookup()]);
  assert.deepEqual(both.map(result=>result.body.items[0].status),['UNAVAILABLE','UNAVAILABLE']);
  assert.equal((await lookup({startDate:'2028-04-12',endDate:'2028-04-14'})).body.items[0].status,'AVAILABLE');
  assert.equal((await find({...dates,maxPrice:'90000'})).body.items[0].availability,'UNAVAILABLE');
  await db.hostVerification.update({where:{id:approval.id},data:{
    decidedAt:new Date(Date.now()-86400_000),expiresAt:new Date(Date.now()-1000),
  }});
  assert.equal((await find({})).body.total,0);
  assert.equal((await get(detailPath+'/catalog')).status,404);
  await db.hostVerification.update({where:{id:approval.id},data:{expiresAt:new Date(Date.now()+86400_000)}});
  assert.equal((await find({})).body.total,2);
  await db.provider.update({where:{id:providerId},data:{status:'PENDING'}});
  assert.equal((await find({})).body.total,0);
  assert.equal((await get(detailPath+'/catalog')).status,404);
  assert.equal((await get(detailPath+'/photos/'+first.photoId)).status,404);
  assert.equal((await lookup()).status,404);
});

test('C2C host full lifecycle: register, submit docs, prevent self-approval, resubmit, STAFF approve', async () => {
  const hostUser = await createUser('host', ['STAFF']); // even with STAFF role, CANNOT self-approve!
  const reviewer = await createUser('staff-host', ['STAFF']);
  const customer = await createUser('cust');

  // Register C2C host using existing account (no duplicate account)
  const reg = await post('hosts/register', {legalFullName: 'Nguyễn Văn Chủ Xe', city: 'TP.HCM'}, bearer(hostUser.token));
  assert.equal(reg.status, 201);
  assert.equal(reg.body.accountId, hostUser.accountId);
  assert.equal(reg.body.verificationStatus, 'DRAFT');

  // Duplicate host registration rejected
  assert.equal((await post('hosts/register', {legalFullName: 'Trùng lặp'}, bearer(hostUser.token))).status, 409);

  // Create verification v1
  const v1 = await post('hosts/me/verifications', {applicantNote: 'Lần 1'}, bearer(hostUser.token));
  assert.equal(v1.status, 201);

  // Submitting without required documents fails 400
  assert.equal((await post(`hosts/me/verifications/${v1.body.id}/submit`, {}, bearer(hostUser.token))).status, 400);

  // Attach all 3 required evidence kinds (never auto-approved!)
  for (const kind of ['IDENTITY_VERIFICATION_REF', 'VEHICLE_REGISTRATION_REF', 'OWNERSHIP_OR_RIGHT_TO_RENT_REF']) {
    const added = await post(
      `hosts/me/verifications/${v1.body.id}/documents`,
      docPayload(kind, `Tài liệu ${kind}`),
      bearer(hostUser.token),
    );
    assert.equal(added.status, 201);
  }

  const submitted = await post(`hosts/me/verifications/${v1.body.id}/submit`, {}, bearer(hostUser.token));
  assert.equal(submitted.status, 201);
  assert.equal(submitted.body.status, 'PENDING');

  // Non-STAFF cannot access staff review endpoints
  assert.equal((await get('staff/host-verifications', bearer(customer.token))).status, 403);

  // Self-approval denied even for STAFF who owns the host profile
  assert.equal(
    (await post(`staff/host-verifications/${v1.body.id}/approve`, {reason: 'Tự duyệt'}, bearer(hostUser.token))).status,
    403,
  );

  // DB-layer trigger also forbids self-review
  await assert.rejects(() =>
    db.$executeRaw`UPDATE host_verification SET reviewer_id = ${hostUser.accountId}::uuid WHERE id = ${v1.body.id}::uuid`,
  );

  // STAFF requests resubmission with reason
  const needMore = await post(
    `staff/host-verifications/${v1.body.id}/request-resubmission`,
    {reason: 'Thiếu trang sau giấy đăng ký xe giả lập'},
    bearer(reviewer.token),
  );
  assert.equal(needMore.status, 201);
  assert.equal(needMore.body.status, 'NEEDS_RESUBMISSION');

  // Host creates v2, attaches docs, submits
  const v2 = await post('hosts/me/verifications', {applicantNote: 'Gửi lại bổ sung'}, bearer(hostUser.token));
  assert.equal(v2.status, 201);
  assert.equal(v2.body.version, 2);
  for (const kind of ['IDENTITY_VERIFICATION_REF', 'VEHICLE_REGISTRATION_REF', 'OWNERSHIP_OR_RIGHT_TO_RENT_REF']) {
    assert.equal(
      (await post(`hosts/me/verifications/${v2.body.id}/documents`, docPayload(kind, `Bổ sung ${kind}`), bearer(hostUser.token))).status,
      201,
    );
  }
  assert.equal((await post(`hosts/me/verifications/${v2.body.id}/submit`, {}, bearer(hostUser.token))).status, 201);

  // STAFF starts review then approves v2
  assert.equal((await post(`staff/host-verifications/${v2.body.id}/review`, {}, bearer(reviewer.token))).status, 201);
  const approved = await post(
    `staff/host-verifications/${v2.body.id}/approve`,
    {reason: 'Đủ điều kiện C2C Host'},
    bearer(reviewer.token),
  );
  assert.equal(approved.status, 201);
  assert.equal(approved.body.status, 'APPROVED');

  // INDIVIDUAL_HOST role grant synced in DB
  const grant = await db.roleGrant.findFirst({
    where: {accountId: hostUser.accountId, role: 'INDIVIDUAL_HOST', scopeId: reg.body.providerId, revokedAt: null},
  });
  assert.ok(grant);

  // Audit events recorded
  const audits = await db.auditEvent.count({where: {resourceId: v2.body.id}});
  assert.ok(audits >= 3);
});

test('B2C business verification gate, branches, contextual employee roles, revocation, last-OWNER, and transfer contract', async () => {
  const owner = await createUser('owner', ['STAFF']); // still cannot self-review own business!
  const staff = await createUser('staff-biz', ['STAFF']);
  const emp = await createUser('emp');
  const outsider = await createUser('outsider');

  const taxCode = `03${Math.floor(10000000 + Math.random() * 89999999)}`;
  const bizRes = await post(
    'businesses',
    {
      legalName: 'Công ty TNHH Thuê Xe Test',
      taxCode,
      registeredAddress: '123 Đường Kiểm Thử, Quận 1, TP.HCM',
      representativeName: 'Lê Đại Diện',
      contactEmail: email('bizcontact'),
    },
    bearer(owner.token),
  );
  assert.equal(bizRes.status, 201);
  const businessId = bizRes.body.id;
  const vehicleBody = {providerId:bizRes.body.providerId,vin:'SYN'+randomBytes(7).toString('hex'),brand:'BonBon',
    model:'Fleet',year:2024,plate:'51B'+randomBytes(4).toString('hex'),color:'Xanh',seats:5,
    category:'Sedan',fuel:'Điện',transmission:'AT',pickupLocation:'Điểm nhận xe thử',dailyPrice:'530000'};
  assert.equal((await post('vehicles',{...vehicleBody,branchId:randomUUID()},bearer(owner.token))).status,403);

  // Pending / unverified business CANNOT create branches
  assert.equal(
    (
      await post(
        `businesses/${businessId}/branches`,
        {code: 'CN-Q1', name: 'Chi nhánh Q1', address: '123 Đường Q1, TP.HCM'},
        bearer(owner.token),
      )
    ).status,
    403,
  );

  // Submit business verification with 4 required docs
  const bv = await post(`businesses/${businessId}/verifications`, {applicantNote: 'Hồ sơ B2C'}, bearer(owner.token));
  assert.equal(bv.status, 201);
  for (const kind of [
    'BUSINESS_REGISTRATION_REF',
    'LEGAL_REPRESENTATIVE_REF',
    'BUSINESS_RIGHT_TO_OPERATE_REF',
    'VEHICLE_EXPLOITATION_RIGHT_REF',
  ]) {
    assert.equal(
      (await post(`businesses/${businessId}/verifications/${bv.body.id}/documents`, docPayload(kind, `Hồ sơ ${kind}`), bearer(owner.token))).status,
      201,
    );
  }
  assert.equal((await post(`businesses/${businessId}/verifications/${bv.body.id}/submit`, {}, bearer(owner.token))).status, 201);

  // Owner cannot self-approve even with STAFF role
  assert.equal(
    (await post(`staff/business-verifications/${bv.body.id}/approve`, {reason: 'Tự duyệt DN'}, bearer(owner.token))).status,
    403,
  );

  // Independent STAFF approves business
  const approved = await post(
    `staff/business-verifications/${bv.body.id}/approve`,
    {reason: 'Hồ sơ pháp lý hợp lệ'},
    bearer(staff.token),
  );
  assert.equal(approved.status, 201);
  assert.equal(approved.body.status, 'APPROVED');

  // Cross-business IDOR blocked for outsider
  assert.equal((await get(`businesses/${businessId}`, bearer(outsider.token))).status, 403);
  assert.equal((await get(`businesses/${businessId}/branches`, bearer(outsider.token))).status, 403);

  // Now OWNER can create multiple branches
  const b1 = await post(
    `businesses/${businessId}/branches`,
    {code: 'cn-q1', name: 'Chi nhánh Quận 1', address: '123 Đường Quận 1'},
    bearer(owner.token),
  );
  const b2 = await post(
    `businesses/${businessId}/branches`,
    {code: 'cn-q3', name: 'Chi nhánh Quận 3', address: '456 Đường Quận 3'},
    bearer(owner.token),
  );
  assert.equal(b1.status, 201);
  assert.equal(b2.status, 201);
  assert.equal(b1.body.code, 'CN-Q1');
  // Duplicate code rejected
  assert.equal(
    (await post(`businesses/${businessId}/branches`, {code: 'CN-Q1', name: 'Trùng', address: '789 Đường Trùng'}, bearer(owner.token))).status,
    409,
  );

  // Cannot propose OWNER in invitation
  assert.equal(
    (
      await post(
        `businesses/${businessId}/invitations`,
        {contact: emp.contact, assignments: [{branchId: b1.body.id, position: 'OWNER'}]},
        bearer(owner.token),
      )
    ).status,
    400,
  );

  // Invite employee as MANAGER at branch 1 AND VEHICLE_MANAGER at branch 2
  const inv = await post(
    `businesses/${businessId}/invitations`,
    {
      contact: emp.contact,
      assignments: [
        {branchId: b1.body.id, position: 'MANAGER'},
        {branchId: b2.body.id, position: 'VEHICLE_MANAGER'},
      ],
    },
    bearer(owner.token),
  );
  assert.equal(inv.status, 201);
  assert.ok(inv.body.devInviteToken);

  // Forged acceptance by outsider fails 403
  assert.equal(
    (await post(`invitations/${inv.body.id}/accept`, {token: inv.body.devInviteToken}, bearer(outsider.token))).status,
    403,
  );

  // Real invitee accepts
  const accepted = await post(`invitations/${inv.body.id}/accept`, {token: inv.body.devInviteToken}, bearer(emp.token));
  assert.equal(accepted.status, 201);
  assert.equal(accepted.body.status, 'ACCEPTED');

  // Contextual permissions check (B1.11 & B1.12):
  const b1Create = await get(
    `businesses/${businessId}/branches/${b1.body.id}/permissions/check?capability=vehicle:create_or_submit`,
    bearer(emp.token),
  );
  const b2Create = await get(
    `businesses/${businessId}/branches/${b2.body.id}/permissions/check?capability=vehicle:create_or_submit`,
    bearer(emp.token),
  );
  const b2Update = await get(
    `businesses/${businessId}/branches/${b2.body.id}/permissions/check?capability=vehicle:update_existing`,
    bearer(emp.token),
  );
  assert.equal(b1Create.body.allowed, true);
  assert.equal(b2Create.body.allowed, false); // VEHICLE_MANAGER CANNOT create/submit new vehicle!
  assert.equal(b2Update.body.allowed, true);
  const ownerCar = await post('vehicles',{...vehicleBody,branchId:b2.body.id},bearer(owner.token));
  assert.equal(ownerCar.status,201);
  const managerCar = await post('vehicles',{...vehicleBody,vin:'SYN'+randomBytes(7).toString('hex'),branchId:b1.body.id},bearer(emp.token));
  assert.equal(managerCar.status,201);
  const newManagerPrice=await put('vehicles/'+managerCar.body.id+'/pricing',{
    version:managerCar.body.version,dailyPrice:'540000',
  },bearer(emp.token));
  assert.equal(newManagerPrice.status,200);
  assert.equal((await put('vehicles/'+ownerCar.body.id+'/pricing',{
    version:ownerCar.body.version,dailyPrice:'560000',
  },bearer(emp.token))).status,403);
  assert.equal((await put('vehicles/'+managerCar.body.id+'/pricing',{
    version:newManagerPrice.body.version,dailyPrice:'550000',
  },bearer(owner.token))).status,200);
  assert.equal((await post('vehicles',{...vehicleBody,branchId:b2.body.id},bearer(emp.token))).status,403);
  const {providerId: _provider, vin: _vin, dailyPrice: _price, ...editDetails} = vehicleBody;
  const edit = await patch('vehicles/'+ownerCar.body.id,{...editDetails,version:ownerCar.body.version,color:'Trắng'},bearer(emp.token));
  assert.equal(edit.status,200);
  assert.equal((await post('vehicles/'+ownerCar.body.id+'/submit',{version:edit.body.version},bearer(emp.token))).status,403);
  assert.equal((await get('vehicles/'+ownerCar.body.id,bearer(outsider.token))).status,403);
  assert.equal((await post('vehicles/'+ownerCar.body.id+'/transfer',{
    version:edit.body.version,toBranchId:b1.body.id,reason:'Kiểm tra nghĩa vụ chưa xác định',
  },bearer(owner.token))).status,409);
  assert.equal((await db.vehicle.findUnique({where:{id:ownerCar.body.id}})).branchId,b2.body.id);
  syntheticObligations.set(ownerCar.body.id,'ACTIVE');
  const transferBody = {version:edit.body.version,toBranchId:b1.body.id,reason:'Điều chuyển xe thử nghiệm'};
  const transferRoute = 'vehicles/'+ownerCar.body.id+'/transfer';
  assert.equal((await post(transferRoute,transferBody,bearer(owner.token))).status,409);
  syntheticObligations.set(ownerCar.body.id,'CLEAR');
  assert.equal((await post(transferRoute,transferBody,bearer(emp.token))).status,403);
  const moved = await post(transferRoute,transferBody,bearer(owner.token));
  assert.equal(moved.status,201);
  assert.equal(moved.body.id,ownerCar.body.id);
  assert.equal(moved.body.vin,ownerCar.body.vin);
  assert.equal(moved.body.branchId,b1.body.id);
  const movement = await db.branchTransferHistory.findFirst({where:{vehicleRefId:ownerCar.body.id}});
  assert.equal(movement.fromBranchId,b2.body.id);
  assert.equal(movement.toBranchId,b1.body.id);
  assert.equal(movement.performedBy,owner.accountId);

  const readOnlyInvite = await post(`businesses/${businessId}/invitations`,{
    contact:outsider.contact,assignments:[
      {branchId:b1.body.id,position:'BOOKING_STAFF'},{branchId:b2.body.id,position:'HANDOVER_STAFF'},
    ],
  },bearer(owner.token));
  assert.equal(readOnlyInvite.status,201);
  assert.equal((await post(`invitations/${readOnlyInvite.body.id}/accept`,{
    token:readOnlyInvite.body.devInviteToken,
  },bearer(outsider.token))).status,201);
  assert.equal((await get('vehicles/'+ownerCar.body.id,bearer(outsider.token))).status,200);
  const restrictedDetail=await get('vehicles/'+managerCar.body.id,bearer(outsider.token));
  assert.equal(restrictedDetail.status,200);
  assert.deepEqual(restrictedDetail.body.prices,[]);
  assert.ok(restrictedDetail.body.history.every(event=>event.action!=='PRICE_SET'));
  assert.equal((await patch('vehicles/'+ownerCar.body.id,{
    ...editDetails,version:moved.body.version,color:'Đen',
  },bearer(outsider.token))).status,403);
  assert.equal((await post('vehicles',{
    ...vehicleBody,vin:'SYN'+randomBytes(7).toString('hex'),branchId:b2.body.id,
  },bearer(outsider.token))).status,403);

  // MANAGER at branch 1 CANNOT invite MANAGER or grant OWNER
  assert.equal(
    (
      await post(
        `businesses/${businessId}/invitations`,
        {contact: outsider.contact, assignments: [{branchId: b1.body.id, position: 'MANAGER'}]},
        bearer(emp.token),
      )
    ).status,
    403,
  );

  // Employee cannot self-promote
  const empRow = await db.businessEmployee.findFirst({where: {businessId, accountId: emp.accountId}});
  assert.equal(
    (
      await post(
        `businesses/${businessId}/employees/${empRow.id}/assignments`,
        {branchId: b2.body.id, position: 'MANAGER'},
        bearer(emp.token),
      )
    ).status,
    403,
  );

  // Last-OWNER protection: OWNER cannot revoke or demote self when last owner
  const ownerRow = await db.businessEmployee.findFirst({where: {businessId, accountId: owner.accountId}});
  assert.equal(
    (await post(`businesses/${businessId}/employees/${ownerRow.id}/revoke`, {reason: 'Xóa nhầm'}, bearer(owner.token))).status,
    409,
  );
  assert.equal(
    (await patch(`businesses/${businessId}/employees/${ownerRow.id}/owner`, {isOwner: false, reason: 'Hạ nhầm'}, bearer(owner.token))).status,
    409,
  );

  // Branch transfer contract: blocks active commitment, records immutable history for OWNER
  const vehicleRefId = randomUUID();
  await assert.rejects(() =>
    db.$transaction((tx) =>
      transferContract.recordTransfer(
        tx,
        {accountId: owner.accountId, sessionId: randomUUID()},
        {
          businessId,
          vehicleRefId,
          fromBranchId: b1.body.id,
          toBranchId: b2.body.id,
          reason: 'Chuyển thử có cam kết',
          hasActiveCustomerCommitment: true,
        },
        randomUUID(),
      ),
    ),
  );
  const transferred = await db.$transaction((tx) =>
    transferContract.recordTransfer(
      tx,
      {accountId: owner.accountId, sessionId: randomUUID()},
      {
        businessId,
        vehicleRefId,
        fromBranchId: b1.body.id,
        toBranchId: b2.body.id,
        reason: 'Điều chuyển xe cân đối nhu cầu',
        hasActiveCustomerCommitment: false,
      },
      randomUUID(),
    ),
  );
  assert.ok(transferred.id);
  // History table is append-only
  await assert.rejects(() =>
    db.$executeRaw`DELETE FROM branch_transfer_history WHERE id = ${transferred.id}::uuid`,
  );

  // Immediate revocation takes effect right away
  const b1Assign = await db.branchEmployeeAssignment.findFirst({
    where: {employeeId: empRow.id, branchId: b1.body.id, position: 'MANAGER', status: 'ACTIVE'},
  });
  assert.equal(
    (
      await post(
        `businesses/${businessId}/employees/${empRow.id}/assignments/${b1Assign.id}/revoke`,
        {reason: 'Kết thúc nhiệm vụ quản lý CN1'},
        bearer(owner.token),
      )
    ).status,
    201,
  );
  const afterRevoke = await get(
    `businesses/${businessId}/branches/${b1.body.id}/permissions/check?capability=branch:manage`,
    bearer(emp.token),
  );
  assert.equal(afterRevoke.body.allowed, false);

  const b2cVehicle=await db.vehicle.findUniqueOrThrow({where:{id:ownerCar.body.id}});
  const evidenceId=randomUUID();
  await db.$transaction(async tx=>{
    await tx.vehicle.update({where:{id:b2cVehicle.id},data:{reviewStatus:'APPROVED',listingStatus:'PUBLISHED',operationStatus:'READY'}});
    await tx.vehicleOwnershipEvidence.create({data:{
      id:evidenceId,providerId:b2cVehicle.providerId,vehicleRefId:b2cVehicle.id,normalizedVin:b2cVehicle.vin,
      legalOwnerName:'Business fixture',operatorType:'B2C',relationType:'SOLE_OWNER',documentKind:'REGISTRATION_CERT_REF',
      storageKey:'fixture/'+evidenceId,sha256:sha(),mimeType:'image/png',sizeBytes:1,verificationStatus:'APPROVED',submittedBy:owner.accountId,
    }});
    await tx.vehicleOperatorRelationship.create({data:{
      id:randomUUID(),providerId:b2cVehicle.providerId,vehicleRefId:b2cVehicle.id,businessBranchId:b1.body.id,
      normalizedVin:b2cVehicle.vin,evidenceId,relationType:'SOLE_OWNER',status:'ACTIVE',
    }});
    await tx.vehicleMedia.create({data:{id:randomUUID(),vehicleId:b2cVehicle.id,kind:'PHOTO',label:'Fixture',sha256:sha(),
      content:await sharp({create:{width:3,height:3,channels:3,background:'navy'}}).png().toBuffer(),isCover:true}});
    await tx.identityDocumentReview.createMany({data:['CCCD','GPLX'].map(kind=>({
      id:randomUUID(),accountId:staff.accountId,version:1,kind,status:'APPROVED',reviewerId:owner.accountId,
      reason:'Synthetic B2C rental review',decidedAt:new Date(),validUntil:new Date(Date.now()+86400_000),
    }))});
  });
  const b2cPolicy=await post('vehicles/'+b2cVehicle.id+'/policies',{
    category:'RETURN',content:'Trao đổi với nhà cung cấp về điểm trả xe trước khi nhận xe.',
  },bearer(owner.token));
  assert.equal(b2cPolicy.status,201);
  assert.equal((await post('policies/'+b2cPolicy.body.id+'/submit',{version:1},bearer(owner.token))).status,201);
  assert.equal((await post('staff/rental-policies/'+b2cPolicy.body.id+'/review',{
    version:1,action:'APPROVE',reason:'Synthetic operational review',
  },bearer(staff.token))).status,201);
  const b2cDates={vehicleId:b2cVehicle.id,startDate:'2030-06-10',endDate:'2030-06-12'};
  const b2cQuote=await post('pricing/quote',b2cDates);
  assert.equal(b2cQuote.status,200);
  const b2cBooking=await post('bookings',{
    ...b2cDates,requestKey:randomUUID(),priceVersionId:b2cQuote.body.priceVersionId,
    policyVersionIds:b2cQuote.body.policies.map(x=>x.policyVersionId),
  },bearer(staff.token));
  assert.equal(b2cBooking.status,201);
  const b2cBookingPath='provider/bookings/'+b2cBooking.body.id;
  assert.equal((await get(b2cBookingPath,bearer(emp.token))).status,404);
  assert.equal((await post(b2cBookingPath+'/approve',{},bearer(emp.token))).status,404);
  assert.equal((await get(b2cBookingPath,bearer(outsider.token))).status,200);
  assert.equal((await post(b2cBookingPath+'/approve',{},bearer(outsider.token))).status,201);

  // Soft-deactivate branch preserves history
  const deactivated = await post(
    `businesses/${businessId}/branches/${b2.body.id}/deactivate`,
    {reason: 'Ngừng khai thác mặt bằng'},
    bearer(owner.token),
  );
  assert.equal(deactivated.status, 201);
  assert.equal(deactivated.body.status, 'INACTIVE');
});

test('ownership evidence normalizes VIN and enforces single active operator by VIN (not plate alone)', async () => {
  const user1 = await createUser('own1');
  const user2 = await createUser('own2');
  const h1 = await post('hosts/register', {legalFullName: 'Chủ Xe Một'}, bearer(user1.token));
  const h2 = await post('hosts/register', {legalFullName: 'Chủ Xe Hai'}, bearer(user2.token));
  assert.equal(h1.status, 201);
  assert.equal(h2.status, 201);

  const vin = 'RLHFE15' + String(Math.floor(1000000000 + Math.random() * 8999999999)).slice(0, 10);
  const plate = '51A-' + String(Math.floor(10000 + Math.random() * 89999));

  const ownDoc = (documentKind, label) => {
    const {kind: _ignored, ...rest} = docPayload(documentKind, label);
    return {...rest, documentKind};
  };

  const ev1 = await post(
    'providers/ownership-evidence',
    {
      ...ownDoc('REGISTRATION_CERT_REF', 'Cavet giả lập'),
      providerId: h1.body.providerId,
      vin,
      plate,
      legalOwnerName: 'Chủ Xe Một',
      relationType: 'SOLE_OWNER',
    },
    bearer(user1.token),
  );
  assert.equal(ev1.status, 201);
  assert.equal(ev1.body.normalizedVin, vin);

  // Activate operator relationship for provider 1
  await db.vehicleOperatorRelationship.create({
    data: {
      id: randomUUID(),
      providerId: h1.body.providerId,
      normalizedVin: vin,
      normalizedPlate: plate.replace('-', ''),
      relationType: 'SOLE_OWNER',
      evidenceId: ev1.body.id,
      status: 'ACTIVE',
    },
  });

  // Another provider submitting exact same VIN is blocked (409)
  const dupVin = await post(
    'providers/ownership-evidence',
    {
      ...ownDoc('AUTHORIZATION_LETTER_REF', 'Ủy quyền trùng VIN'),
      providerId: h2.body.providerId,
      vin,
      legalOwnerName: 'Chủ Xe Hai',
      relationType: 'AUTHORIZED_OPERATOR',
    },
    bearer(user2.token),
  );
  assert.equal(dupVin.status, 409);

  // Another provider submitting same plate ONLY (different VIN) is flagged for manual review, NOT auto-blocked!
  const otherVin = 'RLHFE99' + String(Math.floor(1000000000 + Math.random() * 8999999999)).slice(0, 10);
  const plateOnly = await post(
    'providers/ownership-evidence',
    {
      ...ownDoc('AUTHORIZATION_LETTER_REF', 'Xe trùng biển số giả định'),
      providerId: h2.body.providerId,
      vin: otherVin,
      plate,
      legalOwnerName: 'Chủ Xe Hai',
      relationType: 'LEASED_FROM_THIRD_PARTY',
    },
    bearer(user2.token),
  );
  assert.equal(plateOnly.status, 201);
  assert.equal(plateOnly.body.matchAdvisory, 'PLATE_ONLY_NEEDS_MANUAL_REVIEW');
});
