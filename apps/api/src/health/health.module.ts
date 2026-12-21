import {Controller,Get,Module,ServiceUnavailableException} from '@nestjs/common';
import {ApiOkResponse,ApiServiceUnavailableResponse,ApiTags} from '@nestjs/swagger';
import {SkipThrottle} from '@nestjs/throttler';
import {PrismaService} from '../database/prisma.module';
import {Public} from '../auth/access.decorators';
@ApiTags('health')
@SkipThrottle()
@Public()
@Controller('health')
export class HealthController {
 constructor(private db:PrismaService){}
 @Get('live') @ApiOkResponse({schema:{example:{status:'ok'}}})
 live(){return {status:'ok' as const};}
 @Get('ready') @ApiOkResponse({schema:{example:{status:'ok',database:'up'}}}) @ApiServiceUnavailableResponse()
 async ready(){
  try{await this.db.$queryRaw`SELECT 1`;return {status:'ok' as const,database:'up' as const};}
  catch{throw new ServiceUnavailableException('Database not ready');}
 }
}
@Module({controllers:[HealthController]})
export class HealthModule {}
