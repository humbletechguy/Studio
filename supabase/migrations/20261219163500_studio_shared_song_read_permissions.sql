grant select on public.studio_song_shares to authenticated;
create policy collaborator_membership_read on public.studio_song_shares for select to authenticated using (collaborator_id = (select auth.uid()));
create policy shared_song_read on public.studio_records for select to authenticated using (kind = 'song' and exists (select 1 from public.studio_song_shares s where s.song_id = studio_records.id and s.collaborator_id = (select auth.uid())));
