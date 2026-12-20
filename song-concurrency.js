// Compare-and-swap song edits against the database revision, retrying only after
// rebuilding the change on top of the latest version of the record.
export async function updateSongAtomically(db, id, change, {attempts = 8} = {}) {
  for (let i = 0; i < attempts; i++) {
    const current = (await db('studio_records?id=eq.' + encodeURIComponent(id)) || [])[0];
    if (!current || current.kind !== 'song') throw new Error('Song unavailable');
    if (!current.updated_at) throw new Error('Song revision unavailable');
    const patch = change(structuredClone(current));
    if (patch == null) return current;
    const rows = await db('studio_records?id=eq.' + encodeURIComponent(id) + '&updated_at=eq.' + encodeURIComponent(current.updated_at), {method:'PATCH', body:patch});
    if (rows?.[0]) return rows[0];
  }
  throw new Error('Song changed repeatedly; please retry');
}

export function appendRecording(record, attachment) {
  const attachments = record.data?.attachments || [];
  if (attachments.some(item => item.path === attachment.path)) return null;
  return {data: {...record.data, attachments: [...attachments, attachment]}};
}
