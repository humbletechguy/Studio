import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomBytes } from 'node:crypto';
import { verifyState } from '../api/google/callback.js';

const secret = 'test-only-secret';
const now = 1800000000000;
const state = randomBytes(32).toString('base64url');
const valid = {sub:'test-user',nonce:state,verifier:randomBytes(48).toString('base64url'),exp:now+60000};
function sign(data, key=secret) {
 const payload=Buffer.from(JSON.stringify(data)).toString('base64url');
 return payload+'.'+createHmac('sha256',key).update('studio-google-state:'+payload).digest('base64url');
}
test('accepts valid signed state',()=>assert.deepEqual(verifyState(sign(valid),state,secret,now),valid));
test('rejects wrong signature and nonce',()=>{
 assert.equal(verifyState(sign(valid,'wrong'),state,secret,now),null);
 assert.equal(verifyState(sign(valid),randomBytes(32).toString('base64url'),secret,now),null);
});
test('rejects expired or excessive lifetime',()=>{
 for(const exp of [now-1,now,now+600001]) assert.equal(verifyState(sign({...valid,exp}),state,secret,now),null);
});
test('rejects missing owner and malformed PKCE verifier',()=>{
 for(const data of [{...valid,sub:''},{...valid,verifier:'short'}]) assert.equal(verifyState(sign(data),state,secret,now),null);
});
test('rejects malformed cookies',()=>{
 for(const cookie of [null,'invalid','a.b.c','a.=', 'x'.repeat(4097)]) assert.equal(verifyState(cookie,state,secret,now),null);
});
