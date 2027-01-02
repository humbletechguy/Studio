import {test} from 'node:test';
import assert from 'node:assert/strict';
import {uploadDriveRecording} from '../google-audio.js';
const file=new File([new Uint8Array(2*1024*1024+123)],'take.wav',{type:'audio/wav'});
const prep={recordingId:'recording',uploadUrl:'https://www.googleapis.com/upload/drive/v3/files?upload_id=test'};
const json=(body,status=200)=>new Response(JSON.stringify(body),{status});
test('resumes persisted upload after interrupted chunk and verifies without uploading again',async()=>{
 const real=globalThis.fetch;let checkpoint,stage=0,actions=[];
 try{
  globalThis.fetch=async(_,options)=>{
   const b=JSON.parse(options.body);actions.push(b.action+(b.probe?':probe':''));
   if(b.action==='prepare')return json(prep,201);
   if(b.action==='chunk'&&b.offset===0){stage++;throw Error('Connection dropped after chunk')}
   if(b.probe){assert.equal(stage,1);return json({complete:false,range:'bytes=0-2097151'})}
   if(b.action==='chunk'){assert.equal(b.offset,2097152);assert.equal(atob(b.bytes).length,123);return json({complete:true,fileId:'drive-file'})}
   if(b.action==='verify'){assert.equal(b.fileId,'drive-file');if(stage===1){stage++;return json({},502)}return json({recordingId:'recording',verified:true})}
   throw Error('Unexpected request');
  };
  const run=()=>uploadDriveRecording({token:'test',songId:'song',contributorId:'owner',file,checkpoint,onCheckpoint:async value=>{checkpoint=structuredClone(value)}});
  await assert.rejects(run(),/Connection dropped/);assert.equal(checkpoint.recordingId,'recording');
  await assert.rejects(run(),/502/);assert.equal(checkpoint.fileId,'drive-file');
  assert.deepEqual(await run(),{recordingId:'recording',verified:true});
  assert.deepEqual(actions,['prepare','chunk','chunk:probe','chunk','verify','verify']);
 }finally{globalThis.fetch=real}
});
test('reconnect required produces actionable typed error and never discards file',async()=>{
 const real=globalThis.fetch;
 try{globalThis.fetch=async()=>json({code:'google_reconnect_required'},409);
  await assert.rejects(uploadDriveRecording({token:'test',songId:'song',file}),{code:'google_reconnect_required',message:'Reconnect Google Drive, then retry'});
  assert.equal(file.size,2097275);
 }finally{globalThis.fetch=real}
});
