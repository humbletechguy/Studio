// Standalone EQ settings model; no hardware control or private data.
export const frequencies = Object.freeze([25,40,63,100,160,250,400,630,1000,1600,2500,4000,6300,10000,16000]);
export const flat = () => frequencies.map(() => 0);
export const createEQ = () => ({ A: flat(), B: flat(), linked: false, range: 12 });
export function setBand(state, channel, index, gain) {
  if (!['A','B'].includes(channel) || !Number.isInteger(index) || index < 0 || index >= frequencies.length || !Number.isFinite(gain)) throw new RangeError('Invalid EQ adjustment');
  const range = state.range === 6 ? 6 : 12;
  const value = Math.max(-range, Math.min(range, gain));
  const next = {...state, A:[...state.A], B:[...state.B]};
  next[channel][index] = value;
  if (state.linked) next[channel === 'A' ? 'B' : 'A'][index] = value;
  return next;
}
export function resetEQ(state, channel) {
  return frequencies.reduce((next, _, index) => setBand(next, channel, index, 0), state);
}
export function snapshotEQ(state) {
  return { A:[...state.A], B:[...state.B], linked:!!state.linked, range:state.range };
}
