import {ArgumentsHost,Catch,ExceptionFilter,HttpException,INestApplication,ValidationPipe} from '@nestjs/common';
import {DocumentBuilder,SwaggerModule} from '@nestjs/swagger';
import helmet from 'helmet';
import {randomUUID} from 'node:crypto';
import type {Request,Response,NextFunction} from 'express';
import {HttpErrorDto} from './auth/auth.dto';
type CorrelatedRequest=Request & {correlationId:string};
@Catch()
export class SanitizedErrorFilter implements ExceptionFilter {
 catch(error:unknown,host:ArgumentsHost){
 const ctx=host.switchToHttp(),req=ctx.getRequest<CorrelatedRequest>(),res=ctx.getResponse<Response>();
 const status=error instanceof HttpException?error.getStatus():500;
 const messages:Record<number,string>={400:'Invalid request',401:'Unauthenticated',403:'Forbidden',404:'Not found',409:'Conflict',422:'Unprocessable',429:'Too many requests',503:'Service unavailable'};
 res.status(status).json({code:'HTTP_'+status,message:messages[status]||'Request failed',correlationId:req.correlationId||randomUUID()});
 }
}
export function configureApp(app:INestApplication,webOrigin:string){
 app.use(helmet({contentSecurityPolicy:false})); // Swagger dev-only; production disabled in validateEnv.
 app.use((req:CorrelatedRequest,res:Response,next:NextFunction)=>{
  req.correlationId=randomUUID();
  res.setHeader('X-Correlation-Id',req.correlationId);
  if (/^\/v1(?:\/|\?|$)/.test(req.url)) req.url='/api'+req.url;
  if (/^\/api\/v1(?:\/|\?|$)/.test(req.url)) res.setHeader('Cache-Control','no-store');
  next();
 });
 app.enableCors({origin:webOrigin,credentials:false,allowedHeaders:['Content-Type','Authorization','Idempotency-Key']});
 app.setGlobalPrefix('api/v1');
 app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));
 app.useGlobalFilters(new SanitizedErrorFilter());
 const doc=SwaggerModule.createDocument(app,new DocumentBuilder()
  .setTitle('BonBon — synthetic identity & provider API').setVersion('0.3.0').addBearerAuth().build(),
  {extraModels:[HttpErrorDto]});
 SwaggerModule.setup('docs',app,doc);
}
