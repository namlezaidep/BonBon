import argon2 from 'argon2';

export function hashPassword(value:string) {
 return argon2.hash(value,{type:argon2.argon2id});
}

export function verifyPassword(hash:string,value:string) {
 return argon2.verify(hash,value).catch(()=>false);
}
