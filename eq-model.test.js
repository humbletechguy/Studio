import test from 'node:test';
import assert from 'node:assert/strict';
import {createEQ,setBand,resetEQ} from './eq-model.js';
import {presetEQ,createEQRecall,validateEQ} from './eq-presets.js';
test('independent channels and immutable updates',()=>{const original=createEQ();const next=setBand(original,'A',3,8);assert.equal(next.A[3],8);assert.equal(next.B[3],0);assert.equal(original.A[3],0)});
test('linked channels respect gain range',()=>{const next=setBand({...createEQ(),linked:true,range:6},'B',4,20);assert.equal(next.A[4],6);assert.equal(next.B[4],6);assert.deepEqual(resetEQ(next,'A').B,createEQ().B)});
test('invalid bands rejected',()=>{assert.throws(()=>setBand(createEQ(),'A',15,1));assert.throws(()=>validateEQ({...createEQ(),A:[1]}))});
test('presets return independent arrays',()=>{const p=presetEQ('Warm vocals');p.A[0]=0;assert.equal(presetEQ('Warm vocals').A[0],-9);assert.equal(p.B[0],-9)});
test('song recall isolates songs',async()=>{const data=new Map();const recall=createEQRecall({read:k=>data.get(k),write:(k,v)=>data.set(k,v)});await recall.save('one',setBand(createEQ(),'A',3,5));assert.equal((await recall.load('one')).A[3],5);assert.equal((await recall.load('two')).A[3],0)});
