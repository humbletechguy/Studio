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
export async function routeContext(ctx,deviceId){
 if(deviceId&&typeof ctx.setSinkId==='function'){
  try{await ctx.setSinkId(deviceId)}catch{throw Error('Selected output is unavailable. Open Audio I/O and choose an available output or System default.')}
 }
}
