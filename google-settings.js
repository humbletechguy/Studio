import {uploadDriveRecording} from './google-audio.js';
export function drivePreferences(userId,songId){
 const key='studio:drive:'+userId+':'+songId;
 let saved={};try{saved=JSON.parse(localStorage.getItem(key)||'{}')||{}}catch{}
 return {backup:saved.backup===true,recordings:saved.recordings===true};
}
export function setDrivePreferences(userId,songId,settings){
 if(!userId||!songId)throw new Error('Song required');
 localStorage.setItem('studio:drive:'+userId+':'+songId,JSON.stringify({backup:settings.backup===true,recordings:settings.recordings===true}));
}
export async function bindDriveSettings(root,{getToken,userId,songId}){
 const button=root.querySelector('[data-drive-connect]'),status=root.querySelector('[data-drive-status]');
 if(!button||!status)return;
 async function api(action,method='GET'){
  const token=await getToken();
  const r=await fetch('/api/google/'+action,{method,headers:{Authorization:'Bearer '+token},cache:'no-store'});
  if(!r.ok)throw new Error('Google Drive unavailable');
  return r.json();
 }
 button.disabled=true;
 try{
  const state=await api('status');
  if(!root.contains(button))return;
  status.textContent=!state.available?'Google Drive setup unavailable':state.connected?'Google Drive connected':state.reason==='reconnect_required'?'Google Drive authorization expired. Reconnect.':'Google Drive not connected';
  button.textContent=state.connected?'Disconnect Google Drive':state.reason==='reconnect_required'?'Reconnect Google Drive':'Connect Google Drive';
  button.disabled=!state.available;
  button.onclick=async()=>{
   if(state.connected&&!confirm('Disconnect Google Drive? Existing files will remain in Drive.'))return;
   button.disabled=true;
   try{
    if(state.connected){await api('disconnect','POST');await bindDriveSettings(root,{getToken,userId,songId});return}
    const result=await api('start','POST');
    const url=new URL(result.url);
    if(url.origin!=='https://accounts.google.com'||url.pathname!=='/o/oauth2/v2/auth')throw new Error('Invalid authorization destination');
    location.assign(url.href);
   }catch{status.textContent='Connection change failed. Try again.';button.disabled=false}
  };
  const upload=root.querySelector('[data-drive-upload]'),file=root.querySelector('[data-drive-file]'),progress=root.querySelector('[data-drive-progress]');
  if(upload&&file&&progress&&songId){
   upload.disabled=!state.connected;
   upload.onclick=()=>file.click();
   file.onchange=async()=>{
    const selected=file.files?.[0];if(!selected)return;
    upload.disabled=true;progress.textContent='Uploading…';
    try{await uploadDriveRecording({token:await getToken(),songId,contributorId:root.querySelector('[data-drive-contributor]')?.value||userId,file:selected,onProgress:()=>{progress.textContent='Uploading…'}});progress.textContent='Audio saved to Google Drive.'}
    catch{progress.textContent='Upload failed. Your original file is unchanged.'}
    finally{file.value='';upload.disabled=!state.connected}
   };
  }
  if(songId)for(const input of root.querySelectorAll('[data-drive-preference]')){
   const name=input.dataset.drivePreference;
   if(!['backup','recordings'].includes(name))continue;
   input.checked=drivePreferences(userId,songId)[name];
   input.disabled=!state.connected;
   input.onchange=()=>setDrivePreferences(userId,songId,{...drivePreferences(userId,songId),[name]:input.checked});
  }
 }catch{status.textContent='Google Drive unavailable';button.disabled=true}
}
