create table public.studio_song_shares (
 song_id uuid not null references public.studio_records(id) on delete cascade,
 collaborator_id uuid not null references auth.users(id) on delete cascade,
 created_at timestamptz not null default now(),
 primary key (song_id, collaborator_id)
);
create index studio_song_shares_collaborator_idx on public.studio_song_shares(collaborator_id);
alter table public.studio_song_shares enable row level security;
revoke all on public.studio_song_shares from public, anon, authenticated;
