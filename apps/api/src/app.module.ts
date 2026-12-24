import {Module} from '@nestjs/common';
import {APP_GUARD} from '@nestjs/core';
import {ConfigModule} from '@nestjs/config';
import {ThrottlerGuard,ThrottlerModule} from '@nestjs/throttler';
import {resolve} from 'node:path';
import {validateEnv} from './config/env';
import {PrismaModule} from './database/prisma.module';
import {AuthModule} from './auth/auth.module';
import {UsersModule} from './users/users.module';
import {RolesModule} from './roles/roles.module';
import {AuditModule} from './audit/audit.module';
import {HealthModule} from './health/health.module';
import {ProvidersModule} from './providers/providers.module';
import {VehiclesModule} from './vehicles/vehicles.module';
@Module({imports:[ConfigModule.forRoot({isGlobal:true,envFilePath:resolve(__dirname,'../../../.env'),validate:validateEnv}),ThrottlerModule.forRoot([{ttl:60000,limit:60}]),PrismaModule,AuthModule,UsersModule,RolesModule,AuditModule,HealthModule,ProvidersModule,VehiclesModule],providers:[{provide:APP_GUARD,useClass:ThrottlerGuard}]})
export class AppModule {}
