import {test} from 'node:test';
import assert from 'node:assert/strict';
import {updateSongAtomically, appendRecording} from '../song-concurrency.js';

function store() {
  let record = {id:'song',kind:'song',updated_at:'0',data:{notes:'keep',attachments:[]}};
  let version = 0;
  const db = async (query, options = {}) => {
    if (!options.method) { const copy = structuredClone(record); await Promise.resolve(); return [copy]; }
    const expected = decodeURIComponent(query.split('updated_at=eq.')[1]);
    if (record.updated_at !== expected) return [];
    record = {...record,...options.body,updated_at:String(++version)};
    return [structuredClone(record)];
  };
  return {db, get:()=>record};
}
test('concurrent uploads both survive and retrying a path is idempotent', async()=>{
  const s=store();
  await Promise.all(['one','two'].map(path=>updateSongAtomically(s.db,'song',r=>appendRecording(r,{path}))));
  assert.deepEqual(s.get().data.attachments.map(x=>x.path).sort(),['one','two']);
  await updateSongAtomically(s.db,'song',r=>appendRecording(r,{path:'one'}));
  assert.equal(s.get().data.attachments.length,2);
  assert.equal(s.get().data.notes,'keep');
});
test('gives up after repeated conflicts rather than overwrite',async()=>{
  const db=async(_q,o={})=>o.method?[]:[{id:'song',kind:'song',updated_at:'v1',data:{}}];
  await assert.rejects(updateSongAtomically(db,'song',()=>({data:{notes:'new'}}),{attempts:2}),/changed repeatedly/);
});
test('does not patch inaccessible songs or songs without a revision',async()=>{
  await assert.rejects(updateSongAtomically(async()=>[],'x',()=>({})),/Song unavailable/);
  await assert.rejects(updateSongAtomically(async()=>[{kind:'song'}],'x',()=>({})),/revision unavailable/);
});
