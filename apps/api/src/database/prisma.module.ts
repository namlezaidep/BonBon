import {Global,Injectable,Module,OnModuleDestroy} from '@nestjs/common';
import {ConfigService} from '@nestjs/config';
import {PrismaPg} from '@prisma/adapter-pg';
import {PrismaClient} from '@prisma/client';
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
 constructor(config:ConfigService) {
  super({adapter:new PrismaPg({
   connectionString:config.getOrThrow<string>('DATABASE_URL'),
   connectionTimeoutMillis:5000,
   options:'-c timezone=UTC',
  })});
 }
 async onModuleDestroy(){await this.$disconnect();}
}
@Global()
@Module({providers:[PrismaService],exports:[PrismaService]})
export class PrismaModule {}
