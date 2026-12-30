import {
  Body, Controller, Delete, Get, Module, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, StreamableFile, UploadedFile, UseGuards, UseInterceptors,
} from '@nestjs/common';
import {FileInterceptor} from '@nestjs/platform-express';
import {ApiBearerAuth,ApiConsumes,ApiOperation,ApiTags} from '@nestjs/swagger';
import {AuditModule} from '../audit/audit.module';
import {CurrentUser, Public} from '../auth/access.decorators';
import type {Actor,ActorRequest} from '../auth/access.guard';
import {ProvidersModule} from '../providers/providers.module';
import {Roles,RolesGuard,RolesModule} from '../roles/roles.module';
import {SearchModule} from '../search/search.module';
import {SearchService} from '../search/search.service';
import {VehicleAvailabilityQuery, VehicleSearchQuery} from '../search/search.dto';
import {VehicleAccess} from './vehicle-access';
import {
  CreateVehicleDto,EditVehicleDto,VehicleListingDto,VehicleMediaDto,VehiclePhotoOrderDto,VehiclePriceDto,VehicleQueryDto,VehicleReviewDto,
  VehicleReviewQueryDto,VehicleTransferDto,VehicleVersionDto,
} from './vehicle.dto';
import {FILE_LIMIT,type UploadedVehicleFile} from './vehicle-file';
import {VEHICLE_OBLIGATIONS} from './vehicle-obligations';
import {BookingSchedule,BookingScheduleModule} from '../bookings/booking-schedule.module';
import {VehiclesService} from './vehicles.service';

function responseFile(content:Uint8Array, attachment=false) {
  return new StreamableFile(Buffer.from(content),{type:'image/png',
    disposition:attachment?'attachment; filename="vehicle-document.png"':'inline; filename="vehicle-image.png"'});
}

@ApiTags('Vehicles')
@ApiBearerAuth()
@Controller('vehicles')
class VehiclesController {
  constructor(private readonly vehicles:VehiclesService, private readonly search:SearchService) {}

  @Post()
  @ApiOperation({summary:'Tạo hồ sơ xe cho Host hoặc chi nhánh đã xác minh'})
  create(@CurrentUser() actor:Actor,@Body() body:CreateVehicleDto,@Req() req:ActorRequest) {
    return this.vehicles.create(actor,body,req.correlationId);
  }
  @Get('providers/:providerId')
  list(@CurrentUser() actor:Actor,@Param('providerId',ParseUUIDPipe) providerId:string,@Query() query:VehicleQueryDto) {
    return this.vehicles.list(actor,providerId,query.branchId);
  }
  @Get('providers/:providerId/options')
  options(@CurrentUser() actor:Actor,@Param('providerId',ParseUUIDPipe) providerId:string) {return this.vehicles.options(actor,providerId);}
  @Public()
  @Get('search')
  @ApiOperation({summary:'Tìm xe công khai theo từ khóa, bộ lọc và ngày thuê'})
  findVehicles(@Query() query:VehicleSearchQuery) {return this.search.search(query);}
  @Public()
  @Get('availability')
  @ApiOperation({summary:'Tra cứu khả dụng, không giữ chỗ'})
  availability(@Query() query:VehicleAvailabilityQuery) {return this.search.availability(query);}
  @Public()
  @Get(':id/pricing')
  async currentPricing(@Param('id',ParseUUIDPipe) id:string) {
    const {dailyPrice,priceVersion,priceVersionId,effectiveAt}=await this.search.priceSource(id);
    return {dailyPrice,priceVersion,priceVersionId,effectiveAt,currency:'VND'};
  }
  @Put(':id/pricing')
  updatePricing(@CurrentUser() actor:Actor,@Param('id',ParseUUIDPipe) id:string,@Body() body:VehiclePriceDto,@Req() req:ActorRequest) {
    return this.vehicles.price(actor,id,body,req.correlationId);
  }
  @Get(':id/pricing/history')
  pricingHistory(@CurrentUser() actor:Actor,@Param('id',ParseUUIDPipe) id:string) {
    return this.vehicles.priceHistory(actor,id);
  }
  @Public()
  @Get('public/:id')
  @ApiOperation({summary:'Thông tin công khai của xe đã duyệt và đủ điều kiện'})
  publicVehicle(@Param('id',ParseUUIDPipe) id:string) {return this.search.publicVehicle(id);}
  @Public()
  @Get('public/:id/cover')
  async publicCover(@Param('id',ParseUUIDPipe) id:string) {return responseFile(await this.search.photo(id));}
  @Public()
  @Get('public/:id/catalog')
  @ApiOperation({summary:'Chi tiết xe, nhà cung cấp và thư viện ảnh công khai'})
  catalog(@Param('id',ParseUUIDPipe) id:string) {return this.search.detail(id);}
  @Public()
  @Get('public/:id/photos/:photoId')
  async publicPhoto(@Param('id',ParseUUIDPipe) id:string,@Param('photoId',ParseUUIDPipe) photoId:string) {
    return responseFile(await this.search.photo(id,photoId));
  }
  @Get(':id')
  detail(@CurrentUser() actor:Actor,@Param('id',ParseUUIDPipe) id:string) {return this.vehicles.detail(actor,id);}
  @Patch(':id')
  update(@CurrentUser() actor:Actor,@Param('id',ParseUUIDPipe) id:string,@Body() body:EditVehicleDto,@Req() req:ActorRequest) {
    return this.vehicles.update(actor,id,body,req.correlationId);
  }
  @Post(':id/price')
  price(@CurrentUser() actor:Actor,@Param('id',ParseUUIDPipe) id:string,@Body() body:VehiclePriceDto,@Req() req:ActorRequest) {
    return this.vehicles.price(actor,id,body,req.correlationId);
  }
  @Post(':id/submit')
  submit(@CurrentUser() actor:Actor,@Param('id',ParseUUIDPipe) id:string,@Body() body:VehicleVersionDto,@Req() req:ActorRequest) {
    return this.vehicles.submit(actor,id,body.version,req.correlationId);
  }
  @Post(':id/listing')
  listing(@CurrentUser() actor:Actor,@Param('id',ParseUUIDPipe) id:string,@Body() body:VehicleListingDto,@Req() req:ActorRequest) {
    return this.vehicles.listing(actor,id,body,req.correlationId);
  }
  @Post(':id/transfer')
  transfer(@CurrentUser() actor:Actor,@Param('id',ParseUUIDPipe) id:string,@Body() body:VehicleTransferDto,@Req() req:ActorRequest) {
    return this.vehicles.transfer(actor,id,body,req.correlationId);
  }
  @Post(':id/media')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file',{limits:{fileSize:FILE_LIMIT,files:1,fields:9,parts:10,fieldSize:1024}}))
  upload(@CurrentUser() actor:Actor,@Param('id',ParseUUIDPipe) id:string,@Body() body:VehicleMediaDto,
    @UploadedFile() file:UploadedVehicleFile|undefined,@Req() req:ActorRequest) {
    return this.vehicles.upload(actor,id,body,file,req.correlationId);
  }
  @Post(':id/photos/order')
  order(@CurrentUser() actor:Actor,@Param('id',ParseUUIDPipe) id:string,@Body() body:VehiclePhotoOrderDto,@Req() req:ActorRequest) {
    return this.vehicles.orderPhotos(actor,id,body,req.correlationId);
  }
  @Get(':id/media/:mediaId')
  async media(@CurrentUser() actor:Actor,@Param('id',ParseUUIDPipe) id:string,@Param('mediaId',ParseUUIDPipe) mediaId:string) {
    const item=await this.vehicles.bytes(actor,id,mediaId);
    return responseFile(item.content,item.kind==='DOCUMENT');
  }
  @Delete(':id/media/:mediaId')
  remove(@CurrentUser() actor:Actor,@Param('id',ParseUUIDPipe) id:string,@Param('mediaId',ParseUUIDPipe) mediaId:string,
    @Body() body:VehicleVersionDto,@Req() req:ActorRequest) {
    return this.vehicles.removeMedia(actor,id,mediaId,body.version,req.correlationId);
  }
}

@ApiTags('STAFF Vehicle Review')
@ApiBearerAuth()
@Controller('staff/vehicles')
@UseGuards(RolesGuard)
@Roles('STAFF')
class StaffVehiclesController {
  constructor(private readonly vehicles:VehiclesService) {}

  @Get()
  list(@Query() query:VehicleReviewQueryDto) {return this.vehicles.staffList(query.reviewStatus,query.duplicates==='1');}
  @Get(':id')
  detail(@CurrentUser() actor:Actor,@Param('id',ParseUUIDPipe) id:string) {return this.vehicles.detail(actor,id,true);}
  @Post(':id/review')
  review(@CurrentUser() actor:Actor,@Param('id',ParseUUIDPipe) id:string,@Body() body:VehicleReviewDto,@Req() req:ActorRequest) {
    return this.vehicles.review(actor,id,body,req.correlationId);
  }
  @Get(':id/media/:mediaId')
  async media(@CurrentUser() actor:Actor,@Param('id',ParseUUIDPipe) id:string,@Param('mediaId',ParseUUIDPipe) mediaId:string) {
    const item=await this.vehicles.bytes(actor,id,mediaId,true);
    return responseFile(item.content,item.kind==='DOCUMENT');
  }
}

@Module({
  imports:[ProvidersModule, AuditModule, RolesModule, SearchModule,BookingScheduleModule],
  controllers:[VehiclesController, StaffVehiclesController],
  providers:[VehicleAccess,VehiclesService,{provide:VEHICLE_OBLIGATIONS,useExisting:BookingSchedule}],
  exports:[VehicleAccess],
})
export class VehiclesModule {}
