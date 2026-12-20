-- Break the studio_song_shares INSERT -> studio_records SELECT -> studio_song_shares cycle.
-- The helper returns only whether the currently authenticated caller owns a song.
create schema if not exists studio_private;
revoke all on schema studio_private from public, anon, authenticated;
grant usage on schema studio_private to authenticated;

create or replace function studio_private.owns_song(p_song_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null
    and exists (
      select 1 from public.studio_records r
      where r.id = p_song_id
        and r.owner = (select auth.uid())
        and r.kind = 'song'
    );
$$;
revoke all on function studio_private.owns_song(uuid) from public, anon, authenticated;
grant execute on function studio_private.owns_song(uuid) to authenticated;

alter policy owner_share_insert on public.studio_song_shares
with check (
  owner_id = (select auth.uid())
  and (
    (owner_id = 'cb14b3a1-2862-4926-a5bf-af255904093c'::uuid and collaborator_id = 'cee83542-6dfd-47fe-832c-fcaa9dbcd03d'::uuid)
    or
    (owner_id = 'cee83542-6dfd-47fe-832c-fcaa9dbcd03d'::uuid and collaborator_id = 'cb14b3a1-2862-4926-a5bf-af255904093c'::uuid)
  )
  and studio_private.owns_song(song_id)
);
