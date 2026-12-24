import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {encryptCredentials, decryptCredentials} from '../lib/google-crypto.js';
const a='00000000-0000-4000-8000-000000000001', b='00000000-0000-4000-8000-000000000002';
const tokens={accessToken:'synthetic-access',refreshToken:'synthetic-refresh'};
const env='GOOGLE_TOKEN_ENCRYPTION_KEY';
test('credential encryption security and envelope',()=>{
 const previous=process.env[env];
 try {
 const key=randomBytes(32).toString('base64url');
 process.env[env]=key;
 const row=encryptCredentials(a,tokens);
 assert.deepEqual(decryptCredentials(a,row),tokens);
 assert.notEqual(encryptCredentials(a,tokens).ciphertext,row.ciphertext);
 assert.throws(()=>decryptCredentials(b,row));
 for(const field of ['ciphertext','auth_tag']){
 const bytes=Buffer.from(row[field],'base64url');bytes[0]^=1;
 assert.throws(()=>decryptCredentials(a,{...row,[field]:bytes.toString('base64url')}));
 }
 assert.equal(row.iv.length,16);
 assert.equal(row.auth_tag.length,22);
 assert.equal(row.key_version,1);
 assert.ok(row.ciphertext.length>0);
 assert.throws(()=>decryptCredentials(a,{...row,key_version:2}));
 process.env[env]=randomBytes(32).toString('base64url');
 assert.throws(()=>decryptCredentials(a,row));
 delete process.env[env];
 assert.throws(()=>encryptCredentials(a,tokens));
 process.env[env]='invalid';
 assert.throws(()=>encryptCredentials(a,tokens));
 } finally {
 if(previous===undefined)delete process.env[env];else process.env[env]=previous;
 }
});
