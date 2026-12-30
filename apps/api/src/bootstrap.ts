import {ArgumentsHost,Catch,ExceptionFilter,HttpException,INestApplication,Logger,ValidationPipe} from '@nestjs/common';
import {DocumentBuilder,SwaggerModule} from '@nestjs/swagger';
import helmet from 'helmet';
import {randomUUID} from 'node:crypto';
import type {Request,Response,NextFunction} from 'express';
import {HttpErrorDto} from './auth/auth.dto';
type CorrelatedRequest=Request & {correlationId:string};
// Body-parser and URL decoding errors carry their own 4xx status without being HttpExceptions.
function statusOf(error:unknown){
 if(error instanceof HttpException) return error.getStatus();
 const status=Number((error as {status?:unknown}|null)?.status);
 return Number.isInteger(status)&&status>=400&&status<500?status:500;
}
@Catch()
export class SanitizedErrorFilter implements ExceptionFilter {
 private readonly log=new Logger('HttpError');
 catch(error:unknown,host:ArgumentsHost){
 const ctx=host.switchToHttp(),req=ctx.getRequest<CorrelatedRequest>(),res=ctx.getResponse<Response>();
 const status=statusOf(error);
 const correlationId=req.correlationId||randomUUID();
 // Name and code only: database messages can contain personal or bank data.
 if(status===500){
  const {name,code}=(error??{}) as {name?:unknown;code?:unknown};
  this.log.error(`${correlationId} ${String(name??'Error')} ${String(code??'')}`.trim());
 }
 const messages:Record<number,string>={400:'Invalid request',401:'Unauthenticated',403:'Forbidden',404:'Not found',409:'Conflict',413:'Payload too large',422:'Unprocessable',429:'Too many requests',503:'Service unavailable'};
 res.status(status).json({code:'HTTP_'+status,message:messages[status]||'Request failed',correlationId});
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
  .setTitle('BonBon — API đặt xe, hợp đồng, bàn giao, trả xe, thanh toán, hoàn tiền, giải ngân, sự cố & bảo hiểm').setVersion('0.12.0').addBearerAuth().build(),
  {extraModels:[HttpErrorDto]});
 SwaggerModule.setup('docs',app,doc);
}
