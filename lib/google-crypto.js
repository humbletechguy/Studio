import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';

function key(version){
 if(version!==1)throw new Error('Unsupported credential key version');
 const raw=process.env.GOOGLE_TOKEN_ENCRYPTION_KEY;
 if(typeof raw!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(raw))throw new Error('Credential encryption unavailable');
 const bytes=Buffer.from(raw,'base64url');
 if(bytes.length!==32||bytes.toString('base64url')!==raw)throw new Error('Credential encryption unavailable');
 return bytes;
}
function aad(userId,version){
 if(typeof userId!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId))throw new Error('Invalid credential owner');
 return Buffer.from('studio:google:'+version+':'+userId.toLowerCase());
}
export function encryptCredentials(userId,tokens){
 const version=1;
 const iv=randomBytes(12);
 const cipher=createCipheriv('aes-256-gcm',key(version),iv);
 cipher.setAAD(aad(userId,version));
 const ciphertext=Buffer.concat([cipher.update(JSON.stringify(tokens),'utf8'),cipher.final()]);
 return {ciphertext:ciphertext.toString('base64url'),iv:iv.toString('base64url'),auth_tag:cipher.getAuthTag().toString('base64url'),key_version:version};
}
export function decryptCredentials(userId,row){
 const version=row.key_version;
 const iv=Buffer.from(row.iv,'base64url');
 const tag=Buffer.from(row.auth_tag,'base64url');
 if(iv.length!==12||tag.length!==16)throw new Error('Invalid credential envelope');
 const decipher=createDecipheriv('aes-256-gcm',key(version),iv,{authTagLength:16});
 decipher.setAAD(aad(userId,version));
 decipher.setAuthTag(tag);
 return JSON.parse(Buffer.concat([decipher.update(Buffer.from(row.ciphertext,'base64url')),decipher.final()]).toString('utf8'));
}
