create table public.studio_design_preferences (
  owner uuid primary key references auth.users(id) on delete cascade default auth.uid(),
  design jsonb not null default '{}'::jsonb check (jsonb_typeof(design) = 'object')
);
alter table public.studio_design_preferences enable row level security;
revoke all on public.studio_design_preferences from anon, authenticated;
grant select, insert, update on public.studio_design_preferences to authenticated;
create policy studio_design_owner on public.studio_design_preferences for all to authenticated
using (owner = (select auth.uid())) with check (owner = (select auth.uid()));
