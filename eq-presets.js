import {createEQ,frequencies,snapshotEQ} from './eq-model.js';
const curves = {
 'Flat': [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
 'Warm vocals': [-9,-6,-3,0,1,2,0,-1,-1,0,1,1,0,-1,-2],
 'Guitar clarity': [-12,-9,-6,-3,0,-2,-2,0,1,2,3,2,0,-2,-3],
 'Bass definition': [-6,0,2,2,0,-2,-3,0,1,2,1,0,-2,-4,-6]
};
export const presetNames = Object.freeze(Object.keys(curves));
export function presetEQ(name) {
 if (!Object.hasOwn(curves,name)) throw new Error('Unknown preset');
 return {...createEQ(),A:[...curves[name]],B:[...curves[name]]};
}
export function validateEQ(value) {
 if (!value || ![6,12].includes(value.range)) throw new Error('Invalid EQ range');
 for (const c of ['A','B']) if (!Array.isArray(value[c]) || value[c].length!==frequencies.length || !value[c].every(v=>Number.isFinite(v)&&Math.abs(v)<=value.range)) throw new Error('Invalid EQ bands');
 return snapshotEQ(value);
}
// Adapter intentionally accepts the host app's authenticated storage implementation.
export function createEQRecall({read,write}) {
 if(typeof read!=='function'||typeof write!=='function') throw new TypeError('Storage adapter required');
 const key=(songId)=>{if(typeof songId!=='string'||!songId.trim())throw new Error('Song ID required');return 'eq:'+songId};
 return {
  async load(songId){const value=await read(key(songId));return value==null?createEQ():validateEQ(value)},
  async save(songId,state){const value=validateEQ(state);await write(key(songId),value);return value}
 };
}
