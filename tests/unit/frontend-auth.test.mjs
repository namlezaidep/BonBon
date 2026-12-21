import test from 'node:test';
import assert from 'node:assert/strict';
import {readiness} from '../../apps/web/lib/api.ts';
import {newRefreshToken,tokenHash} from '../../apps/api/src/auth/token.ts';
test('refresh tokens are random opaque 256-bit values; persist digest not raw',()=>{const a=newRefreshToken(),b=newRefreshToken();assert.match(a,/^[a-f0-9]{64}$/);assert.notEqual(a,b);assert.notEqual(tokenHash(a),a);assert.equal(tokenHash(a),tokenHash(a));});
test('frontend accepts only truthful healthy response',async()=>{const previous=globalThis.fetch;try{globalThis.fetch=async()=>new Response(JSON.stringify({status:'ok',database:'up'}),{status:200});assert.deepEqual(await readiness(),{status:'ok',database:'up'});globalThis.fetch=async()=>new Response(JSON.stringify({status:'ok'}),{status:200});assert.equal((await readiness()).status,'unavailable');}finally{globalThis.fetch=previous;}});
test('frontend reports unavailable on 503 or network failure',async()=>{const previous=globalThis.fetch;try{globalThis.fetch=async()=>new Response(null,{status:503});assert.equal((await readiness()).status,'unavailable');globalThis.fetch=async()=>{throw Error('offline')};assert.equal((await readiness()).status,'unavailable');}finally{globalThis.fetch=previous;}});
