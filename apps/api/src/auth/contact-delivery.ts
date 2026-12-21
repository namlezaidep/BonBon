import {Injectable,NotFoundException} from '@nestjs/common';
import {ConfigService} from '@nestjs/config';
import {timingSafeEqual} from 'node:crypto';
import type {Contact} from '@bonbon/shared';

export type ChallengePurpose = 'VERIFY'|'RESET';
export type ContactMessage = {contact:Contact;purpose:ChallengePurpose;code:string;expiresAt:Date};
export interface ContactDelivery {
 deliver(message:ContactMessage):void;
}
export const CONTACT_DELIVERY=Symbol('CONTACT_DELIVERY');

@Injectable()
export class LocalMockInbox implements ContactDelivery {
 private readonly messages=new Map<string,ContactMessage>();
 constructor(private readonly config:ConfigService) {}

 private key(contact:Contact,purpose:ChallengePurpose) {
  return purpose+':'+contact.kind+':'+contact.normalized;
 }

 deliver(message:ContactMessage) {
  if(!this.config.get('BONBON_MOCK_INBOX_KEY')) return;
  for(const [key,value] of this.messages) if(value.expiresAt.getTime()<=Date.now()) this.messages.delete(key);
  const key=this.key(message.contact,message.purpose);
  if(this.messages.size>=512&&!this.messages.has(key)) {
   const oldest=this.messages.keys().next();
   if(!oldest.done) this.messages.delete(oldest.value);
  }
  this.messages.set(key,message);
 }

 read(contact:Contact,purpose:ChallengePurpose,key:string|undefined) {
  const expected=this.config.get<string>('BONBON_MOCK_INBOX_KEY');
  if(!expected||!key||!(/^[a-f0-9]{64}$/).test(key)||
     !timingSafeEqual(Buffer.from(key,'hex'),Buffer.from(expected,'hex'))) throw new NotFoundException();
  const message=this.messages.get(this.key(contact,purpose));
  if(!message||message.expiresAt.getTime()<=Date.now()) throw new NotFoundException();
  return {code:message.code};
 }
}
