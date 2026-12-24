import {
  Body, Controller, Delete, Get, Module, Param, ParseUUIDPipe, Patch, Post, Query, Req, StreamableFile, UploadedFile, UseGuards, UseInterceptors,
} from '@nestjs/common';
import {FileInterceptor} from '@nestjs/platform-express';
import {ApiBearerAuth,ApiConsumes,ApiOperation,ApiTags} from '@nestjs/swagger';
import {AuditModule} from '../audit/audit.module';
import {CurrentUser, Public} from '../auth/access.decorators';
import type {Actor,ActorRequest} from '../auth/access.guard';
import {ProvidersModule} from '../providers/providers.module';
import {Roles,RolesGuard,RolesModule} from '../roles/roles.module';
import {VehicleAccess} from './vehicle-access';
import {
  CreateVehicleDto,EditVehicleDto,VehicleListingDto,VehicleMediaDto,VehiclePhotoOrderDto,VehiclePriceDto,VehicleQueryDto,VehicleReviewDto,
  VehicleReviewQueryDto,VehicleTransferDto,VehicleVersionDto,
} from './vehicle.dto';
import {FILE_LIMIT,type UploadedVehicleFile} from './vehicle-file';
import {unresolvedVehicleObligations,VEHICLE_OBLIGATIONS} from './vehicle-obligations';
import {VehiclesService} from './vehicles.service';

function responseFile(content:Uint8Array, attachment=false) {
  return new StreamableFile(Buffer.from(content),{type:'image/png',
    disposition:attachment?'attachment; filename="vehicle-document.png"':'inline; filename="vehicle-image.png"'});
}

@ApiTags('Vehicles')
@ApiBearerAuth()
@Controller('vehicles')
class VehiclesController {
  constructor(private readonly vehicles:VehiclesService) {}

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
  @Get('public/:id')
  @ApiOperation({summary:'Thông tin công khai của xe đã duyệt và đủ điều kiện'})
  publicVehicle(@Param('id',ParseUUIDPipe) id:string) {return this.vehicles.publicVehicle(id);}
  @Public()
  @Get('public/:id/cover')
  async publicCover(@Param('id',ParseUUIDPipe) id:string) {return responseFile(await this.vehicles.publicCover(id));}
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
  imports:[ProvidersModule, AuditModule, RolesModule],
  controllers:[VehiclesController, StaffVehiclesController],
  providers:[VehicleAccess,VehiclesService,{provide:VEHICLE_OBLIGATIONS,useValue:unresolvedVehicleObligations}],
})
export class VehiclesModule {}
