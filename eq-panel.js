import {frequencies,createEQ,setBand,resetEQ,snapshotEQ} from './eq-model.js';
export function mountEQ(root,{initial=createEQ(),onChange=()=>{},onSave=()=>{}}={}) {
 let state=snapshotEQ(initial), channel='A';
 const el=(tag,label)=>{const n=document.createElement(tag);if(label)n.textContent=label;return n};
 function render(){
 root.replaceChildren();root.classList.add('studio-eq');
 const heading=el('h2','ART EQ341 — settings recall');root.append(heading);
 const toolbar=el('div');toolbar.className='eq-toolbar';
 for(const c of ['A','B']){const button=el('button','Channel '+c);button.type='button';button.setAttribute('aria-pressed',String(channel===c));button.onclick=()=>{channel=c;render()};toolbar.append(button)}
 const link=el('label','Link channels '),check=el('input');check.type='checkbox';check.checked=state.linked;check.onchange=()=>{state={...state,linked:check.checked};onChange(snapshotEQ(state))};link.append(check);toolbar.append(link);
 const reset=el('button','Reset channel');reset.type='button';reset.onclick=()=>{state=resetEQ(state,channel);onChange(snapshotEQ(state));render()};toolbar.append(reset);
 const save=el('button','Save settings');save.type='button';save.onclick=()=>onSave(snapshotEQ(state));toolbar.append(save);root.append(toolbar);
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 600 100');svg.setAttribute('role','img');svg.setAttribute('aria-label','EQ gain curve');
 const line=document.createElementNS(ns,'line');for(const [k,v] of Object.entries({x1:10,x2:590,y1:50,y2:50,stroke:'#777'}))line.setAttribute(k,v);svg.append(line);
 const curve=document.createElementNS(ns,'polyline');curve.setAttribute('fill','none');curve.setAttribute('stroke','#d7b77a');curve.setAttribute('stroke-width','2');svg.append(curve);root.append(svg);
 const updateCurve=()=>curve.setAttribute('points',state[channel].map((v,i)=>[10+i*580/14,50-v*3.5].join(',')).join(' '));updateCurve();
 const bands=el('div');bands.className='eq-bands';
 frequencies.forEach((hz,i)=>{const label=el('label');const name=el('span',hz>=1000?(hz/1000)+'k':String(hz));const input=el('input');input.type='range';input.min=-state.range;input.max=state.range;input.step=1;input.value=state[channel][i];input.setAttribute('aria-label',channel+' '+hz+' Hz');const value=el('output',input.value+' dB');input.oninput=()=>{state=setBand(state,channel,i,Number(input.value));value.textContent=state[channel][i]+' dB';updateCurve();onChange(snapshotEQ(state))};label.append(name,input,value);bands.append(label)});root.append(bands,el('small','Settings reference only — adjust the physical equalizer manually.'));
 }
 render();return {getSettings:()=>snapshotEQ(state),destroy:()=>root.replaceChildren()};
}
