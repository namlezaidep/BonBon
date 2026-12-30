import {assertBonbonDevDatabase,isStrongLocalSecret} from '@bonbon/shared';
export function validateEnv(input:Record<string,unknown>) {
 const environment=String(input.NODE_ENV||'development');
 if(!['development','test'].includes(environment)||input.BONBON_SYNTHETIC_ONLY!=='true') throw new Error('SYNTHETIC_LOCAL_ONLY');
 assertBonbonDevDatabase(String(input.DATABASE_URL||''));
 if(!isStrongLocalSecret(String(input.JWT_SECRET||''))) throw new Error('JWT_SECRET must be a generated local secret');
 const port=Number(input.API_PORT||4100);
 if(!Number.isInteger(port)||port<1024||port>65535) throw new Error('Invalid API_PORT');
 const origin=String(input.WEB_ORIGIN||'http://localhost:4101');
 const parsed=new URL(origin);
 if(!['localhost','127.0.0.1','[::1]'].includes(parsed.hostname)||parsed.origin!==origin||parsed.protocol!=='http:') throw new Error('Local web origin only');
 const inboxKey=String(input.BONBON_MOCK_INBOX_KEY||'');
 if(inboxKey&&(!/^[a-f0-9]{64}$/.test(inboxKey)||inboxKey===input.JWT_SECRET)) throw new Error('Invalid mock inbox key');
 const accessTtl=boundedSeconds(input.AUTH_ACCESS_TTL_SECONDS,600,30,900);
 const refreshIdle=boundedSeconds(input.AUTH_REFRESH_IDLE_SECONDS,86400,60,604800);
 const maxPhotos=Number(input.VEHICLE_MAX_PHOTOS||12);
 if(!Number.isInteger(maxPhotos)||maxPhotos<1||maxPhotos>40) throw new Error('Invalid VEHICLE_MAX_PHOTOS');
 const vnpayEnv=String(input.VNPAY_ENV||'sandbox');
 if(!['sandbox','production'].includes(vnpayEnv)) throw new Error('Invalid VNPAY_ENV');
 if(vnpayEnv==='production'&&input.BONBON_SYNTHETIC_ONLY==='true') throw new Error('VNPAY_PRODUCTION_DISABLED_IN_SYNTHETIC_ENV');
 const mockSecret=String(input.MOCK_PAYMENT_WEBHOOK_SECRET||'');
 if(mockSecret&&!/^[a-f0-9]{64}$/.test(mockSecret)) throw new Error('Invalid MOCK_PAYMENT_WEBHOOK_SECRET');
 const defaultGateway=String(input.PAYMENT_GATEWAY_DEFAULT||'').toUpperCase();
 if(defaultGateway&&!['MOCK','VNPAY'].includes(defaultGateway)) throw new Error('Invalid PAYMENT_GATEWAY_DEFAULT');
 const bankKey=String(input.BANK_ENCRYPTION_KEY||'');
 if(bankKey&&bankKey.length<32) throw new Error('Invalid BANK_ENCRYPTION_KEY');
 // Unset by default: the acknowledgement SLA needs owner approval, so nothing escalates until it is configured.
 const incidentAck=input.INCIDENT_CRITICAL_ACK_MINUTES===undefined||input.INCIDENT_CRITICAL_ACK_MINUTES===''?undefined:Number(input.INCIDENT_CRITICAL_ACK_MINUTES);
 if(incidentAck!==undefined&&(!Number.isInteger(incidentAck)||incidentAck<1||incidentAck>10080)) throw new Error('Invalid INCIDENT_CRITICAL_ACK_MINUTES');
 return {...input,INCIDENT_CRITICAL_ACK_MINUTES:incidentAck,API_PORT:port,WEB_ORIGIN:origin,AUTH_ACCESS_TTL_SECONDS:accessTtl,AUTH_REFRESH_IDLE_SECONDS:refreshIdle,VEHICLE_MAX_PHOTOS:maxPhotos,VNPAY_ENV:vnpayEnv};
}

function boundedSeconds(raw:unknown,fallback:number,min:number,max:number) {
 const value=raw===undefined||raw===''?fallback:Number(raw);
 if(!Number.isInteger(value)||value<min||value>max) throw new Error('Invalid authentication duration');
 return value;
}
