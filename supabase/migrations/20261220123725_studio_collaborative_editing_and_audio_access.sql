-- Shared editing is limited to explicit song membership. Account ownership stays immutable.
create policy shared_song_update on public.studio_records for update to authenticated
using (kind='song' and exists(select 1 from public.studio_song_shares s where s.song_id=studio_records.id and s.owner_id=studio_records.owner and s.collaborator_id=(select auth.uid())))
with check (kind='song' and exists(select 1 from public.studio_song_shares s where s.song_id=studio_records.id and s.owner_id=studio_records.owner and s.collaborator_id=(select auth.uid())));

-- Never allow a caller to attach arbitrary files from another account. Existing paths
-- may be retained, and a collaborator cannot remove recordings from the shared song.
create function studio_private.guard_record_changes() returns trigger
language plpgsql set search_path='' as $$
declare actor uuid := auth.uid(); a jsonb; previous jsonb := '[]'::jsonb;
begin
 if actor is null then return new; end if;
 if tg_op='UPDATE' then
   if new.id is distinct from old.id or new.owner is distinct from old.owner then
     raise exception 'Record ownership cannot be changed' using errcode='42501';
   end if;
   if new.kind is distinct from old.kind and (old.owner<>actor or exists(select 1 from public.studio_song_shares s where s.song_id=old.id)) then
     raise exception 'Shared record type cannot be changed' using errcode='42501';
   end if;
   previous := coalesce(old.data->'attachments','[]'::jsonb);
 end if;
 if jsonb_typeof(coalesce(new.data->'attachments','[]'::jsonb)) <> 'array' then
   raise exception 'Invalid attachment list';
 end if;
 for a in select value from jsonb_array_elements(coalesce(new.data->'attachments','[]'::jsonb)) loop
   if coalesce(a->>'path','')='' then raise exception 'Invalid attachment path'; end if;
   if not previous @> jsonb_build_array(jsonb_build_object('path',a->>'path')) and split_part(a->>'path','/',1)<>actor::text then
     raise exception 'New attachments must belong to the contributor' using errcode='42501';
   end if;
 end loop;
 if tg_op='UPDATE' and old.owner<>actor then
   for a in select value from jsonb_array_elements(previous) loop
     if not coalesce(new.data->'attachments','[]'::jsonb) @> jsonb_build_array(jsonb_build_object('path',a->>'path')) then
       raise exception 'Only the song owner may remove recordings' using errcode='42501';
     end if;
   end loop;
 end if;
 return new;
end $$;
revoke all on function studio_private.guard_record_changes() from public,anon,authenticated;
create trigger studio_guard_record_changes before insert or update on public.studio_records
for each row execute function studio_private.guard_record_changes();

-- Exact attachment access; RLS on studio_records already limits this to the
-- song owner and its current collaborator. No access to other files in a folder.
create policy studio_shared_attachment_read on storage.objects for select to authenticated
using (bucket_id='studio-private' and exists(
 select 1 from public.studio_records r where r.kind='song'
 and r.data @> jsonb_build_object('attachments',jsonb_build_array(jsonb_build_object('path',storage.objects.name)))
 and (r.owner=(select auth.uid()) or exists(
 select 1 from public.studio_song_shares s where s.song_id=r.id and s.owner_id=r.owner and s.collaborator_id=(select auth.uid())
 ))
));

-- Audit the editor using the trusted session identity, and keep pre-sharing
-- history private. Only current collaborators can see revisions captured while shared.
alter table public.studio_revisions add column editor_id uuid, add column shared_with uuid;
create function studio_private.record_revision() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if old.data is distinct from new.data or old.title is distinct from new.title then
   insert into public.studio_revisions(owner,record_id,title,data,editor_id,shared_with)
   values(old.owner,old.id,old.title,old.data,auth.uid(),
     (select s.collaborator_id from public.studio_song_shares s where s.song_id=old.id and s.owner_id=old.owner limit 1));
 end if;
 new.updated_at=clock_timestamp();
 return new;
end $$;
revoke all on function studio_private.record_revision() from public,anon,authenticated;
drop trigger studio_record_revision on public.studio_records;
create trigger studio_record_revision before update on public.studio_records
for each row execute function studio_private.record_revision();
drop policy studio_owner on public.studio_revisions;
create policy studio_revision_owner_read on public.studio_revisions for select to authenticated using(owner=(select auth.uid()));
create policy studio_revision_owner_delete on public.studio_revisions for delete to authenticated using(owner=(select auth.uid()));
create policy studio_revision_shared_read on public.studio_revisions for select to authenticated
using(shared_with=(select auth.uid()) and exists(select 1 from public.studio_song_shares s where s.song_id=studio_revisions.record_id and s.owner_id=studio_revisions.owner and s.collaborator_id=(select auth.uid())));
