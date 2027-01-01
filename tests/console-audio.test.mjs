import test from 'node:test';
import assert from 'node:assert/strict';
import {offsetOf,trimOf,endOf,clipLength,playbackSegment,playbackIndices,audibleTrack,clipEdits,resetEdits,latencyMs,micConstraints,routeContext,PHONE_MIC,AIRPODS,audioPreferences,openRecordingInput} from '../console-audio.mjs';
test('recording an empty selected track plays every other assigned track',()=>{
 const state=[{a:{}},{a:{}},{},{a:{}}];
 assert.deepEqual(playbackIndices(state,true,2,2),[0,1,3]);
 assert.deepEqual(playbackIndices(state,true,1,1),[0,3]);
 assert.deepEqual(playbackIndices(state,false,2,null),[0,1,3]);
 assert.deepEqual(playbackIndices(state,false,2,1),[1]);
});
test('mute and solo respect the armed track exclusion',()=>{
 const state=[{a:{}},{a:{},solo:true},{a:{},mute:true}];
 assert.equal(audibleTrack(state,0,1),true);
 assert.equal(audibleTrack(state,0),false);
 assert.equal(audibleTrack(state,2,1),false);
});
test('trim and position are nondestructive and used during playback',()=>{
 const a={sessionOffset:3,mixTrimStart:.2,...clipEdits(1,6,4,10)};
 assert.equal(offsetOf(a),4);assert.equal(trimOf(a),1);assert.equal(endOf(a,10),6);assert.equal(clipLength(a,10),5);
 assert.deepEqual(playbackSegment(a,10,0),{delay:4,trim:1,duration:5});
 assert.deepEqual(playbackSegment(a,10,6),{delay:0,trim:3,duration:3});
 assert.equal(playbackSegment(a,10,9),null);
 Object.assign(a,resetEdits());assert.equal(offsetOf(a),3);assert.equal(trimOf(a),.2);assert.equal(endOf(a,10),10);
 assert.throws(()=>clipEdits(4,3,0,10));assert.throws(()=>clipEdits(1,11,0,10));
});
test('mic selection, routing fallback and latency limits',async()=>{
 assert.equal(micConstraints('').audio.deviceId,undefined);
 assert.deepEqual(micConstraints('mic').audio.deviceId,{exact:'mic'});
 assert.equal(latencyMs(999),500);assert.equal(latencyMs(-1),0);
 await routeContext({},'airpods');
 let selected;await routeContext({setSinkId:async id=>{selected=id}},'headphones');assert.equal(selected,'headphones');
 await assert.rejects(routeContext({setSinkId:async()=>{throw Error()}},'gone'),/unavailable/);
});

import {readFileSync} from 'node:fs';
const appSource=readFileSync(new URL('../app.js',import.meta.url),'utf8');
test('actual console transport schedules backing tracks while recording selected empty track',async()=>{
 const start=appSource.indexOf('async function startMix(overdub,onlyTrack=null)');
 const end=appSource.indexOf("play.onclick=()=>phase==='playing'",start);
 assert.ok(start>=0&&end>start);
 const sourceCode=appSource.slice(start,end);
 const make=new Function('playbackIndices','audibleTrack','playbackSegment','routeContext',sourceCode+"\n const events=[],state=[{a:{path:'track1'},volume:.8,pan:0},{a:{path:'track2',mixEditStart:1,mixEditEnd:4,mixEditOffset:2},volume:.7,pan:0},{}];\n let cursor=0,total=10,phase='idle',armed=2,playbackTrack=null,inlineCapture=null,inlineTake=null,inlineSaving=false,layerContext=null,layerGeneration=0,layerReset,frame=0,mixLive=null,loop=false;\n const valid=()=>true,pending=()=>false,songId='test',occupied=()=>[0,1],status={textContent:''},paint=()=>{},draw=()=>{},notify=()=>{},stopLayers=()=>{layerGeneration++},wave=new Map(),sessionWaveCache=new Map(),computeTotal=()=>10,consolePeaks=()=>[0],audioBytes=async path=>path,audible=(i,exclude)=>audibleTrack(state,i,exclude),readAudioIO=()=>({output:'',latency:0}),layerSources=[];\n const param=()=>({value:0,setTargetAtTime(){}}),node=()=>({connect(n){return n}});class FakeContext {constructor(){this.currentTime=10;this.state='running'}async resume(){}async decodeAudioData(path){return {duration:10,path}}createGain(){return {...node(),gain:param()}}createStereoPanner(){return {...node(),pan:param()}}createDynamicsCompressor(){return {...node(),threshold:param(),knee:param(),ratio:param(),attack:param(),release:param()}}createAnalyser(){return {...node(),fftSize:256,getFloatTimeDomainData(){}}}createBufferSource(){return {...node(),start(when,trim,duration){events.push({path:this.buffer.path,when,trim,duration})}}}get destination(){return {}}}\n const window={AudioContext:FakeContext},navigator={},document={querySelectorAll:()=>[],dispatchEvent(){}},panel={closest(){return null}},CustomEvent=class{},paintSessionRack=()=>{},find=()=>({querySelector:()=>({style:{}})}),requestAnimationFrame=()=>1,cancelAnimationFrame=()=>{},inlineRecord=async()=>{inlineCapture={phase:'recording',songId,start:performance.now()}};\n return {startMix,events,snapshot:()=>({phase,inlineCapture,status:status.textContent})};");
 const fixture=make(playbackIndices,audibleTrack,playbackSegment,routeContext);
 await fixture.startMix(true,2);
 const result=fixture.snapshot();
 assert.equal(result.phase,'recording',result.status);
 assert.equal(result.inlineCapture.consoleSlot,2);
 assert.deepEqual(result.inlineCapture.backingPaths,['track1','track2']);
 assert.equal(fixture.events.length,2);
 assert.deepEqual(fixture.events.map(x=>[x.path,x.trim,x.duration]),[['track1',0,10],['track2',1,3]]);
 assert.equal(fixture.events[1].when-fixture.events[0].when,2);
});

test('preferred iPhone setup defaults to phone mic and AirPods without overriding explicit selections',()=>{
 assert.deepEqual(audioPreferences({},true),{input:PHONE_MIC,output:AIRPODS,latency:0});
 assert.deepEqual(audioPreferences({input:'usb-interface',output:'',latency:25},true),{input:'usb-interface',output:'',latency:25});
 assert.deepEqual(audioPreferences({},false),{input:'',output:'',latency:0});
});
test('preferred phone mic can be discovered after permission even when AirPods were initially chosen',async()=>{
 const calls=[],devices=[{kind:'audioinput',deviceId:'phone',label:'iPhone Microphone'},{kind:'audioinput',deviceId:'buds',label:'AirPods Pro'}];
 let permission=false,stopped=0;
 const stream=id=>{const track={label:id==='phone'?'iPhone Microphone':'AirPods Pro',getSettings:()=>({deviceId:id}),stop(){stopped++}};return {getAudioTracks:()=>[track],getTracks:()=>[track]}};
 const media={enumerateDevices:async()=>permission?devices:[],getUserMedia:async c=>{const id=c.audio.deviceId?.exact||'buds';calls.push(id);permission=true;return stream(id)}};
 const chosen=await openRecordingInput(media,PHONE_MIC);
 assert.deepEqual(calls,['buds','phone']);assert.equal(chosen.verified,true);assert.equal(chosen.label,'iPhone Microphone');assert.equal(stopped,1);
});
test('preferred phone mic will not silently record a known AirPods microphone',async()=>{
 let stopped=false;const track={label:'AirPods Pro',getSettings:()=>({deviceId:'buds'}),stop(){stopped=true}};
 const media={enumerateDevices:async()=>[{kind:'audioinput',deviceId:'buds',label:'AirPods Pro'}],getUserMedia:async()=>({getAudioTracks:()=>[track],getTracks:()=>[track]})};
 await assert.rejects(openRecordingInput(media,PHONE_MIC),/Phone microphone is not active/);assert.equal(stopped,true);
});
test('generic system microphone is allowed but never marked as verified phone mic',async()=>{
 const track={label:'Microphone',getSettings:()=>({deviceId:'opaque'}),stop(){}};
 const media={enumerateDevices:async()=>[],getUserMedia:async()=>({getAudioTracks:()=>[track],getTracks:()=>[track]})};
 assert.equal((await openRecordingInput(media,PHONE_MIC)).verified,false);
});
test('AirPods preference routes by actual exposed device ID and otherwise follows the OS',async()=>{
 let selected;const ctx={setSinkId:async id=>{selected=id}};
 const media={enumerateDevices:async()=>[{kind:'audiooutput',deviceId:'buds-output',label:'AirPods Pro'}]};
 assert.equal(await routeContext(ctx,AIRPODS,media),true);assert.equal(selected,'buds-output');
 assert.equal(await routeContext({},AIRPODS,media),false);
 assert.equal(await routeContext(ctx,AIRPODS,{enumerateDevices:async()=>[]}),false);
});
