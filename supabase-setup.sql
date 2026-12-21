-- Weltpolice Belege: Speicher für den Abgleich zwischen Handy und Computer.
-- Einmal im Supabase "SQL Editor" einfügen und auf "Run" tippen.
-- Alle Inhalte kommen bereits verschlüsselt von der App an.

create table if not exists public.sync_items (
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  kind       text not null,
  id         text not null,
  data       text,
  deleted    boolean not null default false,
  device     text,
  updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, kind, id)
);
create index if not exists sync_items_changes on public.sync_items (user_id, updated_at);

-- Zeitstempel setzt immer der Server
create or replace function public.sync_items_touch() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at := clock_timestamp(); return new; end $$;
drop trigger if exists sync_items_touch on public.sync_items;
create trigger sync_items_touch before insert or update on public.sync_items
  for each row execute function public.sync_items_touch();

-- Jeder sieht nur seine eigenen Einträge
alter table public.sync_items enable row level security;
drop policy if exists "nur eigene" on public.sync_items;
create policy "nur eigene" on public.sync_items for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.sync_items from anon;
grant select, insert, update, delete on public.sync_items to authenticated;

-- Privater Dateispeicher für die (verschlüsselten) Rechnungen
insert into storage.buckets (id, name, public) values ('belege', 'belege', false)
  on conflict (id) do nothing;
drop policy if exists "belege lesen" on storage.objects;
drop policy if exists "belege hochladen" on storage.objects;
drop policy if exists "belege aendern" on storage.objects;
drop policy if exists "belege loeschen" on storage.objects;
create policy "belege lesen" on storage.objects for select to authenticated
  using (bucket_id = 'belege' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "belege hochladen" on storage.objects for insert to authenticated
  with check (bucket_id = 'belege' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "belege aendern" on storage.objects for update to authenticated
  using (bucket_id = 'belege' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "belege loeschen" on storage.objects for delete to authenticated
  using (bucket_id = 'belege' and (storage.foldername(name))[1] = (select auth.uid())::text);
