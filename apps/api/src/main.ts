import 'reflect-metadata';
import {NestFactory} from '@nestjs/core';
import {ConfigService} from '@nestjs/config';
import {AppModule} from './app.module';
import {configureApp} from './bootstrap';
async function main(){
 const app=await NestFactory.create(AppModule,{logger:['error','warn','log']});
 const config=app.get(ConfigService);
 configureApp(app,config.getOrThrow<string>('WEB_ORIGIN'));
 app.enableShutdownHooks();
 await app.listen(config.getOrThrow<number>('API_PORT'),'127.0.0.1');
}
main().catch(()=>{console.error('BonBon API startup failed. Check local configuration and dependencies.');process.exitCode=1;});
