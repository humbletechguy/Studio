import {mountEQ} from './eq-panel.js';
import {presetNames,presetEQ} from './eq-presets.js';
export async function mountSongEQ(root,{songId,recall,onError=console.error}){
 const initial=await recall.load(songId);
 const controls=document.createElement('div'), panel=document.createElement('div'), status=document.createElement('p');
 status.setAttribute('role','status');
 const select=document.createElement('select');select.setAttribute('aria-label','EQ starting preset');
 select.add(new Option('Choose starting preset',''));
 for(const name of presetNames)select.add(new Option(name,name));
 controls.append(select);root.replaceChildren(controls,panel,status);
 let instance, pending=false;
 function show(settings){
 instance?.destroy();
 instance=mountEQ(panel,{initial:settings,onChange:()=>{status.textContent='Unsaved settings'},onSave:async value=>{
 if(pending)return;pending=true;status.textContent='Saving…';
 try{await recall.save(songId,value);status.textContent='Saved for this song'}catch(error){status.textContent='Could not save settings';onError(error)}finally{pending=false}
 }});
 }
 select.onchange=()=>{if(select.value){show(presetEQ(select.value));status.textContent='Preset loaded — save to keep';select.value=''}};
 show(initial);
 return {destroy(){instance.destroy();root.replaceChildren()}};
}
