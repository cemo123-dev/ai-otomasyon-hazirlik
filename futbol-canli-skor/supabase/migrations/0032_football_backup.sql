-- Döngü 41. Yalnız yedek fikstür / sonuç. Ana maç, alarm ve analiz tablolarına yazılmaz.
begin;
create table if not exists public.football_backup (
  league_id int not null,
  match_day date not null,
  fetched_at timestamptz not null,
  fixtures jsonb not null check (jsonb_typeof(fixtures) = 'array'),
  primary key (league_id, match_day)
);
alter table public.football_backup enable row level security;
revoke all on public.football_backup from public, anon, authenticated;
grant select on public.football_backup to anon, authenticated;
grant all on public.football_backup to service_role;
drop policy if exists backup_read on public.football_backup;
create policy backup_read on public.football_backup for select to anon, authenticated
  using (fetched_at > now() - interval '36 hours');

create or replace function public.claim_football_backup()
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  insert into public.app_config as c (key, value)
    values ('football_backup_poll', to_jsonb(now()))
    on conflict (key) do update set value = excluded.value
    where (c.value #>> '{}')::timestamptz < now() - interval '14 minutes';
  if not found then return false; end if;
  delete from public.football_backup where match_day < (now() at time zone 'Europe/Istanbul')::date - 2;
  return true;
end $$;
revoke all on function public.claim_football_backup() from public,anon,authenticated;
grant execute on function public.claim_football_backup() to service_role;
commit;
