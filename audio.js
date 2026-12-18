// Browser-native capture; store the browser's original encoded audio, never a renamed format.
export const MAX_AUDIO_BYTES=50*1024*1024;
const formats=['audio/mp4;codecs=mp4a.40.2','audio/mp4','audio/webm;codecs=opus','audio/webm','audio/ogg;codecs=opus','audio/ogg'];
export function extensionFor(type){const base=type.split(';')[0].toLowerCase();return ({'audio/mp4':'m4a','audio/webm':'webm','audio/ogg':'ogg','audio/wav':'wav','audio/mpeg':'mp3','audio/aac':'aac'})[base]||'audio'}
export const formatTime=seconds=>{seconds=Math.max(0,Math.floor(seconds||0));return Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0')};
export function recorderFor(stream,Recorder=MediaRecorder){
 for(const mimeType of formats){if(Recorder.isTypeSupported?.(mimeType)){try{return new Recorder(stream,{mimeType,audioBitsPerSecond:192000})}catch{}}}
 return new Recorder(stream);
}
export function setupVoiceCapture(root,{onChange=()=>{}}={}){
 const button=root.querySelector('#recordaudio'),status=root.querySelector('#audiostatus'),preview=root.querySelector('#audiopreview'),discard=root.querySelector('#discardaudio'),save=root.querySelector('button.primary');
 let stream,recorder,phase='idle',started=0,elapsed=0,timer,blobUrl,take=null,disposed=false,stopReason='';
 const set=(next,message)=>{phase=next;status.textContent=message;button.disabled=['starting','stopping'].includes(next);button.textContent=next==='recording'?'Stop recording':take?'Record again':'Record voice memo';button.classList.toggle('recording',next==='recording');discard.hidden=!take||next!=='idle';save.disabled=['starting','recording','stopping'].includes(next);onChange(next)};
 const release=()=>{clearInterval(timer);stream?.getTracks().forEach(t=>t.stop());stream=null};
 const clearPreview=()=>{preview.pause();preview.removeAttribute('src');preview.load();preview.hidden=true;if(blobUrl)URL.revokeObjectURL(blobUrl);blobUrl=null;take=null};
 const stop=(reason='')=>{if(phase!=='recording')return;stopReason=reason;elapsed=(performance.now()-started)/1000;set('stopping','Finishing recording…');clearInterval(timer);if(recorder?.state!=='inactive')recorder.stop()};
 button.onclick=async()=>{
  if(phase==='recording'){stop();return}
  if(phase!=='idle')return;
  if(take&&!confirm('Replace your unsaved voice memo?'))return;
  if(!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder==='undefined'){status.textContent='Microphone recording is unavailable here. Attach an audio file instead.';return}
  preview.pause();set('starting','Waiting for microphone permission…');
  try{
   stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:{ideal:false},noiseSuppression:{ideal:false},autoGainControl:{ideal:false}}});
   if(disposed){release();return}
   recorder=recorderFor(stream);let chunks=[],bytes=0,failed=false;stopReason='';
   recorder.ondataavailable=ev=>{if(ev.data.size){chunks.push(ev.data);bytes+=ev.data.size;if(bytes>=MAX_AUDIO_BYTES-256*1024&&phase==='recording')stop('Recording reached the file size limit.')}};
   recorder.onerror=ev=>{failed=true;release();if(!disposed)set('idle','Recording failed: '+(ev.error?.message||'microphone interrupted')+'. Try again.')};
   recorder.onstop=()=>{
    const duration=elapsed||Math.max(0,(performance.now()-started)/1000);if(phase==='recording')stopReason='Microphone stopped unexpectedly; listen before saving.';release();
    if(disposed||failed)return;
    const type=chunks.find(c=>c.type)?.type||recorder.mimeType;
    if(!bytes||!type||bytes>MAX_AUDIO_BYTES){set('idle','Recording was empty, unsupported or too large. Try a shorter take.');return}
    clearPreview();
    const file=new File(chunks,'voice-memo.'+extensionFor(type),{type});
    take={file,duration:Math.round(duration*10)/10,capturedAt:new Date().toISOString()};
    blobUrl=URL.createObjectURL(file);preview.src=blobUrl;preview.hidden=false;
    set('idle',(stopReason?stopReason+' ':'')+'Ready to save · '+formatTime(duration));
   };
   recorder.start(1000);started=performance.now();elapsed=0;set('recording','Recording · 0:00');
   timer=setInterval(()=>{if(phase==='recording')status.textContent='Recording · '+formatTime((performance.now()-started)/1000)},250);
  }catch(err){release();if(!disposed)set('idle',err.name==='NotAllowedError'?'Microphone permission denied. Allow access in your browser or attach an audio file.':'Could not record: '+err.message)}
 };
 discard.onclick=()=>{clearPreview();set('idle','Voice memo discarded.')};
 preview.onerror=()=>{if(take)status.textContent='Preview could not play this format. You can retry recording or save the original file.'};
 const dispose=()=>{disposed=true;if(recorder?.state==='recording')recorder.stop();release();clearPreview()};
 return {get take(){return take},get active(){return phase!=='idle'},get hasUnsaved(){return !!take||phase!=='idle'},dispose};
}
