-- 0030: N2 "Sessiz saatler" (Döngü 31, GELISTIRMELER 3.60; docs/inovasyon-onerileri.md Sürüm 6 N2)
--
-- Kullanıcı bir saat aralığı seçer (Türkiye saati, dakika 0–1439, 30 dk adım istemcide); aralıkta push GÖNDERİLMEZ:
-- maç başladı, akıllı alarmlar (baskı / kırmızı kart / devre arası / NBA seri) ve sabah NBA özeti. Süzgeç sunucuda
-- (_shared/pushUsers.ts filterByPref → notify.ts notifyFollowers [process-alert, sync-matches, sync-nba] ve
-- send-nba-digest). Aralık gece yarısını geçebilir (23:00–08:00). Başlangıç = bitiş → kapalı sayılır.
-- Sessizde düşen bildirim sonradan GÖNDERİLMEZ (kuyruk yok); sabah özeti o gün atlanır.
--
-- Uyum (0027 R-a deseni): yeni 3 parametre varsayılanı NULL. Eski istemci (5 veya 6 adla çağırır) yeni kolonlara
-- dokunmaz: update'te coalesce(p, eski değer). Eski 6 parametreli sürüm düşürülür (iki tanım kalırsa PGRST203).
-- Tek işlem (begin … commit): drop + create arasında PGRST202 penceresi yok.
-- Edge 0030'suz da çalışır (kolon yoksa 42703 → sessiz saat süzgeci atlanır, tür süzgeci aynen).
-- SIRA: önce Edge deploy, sonra bu dosya, sonra OTA. Prod'a henüz UYGULANMADI.
begin;

alter table public.notification_prefs
  add column if not exists quiet_enabled boolean not null default false,
  add column if not exists quiet_start smallint not null default 1380,  -- 23:00 TSİ
  add column if not exists quiet_end smallint not null default 480;     -- 08:00 TSİ
alter table public.notification_prefs drop constraint if exists notification_prefs_quiet_range;
alter table public.notification_prefs add constraint notification_prefs_quiet_range
  check (quiet_start between 0 and 1439 and quiet_end between 0 and 1439);

drop function if exists public.set_notification_prefs(boolean, boolean, boolean, boolean, boolean, boolean);
create or replace function public.set_notification_prefs(
  p_halftime boolean, p_pressure boolean, p_nba_run boolean, p_red_card boolean, p_kickoff boolean,
  p_nba_digest boolean default null,
  p_quiet_enabled boolean default null, p_quiet_start int default null, p_quiet_end int default null
)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'unauthenticated';
  end if;
  if p_quiet_start is not null and p_quiet_start not between 0 and 1439
     or p_quiet_end is not null and p_quiet_end not between 0 and 1439 then
    raise exception 'quiet_range';
  end if;
  insert into public.notification_prefs
    (user_id, halftime, pressure, nba_run, red_card, kickoff, nba_digest, quiet_enabled, quiet_start, quiet_end, updated_at)
  values (auth.uid(), p_halftime, p_pressure, p_nba_run, p_red_card, p_kickoff, coalesce(p_nba_digest, true),
          coalesce(p_quiet_enabled, false), coalesce(p_quiet_start, 1380), coalesce(p_quiet_end, 480), now())
  on conflict (user_id) do update
    set halftime = excluded.halftime, pressure = excluded.pressure, nba_run = excluded.nba_run,
        red_card = excluded.red_card, kickoff = excluded.kickoff,
        nba_digest = coalesce(p_nba_digest, public.notification_prefs.nba_digest),
        quiet_enabled = coalesce(p_quiet_enabled, public.notification_prefs.quiet_enabled),
        quiet_start = coalesce(p_quiet_start, public.notification_prefs.quiet_start),
        quiet_end = coalesce(p_quiet_end, public.notification_prefs.quiet_end),
        updated_at = now();
end $$;
revoke execute on function public.set_notification_prefs(boolean, boolean, boolean, boolean, boolean, boolean, boolean, int, int) from public, anon;
grant execute on function public.set_notification_prefs(boolean, boolean, boolean, boolean, boolean, boolean, boolean, int, int) to authenticated;

commit;

-- GERİ DÖNÜŞ (0027 sonrası hale; istemci 42703 / PGRST202'de eski çağrıya düşer):
--   begin;
--   drop function if exists public.set_notification_prefs(boolean, boolean, boolean, boolean, boolean, boolean, boolean, int, int);
--   create or replace function public.set_notification_prefs(
--     p_halftime boolean, p_pressure boolean, p_nba_run boolean, p_red_card boolean, p_kickoff boolean,
--     p_nba_digest boolean default null
--   )
--   returns void language plpgsql security definer set search_path = '' as $$
--   begin
--     if auth.uid() is null then
--       raise exception 'unauthenticated';
--     end if;
--     insert into public.notification_prefs
--       (user_id, halftime, pressure, nba_run, red_card, kickoff, nba_digest, updated_at)
--     values (auth.uid(), p_halftime, p_pressure, p_nba_run, p_red_card, p_kickoff, coalesce(p_nba_digest, true), now())
--     on conflict (user_id) do update
--       set halftime = excluded.halftime, pressure = excluded.pressure, nba_run = excluded.nba_run,
--           red_card = excluded.red_card, kickoff = excluded.kickoff,
--           nba_digest = coalesce(p_nba_digest, public.notification_prefs.nba_digest),
--           updated_at = now();
--   end $$;
--   revoke execute on function public.set_notification_prefs(boolean, boolean, boolean, boolean, boolean, boolean) from public, anon;
--   grant execute on function public.set_notification_prefs(boolean, boolean, boolean, boolean, boolean, boolean) to authenticated;
--   alter table public.notification_prefs drop constraint if exists notification_prefs_quiet_range;
--   alter table public.notification_prefs drop column if exists quiet_enabled, drop column if exists quiet_start,
--     drop column if exists quiet_end;
--   commit;
