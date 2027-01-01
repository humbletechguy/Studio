// Pure console timeline and audio device helpers. No recording files are modified.
export const seconds=v=>Number.isFinite(Number(v))?Math.max(0,Number(v)):0;
export const offsetOf=a=>seconds(a?.mixEditOffset??a?.sessionOffset);
export const trimOf=a=>seconds(a?.mixEditStart??a?.mixTrimStart);
export const endOf=(a,duration)=>Math.min(seconds(duration),a?.mixEditEnd==null?seconds(duration):seconds(a.mixEditEnd));
export const clipLength=(a,duration)=>Math.max(0,endOf(a,duration)-trimOf(a));
export function playbackSegment(a,duration,position){
 const offset=offsetOf(a),trim=trimOf(a)+Math.max(0,position-offset),end=endOf(a,duration);
 return trim<end?{delay:Math.max(0,offset-position),trim,duration:end-trim}:null;
}
// Armed track is never its own backing track; explicit audition applies only to playback.
export function playbackIndices(state,overdub,armed,onlyTrack=null){
 return state.flatMap((v,i)=>v.a&&(overdub?i!==armed:onlyTrack==null||i===onlyTrack)?[i]:[]);
}
export function audibleTrack(state,i,exclude=-1){
 return i!==exclude&&!!state[i]?.a&&!state[i].mute&&(!state.some((v,j)=>j!==exclude&&v.a&&v.solo&&!v.mute)||!!state[i].solo);
}
export function clipEdits(start,end,offset,duration){
 const d=seconds(duration),s=seconds(start),e=seconds(end),o=seconds(offset);
 if(!d||s>=e||e>d+.0001)throw Error('Choose a non-empty range within the original recording.');
 return {mixEditStart:s,mixEditEnd:Math.min(e,d),mixEditOffset:o};
}
export const resetEdits=()=>({mixEditStart:null,mixEditEnd:null,mixEditOffset:null});
export const latencyMs=v=>Math.min(500,seconds(v));
export function micConstraints(deviceId){
 return {audio:{echoCancellation:{ideal:false},noiseSuppression:{ideal:false},autoGainControl:{ideal:false},...(deviceId?{deviceId:{exact:deviceId}}:{})}};
}
export const PHONE_MIC='@phone-mic', AIRPODS='@airpods';
export function audioPreferences(saved={},preferredPhone=false){
 return {input:typeof saved.input==='string'?saved.input:preferredPhone?PHONE_MIC:'',output:typeof saved.output==='string'?saved.output:preferredPhone?AIRPODS:'',latency:latencyMs(saved.latency)};
}
const phoneMicLabel=label=>/(?:iphone|ipod)(?:.*(?:microphone|mic))?\b|(?:built.?in|internal|front|back|bottom).*\b(?:microphone|mic)\b/i.test(label||'');
const genericMicLabel=label=>/^(?:default|microphone|mic|audio input|input|)$/i.test((label||'').trim());
const listDevices=async media=>{try{return await media?.enumerateDevices?.()||[]}catch{return []}};
export async function openRecordingInput(media,selection){
 if(!media?.getUserMedia)throw Error('Microphone access is unavailable in this browser.');
 if(selection!==PHONE_MIC){
  const stream=await media.getUserMedia(micConstraints(selection));return {stream,label:stream.getAudioTracks()[0]?.label||'',verified:false};
 }
 let stream;
 try{
  let devices=await listDevices(media),phone=devices.find(d=>d.kind==='audioinput'&&d.deviceId&&d.deviceId!=='default'&&phoneMicLabel(d.label));
  stream=await media.getUserMedia(micConstraints(phone?.deviceId||''));
  let track=stream.getAudioTracks()[0];if(!track)throw Error('No recording microphone is available.');
  devices=await listDevices(media);phone=devices.find(d=>d.kind==='audioinput'&&d.deviceId&&d.deviceId!=='default'&&phoneMicLabel(d.label))||phone;
  const activeLabel=()=>track.label||devices.find(d=>d.deviceId===track.getSettings?.().deviceId)?.label||'';
  if(phone&&track.getSettings?.().deviceId!==phone.deviceId&&!phoneMicLabel(activeLabel())){
   stream.getTracks().forEach(t=>t.stop());stream=null;
   stream=await media.getUserMedia(micConstraints(phone.deviceId));track=stream.getAudioTracks()[0];
   if(!track)throw Error('No recording microphone is available.');
  }
  const label=activeLabel(),verified=phoneMicLabel(label)||!!phone&&track.getSettings?.().deviceId===phone.deviceId;
  if(!verified&&!genericMicLabel(label))throw Error('Phone microphone is not active. In Control Centre, select iPhone microphone under App Controls → Audio Input, then retry.');
  return {stream,label,verified};
 }catch(err){stream?.getTracks().forEach(t=>t.stop());throw err}
}
export async function routeContext(ctx,deviceId,media=globalThis.navigator?.mediaDevices){
 if(!deviceId||typeof ctx.setSinkId!=='function')return false;
 let id=deviceId;
 if(id===AIRPODS){const devices=await listDevices(media);id=devices.find(d=>d.kind==='audiooutput'&&d.deviceId&&d.deviceId!=='default'&&/airpods/i.test(d.label))?.deviceId;if(!id)return false}
 try{await ctx.setSinkId(id);return true}catch{throw Error('Selected output is unavailable. Open Audio I/O and choose an available output or System default.')}
}
