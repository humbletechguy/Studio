create table public.studio_pen_preferences (
 owner uuid primary key default auth.uid() references auth.users(id) on delete cascade,
 font text not null default 'hand' check(font in ('hand','script','print')),
 ink text not null default '#202020' check(ink ~ '^#[0-9a-fA-F]{6}$'),
 weight text not null default 'medium' check(weight in ('fine','medium','bold'))
);
alter table public.studio_pen_preferences enable row level security;
revoke all on public.studio_pen_preferences from anon, public;
grant select,insert,update on public.studio_pen_preferences to authenticated;
create policy studio_pen_owner on public.studio_pen_preferences for all to authenticated
using (owner=(select auth.uid()) and owner in ('cb14b3a1-2862-4926-a5bf-af255904093c','cee83542-6dfd-47fe-832c-fcaa9dbcd03d'))
with check (owner=(select auth.uid()) and owner in ('cb14b3a1-2862-4926-a5bf-af255904093c','cee83542-6dfd-47fe-832c-fcaa9dbcd03d'));

alter table public.studio_records add column lyric_pen_lines jsonb not null default '[]'::jsonb;
alter table public.studio_revisions add column lyric_before text, add column lyric_after text;

-- Mirror the displayed freeform lyric sheet, preserving existing legacy data.
create function studio_private.lyric_text(d jsonb) returns text
language sql immutable set search_path='' as $$
 select replace(coalesce(d->>'freeformLyrics',
    case when jsonb_typeof(d->'lyricSections')='array' and jsonb_array_length(d->'lyricSections')>0
    then coalesce((select string_agg(x->>'text', E'\n\n' order by ord) from jsonb_array_elements(d->'lyricSections') with ordinality as s(x,ord) where coalesce(x->>'text','')<>''),'') end,
    d->>'lyrics',''), E'\\n', E'\n')
$$;
revoke all on function studio_private.lyric_text(jsonb) from public, anon, authenticated;

-- Attribution is derived on the server: the authenticated editor owns changed/new
-- lines; exact unchanged lines keep their original style, including moved lines.
-- Repeated identical lines are matched by occurrence. Historical text without
-- evidence is deliberately uncredited.
create function studio_private.attribute_lyrics() returns trigger
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); old_text text:=''; new_text text; prior jsonb:='[]'::jsonb;
 pen jsonb:='{"font":"hand","ink":"#202020","weight":"medium"}'::jsonb;
begin
 if new.kind<>'song' then new.lyric_pen_lines:='[]'::jsonb;return new;end if;
 new_text:=studio_private.lyric_text(new.data);
 if tg_op='UPDATE' then
  old_text:=studio_private.lyric_text(old.data);prior:=old.lyric_pen_lines;
  if old_text=new_text then new.lyric_pen_lines:=prior;return new;end if;
 end if;
 -- The actor comes from the trusted request session, never supplied by a client.
 if actor is not null then
  select jsonb_build_object('font',p.font,'ink',p.ink,'weight',p.weight) into pen from public.studio_pen_preferences p where p.owner=actor;
  pen:=coalesce(pen,'{"font":"hand","ink":"#202020","weight":"medium"}'::jsonb);
 end if;
 with old_lines as (
  select line,ord,row_number() over(partition by line order by ord) as occurrence
  from unnest(string_to_array(old_text,E'\n')) with ordinality as l(line,ord)
 ), new_lines as (
  select line,ord,row_number() over(partition by line order by ord) as occurrence
  from unnest(string_to_array(new_text,E'\n')) with ordinality as l(line,ord)
 )
 select coalesce(jsonb_agg(
  case when o.ord is not null then
   case when (prior->((o.ord-1)::int))->>'text'=n.line then prior->((o.ord-1)::int)
   else jsonb_build_object('text',n.line,'actor',null,'font','hand','ink','#202020','weight','medium') end
  else jsonb_build_object('text',n.line,'actor',case when n.line<>'' then actor else null end)||pen end
  order by n.ord),'[]'::jsonb) into new.lyric_pen_lines
 from new_lines n left join old_lines o on o.line=n.line and o.occurrence=n.occurrence;
 return new;
end $$;
revoke all on function studio_private.attribute_lyrics() from public,anon,authenticated;
create trigger studio_lyric_attribution before insert or update on public.studio_records for each row execute function studio_private.attribute_lyrics();

-- Preserve the existing revision history and privacy rules. Add before/after
-- lyric text only for actual writing changes, with the existing editor identity.
create or replace function studio_private.record_revision() returns trigger
language plpgsql security definer set search_path='' as $$
declare before_text text; after_text text;
begin
 if old.data is distinct from new.data or old.title is distinct from new.title then
  if old.kind='song' and new.kind='song' then
    before_text:=studio_private.lyric_text(old.data);after_text:=studio_private.lyric_text(new.data);
    if before_text=after_text then before_text:=null;after_text:=null;end if;
  end if;
  insert into public.studio_revisions(owner,record_id,title,data,editor_id,shared_with,lyric_before,lyric_after)
  values(old.owner,old.id,old.title,old.data,auth.uid(),
  (select s.collaborator_id from public.studio_song_shares s where s.song_id=old.id and s.owner_id=old.owner limit 1),before_text,after_text);
 end if;
 new.updated_at=clock_timestamp();return new;
end $$;
