// Checkpoint a resumable upload before sending bytes, and its final file ID before verification.
export async function uploadDriveRecording({token,songId,contributorId,file,checkpoint=null,onCheckpoint=async()=>{},onProgress=()=>{}}){
 const mimeType=file.type.split(';')[0]||({'wav':'audio/wav','mp3':'audio/mpeg','m4a':'audio/mp4','aiff':'audio/aiff','flac':'audio/flac','ogg':'audio/ogg','webm':'audio/webm'}[file.name.split('.').pop().toLowerCase()]);
 if(!mimeType?.startsWith('audio/')||!file.size)throw new Error('Unsupported audio file');
 async function api(body){
  const r=await fetch('/api/google/recordings',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store',signal:AbortSignal.timeout(90000)});
  const result=await r.json().catch(()=>({}));
  if(!r.ok){const err=new Error(result.code==='google_reconnect_required'?'Reconnect Google Drive, then retry':result.code==='upload_expired'?'Drive upload session expired; download the local take if retry fails': 'Drive recording request failed ('+r.status+')');err.code=result.code;err.status=r.status;throw err}
  return result;
 }
 let prepared=checkpoint,offset=0;
 const save=async state=>{await onCheckpoint(state);prepared=state};
 const start=async()=>{const result=await api({action:'prepare',songId,contributorId,name:file.name,mimeType,size:file.size});await save({...result,offset:0})};
 const validate=()=>{const url=new URL(prepared.uploadUrl);if(url.protocol!=='https:'||url.hostname!=='www.googleapis.com'||!url.pathname.startsWith('/upload/drive/'))throw Error('Invalid upload destination')};
 const verify=()=>api({action:'verify',songId,recordingId:prepared.recordingId,fileId:prepared.fileId});
 const chunk=body=>api({action:'chunk',songId,recordingId:prepared.recordingId,session:prepared.uploadUrl,...body});
 const accept=async result=>{
  if(result.complete){if(!result.fileId)throw Error('Drive did not confirm upload');await save({...prepared,fileId:result.fileId,offset:file.size});offset=file.size;return}
  const match=/^bytes=0-(\d+)$/.exec(result.range||'');const next=match?Number(match[1])+1:0;
  if(!Number.isSafeInteger(next)||next<0||next>=file.size)throw Error('Invalid Drive upload range');
  offset=next;await save({...prepared,offset});
 };
 if(prepared?.fileId)return verify();
 if(prepared){
  validate();
  try{await accept(await chunk({probe:true}))}catch(err){
   // An expired unfinished session can be restarted. A possibly completed final chunk
   // must be recovered explicitly rather than risk creating a duplicate Drive file.
   if(err.code!=='upload_expired'||prepared.finalAttempt)throw err;
   await start();
  }
 }else await start();
 validate();
 if(prepared.fileId)return verify();
 const chunkSize=2*1024*1024;
 while(offset<file.size){
  const end=Math.min(offset+chunkSize,file.size),previous=offset;
  const bytes=new Uint8Array(await file.slice(offset,end).arrayBuffer());
  let binary='';for(let i=0;i<bytes.length;i+=16384)binary+=String.fromCharCode(...bytes.subarray(i,i+16384));
  if(end===file.size&&!prepared.finalAttempt)await save({...prepared,finalAttempt:true});
  await accept(await chunk({offset,bytes:btoa(binary)}));
  if(offset<=previous||offset>end)throw Error('Drive upload interrupted');
  onProgress(offset/file.size);
 }
 if(!prepared.fileId)throw Error('Drive did not confirm upload');
 return verify();
}
