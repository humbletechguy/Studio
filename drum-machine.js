// Sample-based drum machine. Shared audio is downloaded once and cached locally.
import {URL as BASE,KEY} from './config.js';
const names=['Kick','Snare','Closed hat','Open hat','Low tom','Mid tom','High tom','Ride','Crash','Rim','Clap','Percussion'];
let volume=.65, looping=true, recording=false, startTime=0, ctx, buffers=[], timer=null, next=0, step=0, bpm=100, pattern=names.map(()=>Array(16).fill(false)), loading;
let paused=false,starting=false,transportGeneration=0,resumeStep=0,currentStep=-1,endAt=null;
const scheduledHits=new Set(),scheduledVisuals=new Set();
function atTime(fn,time){const id=setTimeout(()=>{scheduledVisuals.delete(id);fn()},Math.max(0,(time-audio().currentTime)*1000));scheduledVisuals.add(id)}
function audio(){if(!ctx||ctx.state==='closed'){ctx=new (window.AudioContext||window.webkitAudioContext)()}return ctx}
const sampleNumbers=[24,22,18,14,17,13,10,8,4,20,21,2];
const SHARED_OWNER='cb14b3a1-2862-4926-a5bf-af255904093c';
const KIT_LIMIT=50*1024*1024, KIT_PATH=BASE+'/storage/v1/object/';
let kitOwner='', kitFiles=[], assignments=sampleNumbers.slice(), getToken=null, kitEpoch=0, kitTask=null, kitCached=false;
function kitDB(){return new Promise((resolve,reject)=>{const req=indexedDB.open('studio-private-drum-kit',1);req.onupgradeneeded=()=>req.result.createObjectStore('kits');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);req.onblocked=()=>reject(Error('Local drum cache is blocked'))})}
async function rawKitStore(mode,value,owner){const db=await kitDB();try{return await new Promise((resolve,reject)=>{const tx=db.transaction('kits',mode),store=tx.objectStore('kits'),req=mode==='readonly'?store.get(owner):store.put(value,owner);tx.oncomplete=()=>resolve(req.result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error)})}finally{db.close()}}
function kitStore(mode,value,owner=kitOwner){let timeout;return Promise.race([rawKitStore(mode,value,owner),new Promise((_,reject)=>{timeout=setTimeout(()=>reject(Error('Local drum cache timed out')),4000)})]).finally(()=>clearTimeout(timeout))}
const numberOf=f=>Number(f.name.split('-')[0]);
function validateKit(files){
  if(!Array.isArray(files)||files.length>256||!files.every(f=>/^\d+-[^/\\]+\.wav$/i.test(f.name)&&f.name.length<=200&&Number.isSafeInteger(f.size)&&f.size>44))throw Error('Invalid drum kit WAV files');
  if(new Set(files.map(numberOf)).size!==files.length||!sampleNumbers.every(n=>files.some(f=>numberOf(f)===n)))throw Error('Select all extracted WAV files, without duplicates');
}
function packKit(files){
  validateKit(files);
  const manifest=new TextEncoder().encode(JSON.stringify(files.map(f=>({name:f.name,size:f.size}))));
  const header=new ArrayBuffer(4);new DataView(header).setUint32(0,manifest.length);
  const blob=new Blob([header,manifest,...files],{type:'application/octet-stream'});
  if(blob.size>KIT_LIMIT)throw Error('The shared kit exceeds 50 MB');
  return blob;
}
function unpackKit(data){
  if(data.byteLength<5||data.byteLength>KIT_LIMIT)throw Error('Invalid shared kit size');
  const length=new DataView(data).getUint32(0);
  if(!length||length>65536||length>data.byteLength-4)throw Error('Invalid shared kit header');
  const entries=JSON.parse(new TextDecoder().decode(new Uint8Array(data,4,length)));
  if(!Array.isArray(entries)||entries.length>256)throw Error('Invalid shared kit manifest');
  let offset=4+length;
  const files=entries.map(entry=>{
    if(!entry||typeof entry.name!=='string'||!Number.isSafeInteger(entry.size)||entry.size<=44||entry.size>data.byteLength-offset)throw Error('Invalid shared kit sample');
    const file=new File([data.slice(offset,offset+entry.size)],entry.name,{type:'audio/wav'});offset+=entry.size;return file;
  });
  if(offset!==data.byteLength)throw Error('Invalid shared kit length');
  validateKit(files);return files;
}
function checkEpoch(epoch){if(epoch!==kitEpoch)throw Error('Studio account changed')}
function statusKit(message,epoch){if(epoch===kitEpoch){const el=document.querySelector('[data-drum-status]');if(el)el.textContent=message}}
async function headersFor(epoch){const provider=getToken;if(!kitOwner||!provider)throw Error('Sign in first');const token=await provider();checkEpoch(epoch);if(!token)throw Error('Sign in again');return {apikey:KEY,Authorization:'Bearer '+token}}
async function downloadKit(epoch){
  const headers=await headersFor(epoch);
  const response=await fetch(KIT_PATH+'authenticated/studio-shared-drums/kit.bin',{headers,cache:'no-store'});
  checkEpoch(epoch);
  if(response.status===404||response.status===400){const err=await response.json().catch(()=>({}));if(response.status===404||/not found|does not exist/i.test(JSON.stringify(err)))throw Error('No shared kit yet. Sean can publish it from his device.')}
  if(!response.ok)throw Error('Could not download shared kit ('+response.status+')');
  const data=await response.arrayBuffer();checkEpoch(epoch);return unpackKit(data);
}
async function installKit(files,epoch){
  validateKit(files);checkEpoch(epoch);const owner=kitOwner;
  const nextAssignments=assignments.map((n,i)=>files.some(f=>numberOf(f)===n)?n:sampleNumbers[i]);
  // Cache is optional: Safari may reject or evict IndexedDB data. Playback must still work.
  stop({preserveRequest:starting});kitFiles=files;assignments=nextAssignments;loading=null;buffers=[];kitCached=false;kitChoices();
  try{await kitStore('readwrite',{files,assignments:nextAssignments},owner);checkEpoch(epoch);kitCached=true}catch(err){checkEpoch(epoch);console.warn('Drum kit cache unavailable',err)}
}
function withKitTask(action){
  if(kitTask)return kitTask;
  const epoch=kitEpoch;
  const task=Promise.resolve().then(()=>action(epoch));kitTask=task;
  task.finally(()=>{if(kitTask===task)kitTask=null}).catch(()=>{});
  return task;
}
async function ensureKit(epoch){
  if(kitFiles.length)return;
  if(!kitOwner)throw Error('Sign in first');
  await withKitTask(async e=>{
    let saved;try{saved=await kitStore('readonly',undefined,kitOwner);checkEpoch(e);if(saved?.files?.length)validateKit(saved.files)}catch(err){checkEpoch(e);saved=null;console.warn('Drum kit cache read unavailable',err)}
    if(saved?.files?.length){kitFiles=saved.files;assignments=sampleNumbers.map((n,i)=>saved.files.some(f=>numberOf(f)===saved.assignments?.[i])?saved.assignments[i]:n);kitCached=true;kitChoices();statusKit('',e);return}
    statusKit('Downloading shared acoustic kit…',e);
    const files=await downloadKit(e);await installKit(files,e);
    statusKit('',e);
  });
  checkEpoch(epoch);
}
async function load(){
  if(!loading){
    const epoch=kitEpoch;
    const task=(async()=>{
      await ensureKit(epoch);checkEpoch(epoch);
      if(!kitFiles.length)throw Error('No drum samples installed');
      const decoded=await Promise.all(assignments.map(n=>{const f=kitFiles.find(f=>numberOf(f)===n);if(!f)throw Error('Missing sample '+n);return f.arrayBuffer().then(b=>audio().decodeAudioData(b))}));
      checkEpoch(epoch);buffers=decoded;
    })();
    loading=task;task.catch(()=>{if(loading===task)loading=null});
  }
  return loading;
}
function kitChoices(){const host=document.querySelector('[data-kit-choices]');if(!host)return;host.replaceChildren();if(!kitFiles.length)return;names.forEach((name,i)=>{const label=document.createElement('label');label.textContent=name+' ';const select=document.createElement('select');select.dataset.kitPad=i;for(const f of kitFiles){const n=numberOf(f);select.add(new Option(f.name.replace(/^\d+-/,'').replace(/\.wav$/i,'').replaceAll('-',' '),n,false,n===assignments[i]))}label.append(select);const audition=document.createElement('button');audition.type='button';audition.dataset.drumPad=i;audition.textContent='▶︎';audition.setAttribute('aria-label','Audition '+name);label.append(audition);host.append(label)})}
document.addEventListener('studio-module-toggle',e=>{
  if(!e.target.matches?.('.drum-machine')||!e.detail?.expanded||!kitOwner)return;
  const epoch=kitEpoch;ensureKit(epoch).then(()=>{if(epoch===kitEpoch)kitChoices()}).catch(err=>statusKit(err.message,epoch));
},true);
document.addEventListener('click',async e=>{
  const button=e.target.closest('[data-kit-action]');if(!button)return;
  const epoch=kitEpoch;
  try{
    if(kitTask)await kitTask.catch(()=>{});
    checkEpoch(epoch);
    if(button.dataset.kitAction==='download'){
      await withKitTask(async e=>{statusKit('Downloading shared kit…',e);const files=await downloadKit(e);await installKit(files,e);statusKit('',e)});
    }else if(button.dataset.kitAction==='publish'){
      if(kitOwner!==SHARED_OWNER)throw Error('Only Sean can publish the shared kit');
      await withKitTask(async e=>{
        const saved=kitFiles.length?{files:kitFiles}:await kitStore('readonly',undefined,kitOwner);
        checkEpoch(e);if(!saved?.files?.length)throw Error('Import your extracted WAV files before publishing');
        const blob=packKit(saved.files);const headers=await headersFor(e);
        statusKit('Publishing '+(blob.size/1024/1024).toFixed(1)+' MB shared kit…',e);
        const response=await fetch(KIT_PATH+'studio-shared-drums/kit.bin',{method:'POST',headers:{...headers,'Content-Type':'application/octet-stream','x-upsert':'true','cache-control':'0'},body:blob});
        if(!response.ok)throw Error('Could not publish shared kit ('+response.status+')');
        statusKit('Shared kit published · available to Studio logins',e);
      });
    }
  }catch(err){statusKit(err.message,epoch)}
});
document.addEventListener('change',async e=>{
  const t=e.target,epoch=kitEpoch;
  if(!t.matches('[data-kit-import],[data-kit-pad]'))return;
  try{
    if(!kitOwner)throw Error('Sign in first');
    if(kitTask)await kitTask.catch(()=>{});checkEpoch(epoch);
    if(t.matches('[data-kit-import]')){
      const files=Array.from(t.files).filter(f=>/^\d+-.*\.wav$/i.test(f.name)).sort((a,b)=>a.name.localeCompare(b.name));
      await withKitTask(async e=>{await installKit(files,e);statusKit(files.length+' local samples installed'+(kitOwner===SHARED_OWNER?' · publish to share':''),e)});
    }else{
      stop();assignments[Number(t.dataset.kitPad)]=Number(t.value);loading=null;buffers=[];
      try{await kitStore('readwrite',{files:kitFiles,assignments},kitOwner);checkEpoch(epoch);kitCached=true}catch(err){checkEpoch(epoch);kitCached=false;statusKit('Pad assignment active for this session · local cache unavailable',epoch)}
    }
  }catch(err){statusKit(err.message,epoch)}
});
function hit(i,t,dynamics=1){if(!buffers[i])return;const s=audio().createBufferSource();s.buffer=buffers[i];const g=audio().createGain();g.gain.value=dynamics*volume*levels[i]*(muted[i]||(solo.some(Boolean)&&!solo[i])?0:1);s.connect(g).connect(audio().destination);s.start(t??audio().currentTime);if(t!==undefined){scheduledHits.add(s);s.onended=()=>scheduledHits.delete(s)}const delay=Math.max(0,((t??audio().currentTime)-audio().currentTime)*1000);const flash=()=>{const pad=document.querySelector('[data-drum-pad="'+i+'"]');if(!pad||muted[i]||(solo.some(Boolean)&&!solo[i]))return;pad.classList.add('fired');clearTimeout(pad._releaseTimer);pad._releaseTimer=setTimeout(()=>pad.classList.remove('fired'),120)};if(t===undefined)setTimeout(flash,delay);else atTime(flash,t)}
function transportState(){const playing=!!timer;document.querySelectorAll('[data-drum="play"]').forEach(b=>{b.setAttribute('aria-pressed',String(playing));b.disabled=starting});document.querySelectorAll('[data-drum="pause"]').forEach(b=>{b.setAttribute('aria-pressed',String(paused));b.disabled=!playing&&!starting&&!paused});document.querySelectorAll('[data-drum="loop"]').forEach(b=>b.setAttribute('aria-pressed',String(looping)));document.querySelectorAll('[data-drum="record"]').forEach(b=>b.setAttribute('aria-pressed',String(recording)));document.querySelectorAll('[data-sequencer-position]').forEach(el=>{el.textContent=starting?'LOAD':playing||paused?String((currentStep<0?resumeStep:currentStep)+1).padStart(2,'0'):'—';el.dataset.state=starting?'loading':playing?'playing':paused?'paused':'stopped'})}
function paintStep(index){currentStep=index;document.querySelectorAll('.drum-step').forEach(x=>x.classList.toggle('current',Number(x.dataset.drumStep.split(':')[1])===index));transportState()}
function stop({pause=false,preserveRequest=false,tail=false}={}){if(!preserveRequest){transportGeneration++;starting=false}syncedPlayer=null;recording=false;clearInterval(timer);timer=null;endAt=null;for(const id of scheduledVisuals)clearTimeout(id);scheduledVisuals.clear();if(!tail){for(const source of scheduledHits){try{source.stop()}catch{}}scheduledHits.clear()}document.querySelectorAll('.drum-pad.fired,[data-drum-pad].fired,.drum-beat-lamp.lit').forEach(b=>b.classList.remove('fired','lit'));paused=pause;if(!pause){resumeStep=0;paintStep(-1)}else transportState()}
// Pause independent drum playback while the microphone is used for tuning.
export function pauseDrumsForTuner(){const key=songKey,canResume=!!timer&&looping&&!recording&&!syncedPlayer;if(timer||starting){stop({pause:canResume});refresh()}const generation=transportGeneration;return(resume=true)=>{if(resume&&canResume&&paused&&!timer&&!starting&&songKey===key&&transportGeneration===generation&&!document.hidden)document.querySelector('[data-drum="play"]')?.click()}}
function sequencerTransport(){const fr=document.documentElement.lang.startsWith('fr'),label=(en,frText)=>fr?frText:en;return '<div class="sequencer-transport" role="group" aria-label="'+label('Sequencer transport','Commandes du séquenceur')+'"><output data-sequencer-position data-state="'+(timer?'playing':paused?'paused':'stopped')+'" aria-label="'+label('Current step','Pas actuel')+'">'+(timer||paused?String((currentStep<0?resumeStep:currentStep)+1).padStart(2,'0'):'—')+'</output><div class="sequencer-keys">'+[['play','▶︎',label('Play','Lecture'),!!timer],['pause','Ⅱ',label('Pause','Pause'),paused],['stop','■',label('Stop','Arrêt'),null],['loop','↻',label('Loop','Boucle'),looping]].map(([key,icon,name,state])=>'<button type="button" data-drum="'+key+'" aria-label="'+name+'" title="'+name+'" '+(state===null?'':'aria-pressed="'+state+'"')+' '+(key==='play'&&starting||key==='pause'&&!timer&&!starting&&!paused?'disabled':'')+'>'+icon+'</button>').join('')+'</div></div>'}
const grooves={'Straight rock':['0,8','4,12','0,2,4,6,8,10,12,14'],'Classic rock':['0,6,8,10','4,12','0,2,4,6,8,10,12,14'],'Half time':['0,6,10','8','0,2,4,6,8,10,12,14'],'Indie':['0,3,8,11','4,12','0,2,4,6,8,10,12,14'],'Garage':['0,2,8,10','4,12','0,4,8,12'],'Funk':['0,3,7,10,14','4,12','0,2,3,6,8,10,11,14'],'Pocket':['0,7,10','4,12','0,2,4,6,8,10,12,14'],'Breakbeat':['0,3,8,11','4,10,12','0,2,6,8,10,14'],'Motown':['0,4,8,12','4,12','0,2,4,6,8,10,12,14'],'Soul':['0,6,10','4,12','0,2,6,8,10,14'],'Train beat':['0,8','2,6,10,14','0,4,8,12'],'Four on floor':['0,4,8,12','4,12','2,6,10,14']};
Object.assign(grooves,{'Folk':['0,8','4,12','0,4,8,12'],'Acoustic shuffle':['0,6,8','4,12','0,3,4,7,8,11,12,15'],'Country two-step':['0,8','4,12','0,2,4,6,8,10,12,14'],'Country rock':['0,6,8,14','4,12','0,2,4,6,8,10,12,14'],'Blues shuffle':['0,8,10','4,12','0,3,4,7,8,11,12,15'],'Slow blues':['0,8','4,12','0,4,8,12'],'Slow ballad':['0,10','4,12','0,4,8,12'],'Straight pop':['0,6,8,10','4,12','0,2,4,6,8,10,12,14']});
let levels=names.map(()=>1), muted=names.map(()=>false), solo=names.map(()=>false);let history=[], groove='Straight rock', swing=0,human=0;
let complexity=35,variationSeed=1,baseStyle='Straight rock';
function checkpoint(){history.push({pattern:pattern.map(r=>r.slice()),groove,complexity,variationSeed,baseStyle});if(history.length>30)history.shift()}
function preset(name='Straight rock'){groove=name;baseStyle=name;complexity=35;variationSeed=1;pattern=names.map(()=>Array(16).fill(false));(grooves[name]||grooves['Straight rock']).forEach((row,i)=>row.split(',').forEach(j=>pattern[i][Number(j)]=true))}
preset();
function generatePattern(){let seed=variationSeed>>>0;const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};const c=complexity/100,style=baseStyle,soft=/Folk|Ballad|Slow blues|Acoustic/.test(style),shuffle=/shuffle/i.test(style),funk=/Funk|Breakbeat|Indie|Pocket/.test(style);pattern=names.map(()=>Array(16).fill(false));(grooves[style]||grooves['Straight rock']).forEach((row,i)=>row.split(',').forEach(j=>pattern[i][Number(j)]=true));const add=(i,j,p)=>{if(rand()<p)pattern[i][j]=true};for(const j of [2,6,10,14]){if(!soft||c>.5)add(0,j,c*(funk?.65:.35));if(c<.2&&j%4===2)pattern[2][j]=false}for(const j of (shuffle?[3,7,11,15]:[1,3,5,7,9,11,13,15])){add(2,j,Math.max(0,c-.35)*(soft?.3:.75));if(!pattern[1][j])add(9,j,Math.max(0,c-.4)*.45)}for(const j of [6,14]){if(rand()<Math.max(0,c-.25)*(soft?.35:.8)){pattern[2][j]=false;pattern[3][j]=true}}if(c>.65&&rand()<c*(soft?.35:.8)){for(const j of [13,14,15]){pattern[2][j]=false;pattern[3][j]=false;pattern[6-(j-13)][j]=true}}if(c>.7&&rand()<c*.4){pattern[8][0]=true;pattern[2][0]=false}if(c>.5&&soft)add(11,8,c*.5);if(c>.6&&!soft&&rand()<.35){pattern[7]=pattern[2].slice();pattern[2].fill(false)}groove=style}
const timingOffset=(j,dt,sw,h)=> (j%2?sw/100*dt:0)+(Math.random()-.5)*Math.min(dt*.35,h*.003);
const hitDynamics=(i,j,h)=>Math.max(.35,Math.min(1.15,(i===2||i===7?(j%4===0?1:.85):i===9?.55:1)*(1+(Math.random()-.5)*h/35)));
let songKey=null, savePattern=null, syncedPlayer=null, sync=false, saveTimer, syncStarting=false;function autoSave(){const save=savePattern;if(!save)return;const data={steps:pattern.map(r=>r.slice()),bpm,volume,loop:looping,levels:levels.slice(),muted:muted.slice(),solo:solo.slice(),swing,human,groove,complexity,variationSeed,baseStyle};clearTimeout(saveTimer);saveTimer=setTimeout(()=>save(data).catch(e=>{const status=document.querySelector('[data-drum-status]');if(status)status.textContent=e.message}),500)}
export function setDrumTempo(value){bpm=Math.max(40,Math.min(240,Number(value)||100));const input=document.querySelector('[data-drum-tempo]');if(input)input.value=bpm;autoSave()}
export async function renderDrumTake(bars){const epoch=kitEpoch,key=songKey;bars=Math.max(1,Math.min(16,Math.round(Number(bars)||4)));const p=pattern.map(r=>r.slice()),tempo=bpm,stepTime=60/tempo/4,gains=levels.map((v,i)=>v*volume*(muted[i]||(solo.some(Boolean)&&!solo[i])?0:1)),sw=swing,h=human,name=groove;if(!p.some((r,i)=>gains[i]>0&&r.some(Boolean)))throw Error('No audible drum hits');await load();checkEpoch(epoch);if(key!==songKey)throw Error('Song changed');const rate=44100,duration=bars*16*stepTime,frames=Math.ceil(duration*rate),offline=new OfflineAudioContext(1,frames,rate);for(let j=0;j<bars*16;j++)for(let i=0;i<p.length;i++){if(!p[i][j%16]||!gains[i])continue;const src=offline.createBufferSource(),gain=offline.createGain();src.buffer=buffers[i];gain.gain.value=gains[i]*hitDynamics(i,j,h);src.connect(gain).connect(offline.destination);src.start(Math.max(0,j*stepTime+timingOffset(j,stepTime,sw,h)))}const rendered=await offline.startRendering();checkEpoch(epoch);if(key!==songKey)throw Error('Song changed');const pcm=rendered.getChannelData(0),wav=new ArrayBuffer(44+pcm.length*2),v=new DataView(wav);const str=(o,t)=>{for(let i=0;i<t.length;i++)v.setUint8(o+i,t.charCodeAt(i))};str(0,'RIFF');v.setUint32(4,wav.byteLength-8,true);str(8,'WAVE');str(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,rate,true);v.setUint32(28,rate*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);str(36,'data');v.setUint32(40,pcm.length*2,true);let peak=1;for(const x of pcm)peak=Math.max(peak,Math.abs(x));for(let i=0;i<pcm.length;i++)v.setInt16(44+i*2,Math.round(pcm[i]/peak*32767),true);return {file:new File([wav],'Drums-'+name.replace(/[^a-z0-9-]/gi,'-')+'-'+tempo+'BPM.wav',{type:'audio/wav'}),duration,capturedAt:new Date().toISOString()}}
export function drumMachine(song, persist, userId, tokenProvider){if(kitOwner!==(userId||'')){stop();kitEpoch++;kitTask=null;kitOwner=userId||'';kitFiles=[];assignments=sampleNumbers.slice();loading=null;buffers=[];kitCached=false}getToken=tokenProvider;const key=(userId||'')+':'+(song?.id||'');if(key!==songKey){stop();history=[];songKey=key;preset();levels=names.map(()=>1);muted=names.map(()=>false);solo=names.map(()=>false);swing=0;human=0;const d=song?.data?.drumPattern;if(d&&Array.isArray(d.steps)&&d.steps.length===12&&d.steps.every(row=>Array.isArray(row)&&row.length===16)){pattern=d.steps.map(row=>row.map(Boolean));bpm=Math.max(40,Math.min(240,Number(d.bpm)||100));volume=Math.max(0,Math.min(1,Number(d.volume??.65)));looping=d.loop!==false;levels=names.map((_,i)=>Math.max(0,Math.min(1,Number(d.levels?.[i]??1))));muted=names.map((_,i)=>!!d.muted?.[i]);solo=names.map((_,i)=>!!d.solo?.[i]);swing=Math.max(0,Math.min(50,Number(d.swing)||0));human=Math.max(0,Math.min(20,Number(d.human)||0));groove=Object.hasOwn(grooves,d.groove)?d.groove:'Custom';baseStyle=Object.hasOwn(grooves,d.baseStyle)?d.baseStyle:(groove==='Custom'?'Straight rock':groove);complexity=Math.max(0,Math.min(100,Number(d.complexity??35)));variationSeed=Number(d.variationSeed)||1}else{bpm=Math.max(40,Math.min(240,Number(song?.data?.bpm||song?.data?.tempo)||100));volume=.65;looping=true}sync=false}savePattern=song?.id?persist:null;return '<section class="drum-machine" data-room-module="drums" data-compact="true"><div class="module-heading"><span class="drum-brand">Drum Machine <small>RHYTHM / 12</small></span><span class="drum-mini-pads" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></span><i class="drum-beat-lamp" aria-hidden="true"></i><button type="button" class="module-toggle" data-module-toggle aria-label="Expand Drum Machine" aria-expanded="false">›</button></div><div class="drum-face"><div class="drum-lcd"><label>BPM <input type="number" min="40" max="240" value="'+bpm+'" data-drum-tempo style="touch-action:none;cursor:ns-resize" aria-label="BPM, drag up or down to adjust"></label><select data-drum-preset aria-label="Rhythm preset">'+(groove==='Custom'?'<option value="Custom" selected disabled>Custom</option>':'')+Object.keys(grooves).map(n=>'<option '+(n===groove?'selected':'')+'>'+n+'</option>').join('')+'</select><div class="drum-level" aria-label="Drum level"><span>LVL</span><input class="drum-volume-knob" type="range" min="0" max="100" value="'+Math.round(volume*100)+'" data-drum-volume aria-label="Drum volume"><output data-level-value>'+Math.round(volume*100)+'</output></div></div><div class="drum-transport"><button type="button" data-drum="play" aria-label="Play" aria-pressed="'+!!timer+'" '+(starting?'disabled':'')+'>▶︎</button><button type="button" data-drum="stop" aria-label="Stop">■</button><button type="button" data-drum="record" aria-pressed="'+recording+'">● REC</button><button type="button" data-drum="loop" aria-pressed="'+looping+'">↻ LOOP</button><button type="button" class="drum-compact-action" data-drum-send aria-label="Send to Console">SEND</button><button type="button" class="drum-compact-action" data-drum="variation" aria-label="Variation">VAR</button></div><div class="drum-pads">'+names.map((n,i)=>'<button type="button" data-drum-pad="'+i+'" style="touch-action:none;user-select:none;-webkit-user-select:none"><i></i>'+n+'</button>').join('')+'</div><div class="drum-controls"><button type="button" data-drum="sync" aria-pressed="'+sync+'">With song</button><button type="button" data-drum="save" '+(savePattern?'':'disabled')+'>Save to song</button></div><div class="drum-hardware-bank"><div class="drum-hardware-actions"><label> BARS <input type="number" data-drum-bars min="1" max="16" value="4"></label><button type="button" data-drum-send>Send to Console</button><button type="button" data-drum="variation">↻ Variation</button></div><div class="drum-faders">'+[['Complexity','complexity',100,complexity],['Swing','swing',50,swing],['Humanize','human',20,human]].map(([label,key,max,value])=>'<label class="drum-fader"><span>'+label+'</span><span class="drum-fader-track"><input type="range" min="0" max="'+max+'" value="'+value+'" data-drum-'+key+'></span><output data-drum-readout="'+key+'">'+Math.round(value/max*100)+'</output></label>').join('')+'</div></div><div class="drum-editors"><details class="drum-editor"><summary>Pattern</summary><div class="drum-grid hardware-sequencer">'+sequencerTransport()+'<div class="sequencer-edit"><button type="button" data-drum="clear">Clear Pattern</button><button type="button" data-drum="undo">Undo</button></div><div class="drum-row drum-beat-header"><span>STEP</span>'+[1,2,3,4].map(n=>'<b>'+String(n).padStart(2,'0')+'</b>').join('')+'</div>'+names.map((n,i)=>'<div class="drum-row"><span title="'+n+'">'+['KICK','SNARE','CL HAT','OP HAT','LOW TOM','MID TOM','HI TOM','RIDE','CRASH','RIM','CLAP','PERC'][i]+'</span>'+pattern[i].map((on,j)=>'<button type="button" class="drum-step'+(on?' on':'')+(currentStep===j&&(timer||paused)?' current':'')+'" data-drum-step="'+i+':'+j+'" aria-label="'+n+' step '+(j+1)+'" aria-pressed="'+on+'"></button>').join('')+'</div>').join('')+'<div class="drum-sequencer-footer"><span>16 STEP SEQUENCER</span><span>4/4</span></div></div></details><details class="drum-editor"><summary>Mixer</summary><div class="drum-mixer">'+names.map((n,i)=>'<div class="drum-channel"><small title="'+n+'">'+['KICK','SNARE','CL HAT','OP HAT','LO TOM','MID TOM','HI TOM','RIDE','CRASH','RIM','CLAP','PERC'][i]+'</small><input type="range" min="0" max="1" step=".01" value="'+levels[i]+'" data-channel-level="'+i+'" aria-label="'+n+' level"><button type="button" data-channel-mute="'+i+'" aria-pressed="'+muted[i]+'">M</button><button type="button" data-channel-solo="'+i+'" aria-pressed="'+solo[i]+'">S</button></div>').join('')+'</div></details><details class="drum-editor"><summary>Kit</summary><details class="kit-management"><summary>Kit management</summary><button type="button" data-kit-action="download">Download shared kit</button>'+(kitOwner===SHARED_OWNER?'<button type="button" data-kit-action="publish">Publish local kit</button>':'')+'<label>Import local WAV files<input type="file" multiple accept=".wav,audio/wav" data-kit-import></label></details><div data-kit-choices></div></details></div><small data-drum-status role="status"></small></div></section>'}
function refresh(){const c=document.querySelector('[data-drum-complexity]');if(c)c.value=complexity;for(const [key,v,max] of [['complexity',complexity,100],['swing',swing,50],['human',human,20]]){const out=document.querySelector('[data-drum-readout="'+key+'"]');if(out)out.value=Math.round(v/max*100)}transportState();const select=document.querySelector('[data-drum-preset]');if(select){let custom=select.querySelector('option[value="Custom"]');if(groove==='Custom'&&!custom){custom=new Option('Custom','Custom');custom.disabled=true;select.add(custom,0)}select.value=groove}const level=document.querySelector('[data-level-value]');if(level)level.textContent=Math.round(volume*100);const knob=document.querySelector('[data-drum-volume]');if(knob){knob.value=Math.round(volume*100);knob.style.setProperty('--dial-angle',(-135+volume*270)+'deg')}document.querySelectorAll('[data-drum="loop"]').forEach(b=>b.setAttribute('aria-pressed',String(looping)));document.querySelectorAll('[data-drum="record"]').forEach(b=>b.setAttribute('aria-pressed',String(recording)));document.querySelectorAll('[data-drum-step]').forEach(b=>{const [i,j]=b.dataset.drumStep.split(':').map(Number);b.classList.toggle('on',pattern[i][j]);b.setAttribute('aria-pressed',String(pattern[i][j]))})}
document.addEventListener('click',e=>{const button=e.target.closest('[data-level-adjust]');if(!button)return;volume=Math.max(0,Math.min(1,Math.round((volume+Number(button.dataset.levelAdjust)*.05)*100)/100));refresh();autoSave()});
document.addEventListener('change',e=>{if(e.target.matches('[data-drum-tempo]')){bpm=Math.max(40,Math.min(240,Number(e.target.value)||100));e.target.value=bpm;document.dispatchEvent(new CustomEvent('studio-tempo',{detail:bpm}));autoSave()}});
let tempoDrag=null;
document.addEventListener('pointerdown',e=>{const t=e.target.closest('[data-drum-tempo]');if(tempoDrag&&!tempoDrag.t.isConnected)tempoDrag=null;if(!t||e.button!==0||tempoDrag)return;tempoDrag={t,id:e.pointerId,y:e.clientY,x:e.clientX,start:bpm,moved:false};t.setPointerCapture(e.pointerId)});
document.addEventListener('pointermove',e=>{const d=tempoDrag;if(!d||d.id!==e.pointerId)return;const dy=d.y-e.clientY,dx=e.clientX-d.x;if(!d.moved&&Math.max(Math.abs(dx),Math.abs(dy))<5)return;d.moved=true;e.preventDefault();const delta=Math.abs(dy)>=Math.abs(dx)?dy:dx;const value=Math.max(40,Math.min(240,d.start+Math.round(delta/2)));if(value!==bpm){bpm=value;d.t.value=bpm;document.dispatchEvent(new CustomEvent('studio-tempo',{detail:bpm}));autoSave()}},{passive:false});
function finishTempoDrag(e){const d=tempoDrag;if(!d||d.id!==e.pointerId)return;tempoDrag=null;if(d.moved){e.preventDefault();d.t.blur();autoSave()}}
document.addEventListener('pointerup',finishTempoDrag);document.addEventListener('pointercancel',finishTempoDrag);document.addEventListener('lostpointercapture',finishTempoDrag);document.addEventListener('visibilitychange',()=>{if(document.hidden){tempoDrag=null}else if(timer&&audio().state!=='running'){void audio().resume().catch(()=>{stop();refresh()})}});window.addEventListener('pagehide',()=>{tempoDrag=null;stop()});
async function strikePad(b){const epoch=kitEpoch,key=songKey,i=Number(b.dataset.drumPad);try{const ctx=audio();if(ctx.state!=='running')await ctx.resume();checkEpoch(epoch);if(!buffers[i])await load();checkEpoch(epoch);if(key!==songKey)return;if(ctx.state!=='running')throw Error('Tap a pad again to enable sound');hit(i);if(recording&&timer){const j=Math.max(0,Math.round((ctx.currentTime-startTime)/(60/bpm/4)))%16;pattern[i][j]=true;refresh();autoSave()}}catch(err){statusKit(err.message,epoch)}}
document.addEventListener('pointerdown',e=>{const b=e.target.closest('[data-drum-pad]');if(!b||b.disabled||(e.pointerType==='mouse'&&e.button!==0))return;e.preventDefault();void strikePad(b)},{passive:false});
document.addEventListener('click',async e=>{const b=e.target.closest('[data-drum],[data-drum-pad],[data-drum-step]');if(b?.dataset.drumPad!==undefined){if(e.detail===0)void strikePad(b);return}if(!b)return;const epoch=kitEpoch,activeSong=songKey,status=document.querySelector('[data-drum-status]');try{if(b.dataset.drum==='variation'){checkpoint();variationSeed=(Math.random()*4294967296)>>>0;generatePattern();refresh();autoSave();return}if(b.dataset.drum==='clear'){checkpoint();pattern=names.map(()=>Array(16).fill(false));groove='Custom';refresh();autoSave();return}if(b.dataset.drum==='undo'){if(history.length){const previous=history.pop();({pattern,groove,complexity,variationSeed,baseStyle}=previous);refresh();autoSave()}return}if(b.dataset.drumStep){checkpoint();const [i,j]=b.dataset.drumStep.split(':').map(Number);pattern[i][j]=!pattern[i][j];groove='Custom';refresh();autoSave();return}if(b.dataset.drum==='save'){if(!savePattern)return;await savePattern({steps:pattern.map(row=>row.slice()),bpm,volume,loop:looping,levels:levels.slice(),muted:muted.slice(),solo:solo.slice(),swing,human,groove,complexity,variationSeed,baseStyle});if(status)status.textContent='Pattern saved to song';return}if(b.dataset.drum==='sync'){sync=!sync;b.setAttribute('aria-pressed',String(sync));return}if(b.dataset.drum==='loop'){looping=!looping;if(looping)endAt=null;refresh();autoSave();return}if(b.dataset.drum==='pause'){if(timer){stop({pause:true});refresh()}else if(starting){stop();refresh()}return}if(b.dataset.drum==='stop'){const player=syncedPlayer;stop();player?.stop();refresh();return}if(b.dataset.drum==='preset'){preset();refresh();autoSave();return}if(!['play','record'].includes(b.dataset.drum))return;if(starting)return;if(timer){if(b.dataset.drum==='record'){recording=!recording;refresh()}return}
const request=++transportGeneration;starting=true;transportState();
try{await audio().resume();checkEpoch(epoch);await load();checkEpoch(epoch);if(activeSong!==songKey||request!==transportGeneration||!document.querySelector('.drum-machine'))return;kitChoices();if(audio().state!=='running'){statusKit('Kit loaded. Tap play or a pad again to enable sound.',epoch);return}
statusKit('',epoch);recording=b.dataset.drum==='record';step=paused?resumeStep:0;paused=false;next=audio().currentTime+.05;startTime=next-step*(60/bpm/4);endAt=null;
if(sync){const p=window.studioConsoleTransport;if(!p)throw Error('Select a song in the Console');syncStarting=true;try{if(p.phase()==='idle')await p.play();if(request!==transportGeneration||activeSong!==songKey)return;if(!['playing','recording'].includes(p.phase()))throw Error('Start the Console session first');syncedPlayer=p;const offset=p.position(),duration=60/bpm/4;step=Math.ceil(offset/duration)%16;next=audio().currentTime+Math.max(.01,Math.ceil(offset/duration)*duration-offset);startTime=next-step*duration}finally{syncStarting=false}}
resumeStep=step;currentStep=-1;
timer=setInterval(()=>{if(!document.querySelector('.drum-machine')||(syncedPlayer&&!['playing','recording'].includes(syncedPlayer.phase()))){stop();refresh();return}if(audio().state!=='running')return;const now=audio().currentTime;if(endAt!==null){if(now>=endAt){stop({tail:true});refresh()}return}if(next<now-.25)next=now+.01;
while(next<now+.1){const current=step,at=next,dt=60/bpm/4;pattern.forEach((row,i)=>{if(row[current])hit(i,Math.max(now,at+timingOffset(current,dt,swing,human)),hitDynamics(i,current,human))});atTime(()=>{resumeStep=(current+1)%16;paintStep(current);if(current%4===0){const lamp=document.querySelector('.drum-beat-lamp');if(lamp){lamp.classList.add('lit');setTimeout(()=>lamp.classList.remove('lit'),100)}}},at);step=(step+1)%16;next+=dt;if(step===0&&!looping&&!recording){endAt=next;break}}},25);refresh()
}catch(err){if(request===transportGeneration){stop();throw err}}finally{if(request===transportGeneration){starting=false;transportState()}}}catch(err){if(status)status.textContent=err.message}});

document.addEventListener('change',e=>{const t=e.target;if(t.matches('[data-drum-preset]')){checkpoint();preset(t.value);refresh();autoSave()}});

document.addEventListener('input',e=>{const t=e.target;if(t.matches('[data-channel-level]')){levels[Number(t.dataset.channelLevel)]=Number(t.value);autoSave()}});document.addEventListener('click',e=>{const b=e.target.closest('[data-channel-mute],[data-channel-solo]');if(!b)return;const m=b.dataset.channelMute!==undefined,arr=m?muted:solo,i=Number(m?b.dataset.channelMute:b.dataset.channelSolo);arr[i]=!arr[i];b.setAttribute('aria-pressed',String(arr[i]));autoSave()});

document.addEventListener('input',e=>{if(e.target.matches('[data-drum-volume]')){volume=Number(e.target.value)/100;refresh();autoSave()}});

document.addEventListener('studio-console-start',()=>{if(sync&&!timer&&!starting&&!syncStarting)document.querySelector('[data-drum="play"]')?.click()});
document.addEventListener('studio-console-stop',()=>{if(syncedPlayer){stop();refresh()}});

document.addEventListener('pointerdown',e=>{if(e.target.matches('[data-drum-complexity]'))checkpoint()});document.addEventListener('input',e=>{const t=e.target;if(t.matches('[data-drum-complexity]')){complexity=Number(t.value);generatePattern();refresh();autoSave()}if(t.matches('[data-drum-swing]')){swing=Number(t.value);autoSave()}if(t.matches('[data-drum-human]')){human=Number(t.value);autoSave()}});

const drumHardwareStyle=document.createElement('style');drumHardwareStyle.textContent=`
html .drum-machine .drum-hardware-bank{padding:8px;margin:8px 0;background:linear-gradient(155deg,#383d37,#242923 55%,#1e231f);border:1px solid #666b5c;border-radius:5px;box-shadow:inset 0 1px 0 #ffffff19,0 2px 3px #0006}
html .drum-machine .drum-hardware-actions{display:grid!important;grid-template-columns:minmax(62px,.75fr) minmax(0,1.4fr) minmax(0,1fr)!important;gap:5px;align-items:stretch}
html .drum-machine .drum-hardware-actions label{display:flex;align-items:center;gap:4px;font:9px monospace;color:#c7bfa3;white-space:nowrap}
html .drum-machine .drum-hardware-actions input{width:30px!important;min-width:0!important;height:30px!important;padding:2px!important;font:15px monospace!important;text-align:center;color:#e2c480;background:#191e14;border:1px solid #6c7157;border-radius:3px}
html .drum-machine .drum-hardware-actions button{width:100%!important;min-width:0!important;min-height:34px;padding:3px!important;font-size:10px!important;line-height:1.1;background:linear-gradient(#56594b,#353a32 45%,#292e27);border:1px solid #858777;border-bottom:2px solid #141913;border-radius:3px;box-shadow:inset 0 1px #ffffff22,0 2px 2px #0006;color:#e8e0cb}
html .drum-machine .drum-hardware-actions button:active{transform:translateY(1px);box-shadow:inset 0 2px 4px #0009}
html .drum-machine .drum-faders{display:grid;gap:2px;margin-top:8px;padding:5px 0 0;border-top:1px solid #73766455}
html .drum-machine .drum-fader{display:grid!important;grid-template-columns:67px minmax(0,1fr) 24px;align-items:center;gap:7px;min-height:36px;margin:0!important;padding:0!important;font:10px monospace;color:#d0cbb7}
html .drum-machine .drum-fader output{font:11px monospace;text-align:right;color:#d9bd7d}
html .drum-machine .drum-fader-track{display:flex;align-items:center;height:30px;background:repeating-linear-gradient(90deg,#8e938044 0 1px,transparent 1px 10%);background-size:100% 5px;background-position:0 2px;background-repeat:no-repeat}
html .drum-machine .drum-fader input[type=range]{appearance:none!important;-webkit-appearance:none!important;width:100%!important;min-width:0!important;height:7px!important;margin:0!important;padding:0!important;border:1px solid #111611!important;border-radius:2px!important;background:#111611!important;box-shadow:inset 0 2px 3px #000,0 1px #777b68;touch-action:pan-y}
html .drum-machine .drum-fader input[type=range]::-webkit-slider-thumb{-webkit-appearance:none!important;appearance:none!important;width:22px!important;height:23px!important;border-radius:3px!important;border:1px solid #b0b1a4!important;background:linear-gradient(90deg,#41453e,#a5a79b 20%,#777b70 45%,#292e29 48%,#292e29 52%,#9da093 55%,#777b70 80%,#454940)!important;box-shadow:0 2px 4px #000c!important}
html .drum-machine .drum-fader input[type=range]::-moz-range-thumb{width:22px;height:23px;border-radius:3px;border:1px solid #b0b1a4;background:linear-gradient(90deg,#41453e,#a5a79b 20%,#777b70 45%,#292e29 48%,#292e29 52%,#9da093 55%,#777b70 80%,#454940);box-shadow:0 2px 4px #000c}

html .drum-machine .drum-hardware-actions button{height:32px!important;min-height:32px!important;max-height:32px!important;align-self:center!important;padding:2px 4px!important}
html .drum-machine .hardware-sequencer{background:linear-gradient(#191e19,#242923);border:1px solid #626858;border-radius:5px;padding:7px 5px;box-shadow:inset 0 2px 6px #0009;gap:3px}
html .drum-machine .hardware-sequencer .drum-row{display:grid!important;grid-template-columns:48px repeat(16,minmax(0,1fr))!important;gap:2px;align-items:center;margin:0!important}
html .drum-machine .hardware-sequencer .drum-row>span{font:8px monospace!important;white-space:nowrap;color:#c5c4b1}
html .drum-machine .hardware-sequencer .drum-beat-header b{grid-column:span 4;text-align:center;font:10px monospace;color:#d9bd7d;padding:3px 0;border-bottom:1px solid #79775a}
html .drum-machine .hardware-sequencer .drum-step{width:100%!important;min-width:0!important;height:20px!important;min-height:20px!important;padding:0!important;border:1px solid #656b5d!important;border-radius:2px!important;background:linear-gradient(#53594e,#30362f)!important;box-shadow:inset 0 1px #ffffff16,0 1px 2px #0009}
html .drum-machine .hardware-sequencer .drum-step:nth-child(4n+2){border-left:2px solid #9b9270!important}
html .drum-machine .hardware-sequencer .drum-step.on{background:linear-gradient(#f4d48a,#b4873e)!important;border-color:#e2bc73!important;box-shadow:inset 0 1px #fff4c5,0 0 4px #e8b34b55}
html .drum-machine .hardware-sequencer .drum-step.current{outline:1px solid #f9e8ac!important;outline-offset:0;box-shadow:0 0 5px #ffdf85!important}
html .drum-machine .sequencer-transport{display:flex;align-items:center;justify-content:space-between;gap:7px;padding:0 1px 6px;border-bottom:1px solid #454b40;margin-bottom:2px}
html .drum-machine .sequencer-keys{display:flex;gap:5px;align-items:center}
html .drum-machine .sequencer-transport output{display:grid;place-items:center;min-width:39px;height:27px;border-radius:3px;border:1px solid #505544;background:#141b13;color:#d7bd7d;font:600 14px monospace;box-shadow:inset 0 2px 4px #000b}
html .drum-machine .sequencer-transport output[data-state="playing"]{color:#e9c880;text-shadow:0 0 6px #dfac5266}
html .drum-machine .sequencer-transport button{display:grid;place-items:center;box-sizing:border-box;width:36px!important;min-width:0!important;height:34px!important;min-height:34px!important;padding:0!important;border:1px solid #777d6c;border-bottom:2px solid #131713;border-radius:4px;background:linear-gradient(#555b50,#30372f);color:#e4ddc5;font:600 17px/1 Arial,sans-serif;box-shadow:inset 0 1px #fff2,0 2px 3px #0008;touch-action:manipulation}
html .drum-machine .sequencer-transport button[aria-pressed="true"]{color:#26291d;background:linear-gradient(#e9d098,#b28e49);border-color:#e0bf7c;box-shadow:inset 0 1px #fff5,0 0 5px #d9b15b55}
html .drum-machine .sequencer-transport button:active:not(:disabled){transform:translateY(1px)}
html .drum-machine .sequencer-transport button:disabled{opacity:.45}
html .drum-machine .sequencer-transport button:focus-visible{outline:2px solid #f1d08d;outline-offset:1px}
html .drum-machine .drum-sequencer-footer{display:flex;justify-content:space-between;font:8px monospace;color:#a9aa95;padding:6px 2px 0}
`;document.head.append(drumHardwareStyle);
document.addEventListener('input',e=>{for(const key of ['complexity','swing','human'])if(e.target.matches('[data-drum-'+key+']')){const out=document.querySelector('[data-drum-readout="'+key+'"]');if(out)out.value=Math.round(Number(e.target.value)/Number(e.target.max)*100)}});

const refinement=document.createElement('style');refinement.textContent=`
html .drum-machine .drum-controls{grid-template-columns:repeat(2,minmax(0,1fr))}
html .drum-machine .sequencer-edit{display:flex;gap:5px;justify-content:flex-end;margin:3px 0}
html .drum-machine .sequencer-edit button,html .drum-machine [data-kit-choices] button{min-height:30px;padding:3px 8px;font:10px monospace;background:linear-gradient(#51574b,#30362e);border:1px solid #777b69;border-bottom:2px solid #141914;border-radius:3px;color:#e0d8bf}
html .drum-machine .hardware-sequencer .drum-step:nth-child(4n+2){border-left:2px solid #c3a96c!important}
html .drum-machine .hardware-sequencer .drum-step.current{outline:1px solid #ffe5a0!important;box-shadow:inset 0 0 0 1px #ffe5a0,0 0 7px #e8b65c!important}
html .drum-machine .drum-editor{background:linear-gradient(145deg,#30362e,#20251f);border:1px solid #606656;border-radius:5px;padding:5px;box-shadow:inset 0 1px #ffffff12,0 2px 4px #0005}
html .drum-machine .drum-mixer{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:3px}
html .drum-machine .drum-channel{min-width:0;padding:5px 2px;display:flex;flex-direction:column;align-items:center;gap:5px;background:linear-gradient(90deg,#222820,#343a30,#222820);border:1px solid #626858;border-radius:3px}
html .drum-machine .drum-channel small{font:8px/1.2 monospace!important;letter-spacing:0!important;white-space:nowrap;min-height:12px}
html .drum-machine .drum-channel input[type=range]{appearance:none!important;-webkit-appearance:none!important;writing-mode:vertical-lr;direction:rtl;width:7px!important;height:78px!important;background:#101510!important;border:1px solid #0b100b;border-radius:2px;box-shadow:inset 0 2px 4px #000,0 1px #777b68;margin:8px 0}
html .drum-machine .drum-channel input[type=range]::-webkit-slider-thumb{appearance:none;-webkit-appearance:none;width:21px;height:16px;border:1px solid #b0b1a4;border-radius:2px;background:linear-gradient(#555b51,#a5a79b 40%,#242a23 48%,#242a23 54%,#9da093 60%,#555b51);box-shadow:0 2px 3px #000b}
html .drum-machine .drum-channel button{min-width:0;width:100%;min-height:26px;padding:2px;font:10px monospace}
html .drum-machine [data-kit-choices]{display:grid;gap:3px;margin-top:5px}
html .drum-machine [data-kit-choices] label{display:grid;grid-template-columns:65px minmax(0,1fr) 32px;align-items:center;gap:4px;margin:0;font:10px monospace}
html .drum-machine [data-kit-choices] select{min-width:0;width:100%;min-height:32px;padding:3px;font-size:12px}
html .drum-machine .kit-management{padding:5px;border:1px solid #555c4e;border-radius:3px;font-size:11px}
`;document.head.append(refinement);

const compactDrumStyle=document.createElement('style');compactDrumStyle.textContent=`
html .drum-machine .drum-transport .drum-compact-action{display:none!important}
html .drum-machine[data-compact="true"] .drum-transport .drum-compact-action{display:block!important}
html .drum-machine[data-compact="true"] .drum-transport{display:grid!important;grid-template-columns:repeat(5,minmax(0,1fr))!important;gap:4px!important}
html .drum-machine[data-compact="true"] .drum-transport button{min-width:0!important;min-height:34px!important;height:34px!important;padding:2px!important;font-size:10px!important}
html .drum-machine[data-compact="true"] .drum-transport [data-drum="record"],html .drum-machine[data-compact="true"] .drum-hardware-actions,html .drum-machine[data-compact="true"] .drum-fader:not(:has([data-drum-complexity])){display:none!important}
html .drum-machine[data-compact="true"] .drum-hardware-bank{padding:0!important;margin:5px 0 0!important;border:0!important;background:none!important;box-shadow:none!important}
html .drum-machine[data-compact="true"] .drum-faders{padding:0!important;margin:0!important;border:0!important;gap:0!important}
html .drum-machine[data-compact="true"] .drum-fader{margin:0!important;padding:0!important;min-height:32px!important}
html .drum-machine[data-compact="true"] .drum-face{padding-bottom:8px!important}
`;document.head.append(compactDrumStyle);
