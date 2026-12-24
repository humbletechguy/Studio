import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {encryptCredentials,decryptCredentials} from '../lib/google-crypto.js';
import {getGoogleAccessToken,GoogleReconnectRequired} from '../lib/google-refresh.js';
import disconnect from '../api/google/disconnect.js';
test('Google credential lifecycle',async()=>{
 const user='12345678-1234-1234-1234-123456789abc';
 const scope='https://www.googleapis.com/auth/drive.file';
 const names=['GOOGLE_TOKEN_ENCRYPTION_KEY','GOOGLE_CLIENT_ID','GOOGLE_CLIENT_SECRET','SUPABASE_SERVICE_ROLE_KEY'];
 const previous=Object.fromEntries(names.map(k=>[k,process.env[k]]));
 const original=globalThis.fetch;
 try{
  for(const k of names)process.env[k]='test-only';
  process.env.GOOGLE_TOKEN_ENCRYPTION_KEY=randomBytes(32).toString('base64url');
  const old={accessToken:'old',refreshToken:'refresh',expiresAt:Date.now()-1000,scope};
  let row=encryptCredentials(user,old),calls=0,mode='success',revoked=false;
  const json=(body,status=200)=>new Response(JSON.stringify(body),{status});
  globalThis.fetch=async(url,opts)=>{
   if(url.endsWith('/auth/v1/user'))return json({id:user});
   if(url==='https://oauth2.googleapis.com/token'){
    calls++;
    assert.equal(opts.body.get('refresh_token'),'refresh');
    if(mode==='revoked')return json({error:'invalid_grant'},400);
    return json({access_token:'new',token_type:'Bearer',expires_in:3600});
   }
   if(url==='https://oauth2.googleapis.com/revoke'){
    assert.equal(opts.body.get('token'),'refresh');revoked=true;return json({});
   }
   assert.ok(url.includes('user_id=eq.'+user));
   if(opts.method==='PATCH'){
    assert.ok(url.includes('iv=eq.'+row.iv));
    if(mode==='race'){
     row=encryptCredentials(user,{...old,accessToken:'winner',expiresAt:Date.now()+3600000});
     return json([]);
    }
    row=JSON.parse(opts.body);return json([row]);
   }
   if(opts.method==='DELETE'){
    assert.ok(url.includes('iv=eq.'+row.iv));const removed=row;row=null;return json([removed]);
   }
   return json(row?[row]:[]);
  };
  assert.equal(await getGoogleAccessToken(user),'new');
  assert.equal(decryptCredentials(user,row).refreshToken,'refresh');
  assert.equal(await getGoogleAccessToken(user),'new');
  assert.equal(calls,1);
  row=encryptCredentials(user,old);mode='revoked';
  await assert.rejects(getGoogleAccessToken(user),GoogleReconnectRequired);
  row=encryptCredentials(user,old);mode='race';
  assert.equal(await getGoogleAccessToken(user),'winner');
  let status,body;
  const res={setHeader(){},status(n){status=n;return this},json(v){body=v;return this}};
  await disconnect({method:'POST',headers:{}},res);
  assert.equal(status,401);assert.equal(revoked,false);
  await disconnect({method:'POST',headers:{authorization:'Bearer test'}},res);
  assert.equal(status,200);assert.deepEqual(body,{connected:false});assert.equal(revoked,true);assert.equal(row,null);
  await assert.rejects(getGoogleAccessToken(user),GoogleReconnectRequired);
 }finally{
  globalThis.fetch=original;
  for(const k of names){if(previous[k]===undefined)delete process.env[k];else process.env[k]=previous[k]}
 }
});
