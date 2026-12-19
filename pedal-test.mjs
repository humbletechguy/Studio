import assert from 'node:assert/strict';
import fs from 'node:fs';
import {models,pedalIds,panelHTML,applyControl,choiceAngle,formatValue,limits} from './equipment.js';
const saved={};
let count=0;
for(const id of pedalIds){
  const controls=models[id].groups.flatMap(g=>g.controls);
  const settings={};
  const empty=panelHTML(id,settings,'Front','board');
  assert(!empty.includes('pedal-hardware')&&!empty.includes('pedal-switch-ref'));
  for(const c of controls){
    count++; assert(empty.includes('data-equip-control="'+c.name+'"'));
    assert(applyControl(id,settings,c.name,c.kind==='choice'?c.values.at(-1):'25'));
    if(c.kind==='choice') assert.equal(choiceAngle(c,settings[c.name]),135);
  }
  saved[id]=JSON.parse(JSON.stringify(settings));
  const recalled=panelHTML(id,saved[id],'Front','board');
  for(const c of controls)assert(recalled.includes(c.kind==='choice'?'selected value="'+c.values.at(-1).replaceAll('&','&amp;')+'"':'value="25"'));
  assert.deepEqual(settings,saved[id]);
}
assert.equal(count,31);
const source=fs.readFileSync('app.js','utf8');
const listener=source.split('\n').find(l=>l.startsWith("document.addEventListener('input',ev=>{let el=ev.target;if(!el.dataset?.equipControl"));
let inputHandler;const document={addEventListener:(_,handler)=>inputHandler=handler};const deviceState=id=>saved[id];const redrawDevice=()=>{};
eval(listener);
const css={setProperty(k,v){this[k]=v}};const output={textContent:''};const classes={toggle(k,v){this[k]=v},remove(k){this[k]=false}};
const label={classList:classes,querySelector(s){return s==='output'?output:{style:css}}};
const select={dataset:{equipId:'gear-29',equipTarget:'board',equipControl:'Mode'},value:'Sample & Hold',closest:()=>label};
inputHandler({target:select});assert.equal(saved['gear-29'].Mode,'Sample & Hold');assert.equal(output.textContent,'Sample & Hold');assert.equal(css['--selector-angle'],'0deg');
select.value='';inputHandler({target:select});assert(!Object.hasOwn(saved['gear-29'],'Mode'));assert.equal(output.textContent,'Unset');assert(classes.unset);
const input={dataset:{equipId:'gear-28',equipTarget:'board',equipControl:'Level'},value:'50',closest:()=>label,setAttribute(k,v){this[k]=v}};
inputHandler({target:input});assert.equal(saved['gear-28'].Level,50);assert.equal(css['--rotation'],'0deg');assert.equal(output.textContent,'12:00');assert.equal(input['aria-valuetext'],'12:00');
assert(panelHTML('gear-28',JSON.parse(JSON.stringify(saved['gear-28']))).includes('value="50"'));
assert(!source.split('\n').find(x=>x.startsWith('function miniBoard')).includes('pedal-switches'));
console.log('PASS: 6 models, 31 settings, selected and unset rendering, selector updates, knob updates, serialization, no footswitches');
