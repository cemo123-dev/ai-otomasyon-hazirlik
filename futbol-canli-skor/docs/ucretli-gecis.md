# Ücretli API planına geçiş — kontrol listesi (API-Football Pro)

Sürüm: Döngü 22 (tek anahtar `api_paid` + 0028 + doğrulama betiği; önceki: Döngü 9 sırası + 0019 + Döngü 9 düzeltmeleri). Kaynaklar: `docs/test-raporu.md` "Döngü 8" / "Döngü 9", `supabase/migrations/0018_pro_api.sql` (üretimde uygulandı), `supabase/migrations/0019_paid_switch_safety.sql`, GELISTIRMELER 3.34 / 3.35 / 3.36.

Kapsam: yalnız **futbol** ücretli plana geçer (7.500 istek/gün). **NBA ücretsiz kalır** (100/gün).

**Döngü 22 özeti: tek anahtar.** Ücretli mod yalnız `app_config.api_paid` ile açılır ve kapanır. Bu satır cron takvimini (0018/0019 tetikleyicisi), Edge modunu (`sync-matches` ve `generate-preview` ≤ 60 sn içinde okur) ve uygulamanın planını (0028 `football_paid_config`, ön plana dönüşte) birlikte değiştirir. `API_FOOTBALL_PAID` secret'ı artık **gerekmez**; tanımlıysa eski davranışla "yapılandırıldı" sayılır. Edge, `/status` planı Pro olarak doğrulamadan ücretli moda girmez: ödeme işlenmeden `api_paid=true` yapılırsa futbol ücretsiz yolda kalır (logda `ÜCRETLİ PLAN AKTİF DEĞİL`). Uygulama da yalnız Edge'in bu doğrulamayı kaydetmesinden sonra ücretli görünür (Döngü 24, 0028 `active`). Bu emniyet B5'teki kontrolün yerini tutmaz: B8'den önce `verify:api` çıkış kodu 0 şarttır.

`[K-API]` özellikleri (pazarlama §3.3) ücretli modda varsayılan **açık**tır: `standings` (puan durumu), `smart_alarm` (baskı alarmı), `red_card` (kırmızı kart alarmı + analiz), `halftime_auto` (devre arası raporu otomatik kuyruğu), `live_detail` (canlı maç detayı). Her biri `app_config.football_features` içinde tek tek kapatılır; deploy gerekmez, Edge ≤ 60 sn, uygulama ön plana dönüşte görür:
```sql
update public.app_config set value = value || '{"standings": false}'::jsonb, updated_at = now() where key = 'football_features';
```
Açmak için aynı komutta `true`. Ücretsiz modda bu bayrakların hepsi kapalı sayılır.

`app_config` satırlarına yazarken `updated_at = now()` ekleyin. 0028'den sonra bir tetikleyici bunu `value` değişince kendisi de yazar (Döngü 25). Uygulamanın ücretli görünmesi, plan kaydının `api_paid` değişikliğinden yeni olmasına bağlıdır.

## 0. Satın almadan önce

Ayrıntı ve kaynaklar: `docs/rakip-arastirmasi.md` bölüm 13. Saat saat akış: bölüm 13.7 ("Ödeme günü").

- [ ] **Doğrudan panodan alın: dashboard.api-football.com.** RapidAPI'den **almayın**. RapidAPI başka host (`api-football-v1.p.rapidapi.com`) ve başlık (`x-rapidapi-key`) ister; kod değişmeden çalışmaz.
- [ ] Mevcut hesapla giriş yapın; yeni hesap açmayın. Yükseltmeyi profil sayfasından yapın. Anahtarı **yeniden üretmeyin** (`sync-nba` de aynı `API_FOOTBALL_KEY`'i kullanır).
- [ ] Pano aboneliği **otomatik yenilenmez**; dönem sonunda biter. Ödeme günü `/status` → `subscription.end` tarihini not edin ve 2 gün öncesine hatırlatma kurun. Yenilemeyecekseniz bitişten önce bölüm C'yi uygulayın. Otomatik emniyet ve kontrol sorgusu: bölüm D (0022).
- [ ] Ödeme ekranındaki fiyatı ve fatura e-postasını saklayın (pano fiyatı ve iade koşulları doğrulanamadı).
- [ ] A1–A5 bitmiş olmalı. A4 çıktısı not edilmiş olmalı.
- [ ] Gün ve saat: hafta içi, büyük maç akşamı olmayan bir gün; **09:00–12:00 UTC (12:00–15:00 TSİ)** arasında satın alın. B5–B11 aynı pencerede (Kural 3) biter ve akşam maçlarından önce geri dönüş için zaman kalır.
- [ ] Yalnız futbol (API-Football) Pro alınır. API-NBA ayrı üründür; NBA için bir şey satın almayın.
- [ ] Oran (`/odds`) ve tahmin (`/predictions`) uç noktalarını Pro'da da kullanmayın.

## Kurallar (okumadan başlamayın)

1. (Döngü 22) Kural 1 ve 2'deki "secret + DB" sırası artık yoktur: secret tanımsız kalır, tek anahtar `api_paid`'dir. Tek koşul: A2'deki dağıtım (Döngü 22 kodu) **B8'den önce** bitmiş olmalı. Eski kod DB'yi okumaz; secret'sız eski kodla B8 yapılırsa canlı veri 30 dakikada bir gelir.
2. `API_FOOTBALL_PAID` eski kılavuzdan kalma olarak `1` ise ücretli mod `api_paid`'den bağımsız "yapılandırıldı" sayılır. A1'de silin ki R1 tek başına geri dönüş olsun.
3. Adım 5–8'i **09:00–19:30 UTC (12:00–22:30 TSİ)** arasında yapın. Bu saatlerde NBA işleri çalışmaz ve ücretli canlı iş (`* 9-23` UTC) her dakika çalışır; B11 kontrolleri ancak bu pencerede gözlenir. :00 ve :30'dan uzak bir dakika seçin.
4. **`nba-sync-live`'a dokunmayın.** Hiçbir `cron.alter_job` komutu çalıştırmayın. Eski migration notları (0002/0006/0007) kaldırıldı. O notlar NBA kotasını bir gecede bitirir ve tetikleyiciyi atlar.
5. `app_config.api_paid` değerini yalnız `'true'::jsonb` / `'false'::jsonb` ile yazın. `'"true"'` (metin) hata verir ve hiçbir şey değişmez.
6. `FIXTURE_DAYS_AHEAD` secret'ını tanımlamayın. Gün sayısı `app_config.fixture_days_ahead` satırındadır (0019, varsayılan 7). Edge ve uygulama aynı değeri okur.
7. Kota rezervi secret'larını geçişte ve geri dönüşte **değiştirmeyin** (tek istisna: R2 adımında, değeri 500 olan eski `FOOTBALL_QUOTA_RESERVE` secret'ı varsa silinir). Döngü 9'dan beri rezerv plana göre seçilir: ücretsiz planda `FOOTBALL_QUOTA_RESERVE` (varsayılan 6, en fazla 50), ücretli planda `FOOTBALL_QUOTA_RESERVE_PAID` (varsayılan 500). İkisi de tanımsız kalabilir.
8. API anahtarını hiçbir dosyaya yazmayın, commit'lemeyin, sohbete yapıştırmayın. B5'te yalnız terminal isteminde girilir.

SQL komutları Supabase Dashboard → SQL Editor'de çalıştırılır. Secret'lar Dashboard → Edge Functions → Secrets'tan (ya da `npx supabase secrets set … --project-ref hcihjovckgojhtoemkpc`) ayarlanır.

## A. Hazırlık (bugün, ücretsiz planda — davranış değişmez)

- [ ] **A1. Secret kontrolü.** `API_FOOTBALL_PAID` **tanımsız** olmalı (Döngü 22: gerekmez; `0` da zararsızdır). `API_NBA_PAID` tanımsız ya da `0` olmalı. `FIXTURE_DAYS_AHEAD` tanımsız olmalı. Eski kılavuzdan kalan bir `FOOTBALL_QUOTA_RESERVE` secret'ı tanımlıysa (ör. `500`) silin; ücretsiz plan varsayılanı 6'dır.
- [ ] **A2. Fonksiyonları dağıtın (bayraklar kapalıyken).**
  ```
  npm run deploy:functions
  ```
  9 fonksiyonun hepsi "Deployed" olmalı. `sync-nba` ya da `sync-matches` başarısızsa **DURUN**. Bu adım tek anahtar kodunu (Döngü 22) üretime çıkarır. `api_paid` false olduğu için istek sayısı değişmez.
- [ ] **A3b. 0028'i çalıştırın (Döngü 22).** `supabase/migrations/0028_paid_features.sql` dosyasının tamamını SQL Editor'de çalıştırın. Tek işlemdir, tekrar çalıştırılabilir, cron'a dokunmaz, API isteği atmaz. Kontrol:
  ```sql
  select public.football_paid_config();
  ```
  Beklenen: `{"paid": false, "active": false, "features": {"standings": true, ...}, "plan_state": null}` (0022 kaydı varsa `plan_state` dolu olabilir). Fonksiyon bulunamadı hatası: dosyayı yeniden çalıştırın.
- [ ] **A3. 0019'u çalıştırın.** 0018 zaten uygulandı. `supabase/migrations/0019_paid_switch_safety.sql` dosyasının tamamını SQL Editor'de çalıştırın. Dosya tekrar çalıştırılabilir; `api_paid` false iken API isteği atmaz.
- [ ] **A4. Doğrulayın.** İki ayrı sorgu; her birini ayrı çalıştırın (SQL Editor yalnız son ifadenin sonucunu gösterir).
  ```sql
  select jobname, schedule from cron.job order by 1;
  ```
  Beklenen: tam **8 satır**, bu sırayla:

  | jobname | schedule |
  |---|---|
  | `nba-sync-live` | `*/30 23,0-6 * * *` |
  | `nba-sync-schedule` | `0 20 * * *` |
  | `skor-growth-cleanup` | `40 4 * * *` |
  | `skor-invite-recount` | `20 * * * *` |
  | `skor-maintenance` | `30 4 * * *` |
  | `skor-sync-cleanup` | `15 23 * * *` |
  | `skor-sync-live` | `*/30 12-22 * * *` |
  | `skor-sync-schedule` | `0 9 * * *` |

  Bu tabloyu not edin: B9 ve B11 ona göre karşılaştırır. Geçiş yalnız `skor-sync-live` ve `skor-sync-schedule` satırlarını değiştirir; diğer 6 satır hiç değişmez.
  ```sql
  select
    (select (tgtype & 4) > 0 and (tgtype & 8) > 0 and (tgtype & 16) > 0
       from pg_trigger where tgname = 'app_config_api_paid_schedule') as tetikleyici_tam,
    public.fixture_days_ahead() as gun_fonksiyonu,
    (select value from public.app_config where key = 'api_paid') as api_paid,
    (select value from public.app_config where key = 'nba_api_paid') as nba_api_paid,
    (select value from public.app_config where key = 'fixture_days_ahead') as fixture_days_ahead;
  ```
  Beklenen: tek satır → `tetikleyici_tam` = `true`, `gun_fonksiyonu` = `7`, `api_paid` = `false`, `nba_api_paid` = `false`, `fixture_days_ahead` = `7`. `tetikleyici_tam` boş (NULL) ya da `false` ise 0019 eksik uygulanmıştır: A3'ü tekrarlayın. Sonuç yine aynıysa **DURUN**.
- [ ] **A5. OTA.** Geçiş dönemi süresince iki kanala da gönderin:
  ```
  npm run update:apk
  npm run update:prod
  ```
  Uygulama planı `api_paid_for` ile, gün sayısını `fixture_days_ahead` ile okur. Plan false iken 3 gün gösterir.

## B. Geçiş (Pro aboneliği aktif olduktan sonra)

- [ ] **B5. Planı doğrulayın.** `/status` kotaya sayılmaz.

  **Tek komut (Döngü 22, önerilen).** Proje klasöründe. Anahtar yalnız ortam değişkeninden okunur; betik onu ekrana ya da dosyaya yazmaz. Çıktı: plan, `active`, bitiş, kalan gün, günlük limit, bugün kullanılan, kalan kota; ardından 1 örnek istek (`/fixtures?live=all`, 1 istek harcar) ve yanıt başlığındaki kalan kota. Çıkış kodu 0 = Pro doğrulandı, 1 = Pro değil ya da istek hatası, 2 = anahtar yok.

  PowerShell 5.1:
  ```
  $env:API_FOOTBALL_KEY = Read-Host 'API-Football anahtari'
  npm run verify:api
  Remove-Item Env:API_FOOTBALL_KEY
  ```
  bash / Git Bash:
  ```
  read -rs -p 'API-Football anahtari: ' API_FOOTBALL_KEY; echo; export API_FOOTBALL_KEY
  npm run verify:api
  unset API_FOOTBALL_KEY
  ```
  İstek harcamadan yalnız plan için: `npm run verify:api -- --no-sample`. `SONUÇ: Pro DEĞİL` görünürse **DURUN**.

  **Elle (betik çalışmazsa):**

  Anahtar: API-Football panosu (dashboard.api-football.com) → hesap sayfasındaki API anahtarı. Supabase'deki `API_FOOTBALL_KEY` secret'ıyla aynı değerdir; Supabase secret'ı geri göstermez, bu yüzden panodan kopyalayın. Yerelde `.env` / `.env.example` içinde **yoktur** ve olmamalıdır.

  **Windows PowerShell 5.1** (`curl` orada `Invoke-WebRequest` takma adıdır; `curl.exe` yazın). Üç satırı sırayla çalıştırın. İlk satır anahtarı sorar: panodan kopyaladığınız değeri olduğu gibi yapıştırıp Enter'a basın. `Read-Host` ile girilen değer komut geçmişine yazılmaz.
  ```
  $k = Read-Host 'API-Football anahtari'
  curl.exe -s https://v3.football.api-sports.io/status -H "x-apisports-key: $k"
  Remove-Variable k
  ```
  **bash / Git Bash** (aynı akış; `read -rs` girilen değeri ekranda göstermez):
  ```
  read -rs -p 'API-Football anahtari: ' K; echo
  curl -s https://v3.football.api-sports.io/status -H "x-apisports-key: $K"
  unset K
  ```
  Yanıt tek satır JSON'dur. Beklenen alanlar (diğer alanlar önemsiz):
  ```
  {"get":"status", ..., "response":{"account":{...},"subscription":{"plan":"Pro","end":"...","active":true},"requests":{"current":<sayı>,"limit_day":7500}}}
  ```
  `"plan":"Pro"`, `"active":true` ve `"limit_day":7500` görünmeli. `"plan":"Free"` / `"limit_day":100` görünüyorsa ödeme henüz işlenmemiştir. `"errors":{"token":...}` görünüyorsa anahtar yanlış yapıştırılmıştır. Her iki durumda **DURUN**. Anahtarı hiçbir dosyaya kaydetmeyin.
- [ ] **B6. Secret yok (Döngü 22).** Hiçbir secret ayarlanmaz. `API_FOOTBALL_PAID` tanımsız kalır (A1). `FOOTBALL_QUOTA_RESERVE` ve `FOOTBALL_QUOTA_RESERVE_PAID` ayarlanmaz (Kural 7); ücretli planda rezerv kendiliğinden 500'dür. `API_NBA_PAID` ve `FIXTURE_DAYS_AHEAD` tanımlanmaz.
- [ ] **B7. Dağıtım yok (Döngü 22).** Kod A2'de dağıtıldı; Edge `api_paid`'i her çağrıda (≤ 60 sn önbellek) okur. A2'yi atladıysanız şimdi `npm run deploy:functions` çalıştırın ve bitmesini bekleyin.
- [ ] **B8. Planı açın (tek anahtar).** **Ön şart (Döngü 24):** B5'teki `npm run verify:api` bu pencerede (son 30 dk) çıkış kodu **0** ile bitmiş olmalı. Kod 3 (`HESAP ASKIDA`), 1 ya da 2 ise B8'i **yapmayın**.
  ```sql
  update public.app_config set value = 'true'::jsonb, updated_at = now() where key = 'api_paid';
  ```
  Tetikleyici futbol cron'unu dakikalık takvime geçirir. 0019 ile fikstür senkronunu da **bir kez** kuyruğa alır. Edge ilk çağrıda `api_paid`'i okur, `/status` ile Pro planı doğrular (logda `[quota] ücretli plan doğrulandı — ücretli mod açık`) ve ücretli moda geçer. Doğrulama olmazsa 1 dk sonra yeniden dener; bu arada ücretsiz yolda kalır.

  **Plan durumu kaydı (Döngü 24, şart).** Edge doğrulamayı `football_plan_state` satırına yazar. Uygulama ücretli arayüzü **yalnız** bu kayıt `paid` ise ve B8'den **sonra** yazılmışsa gösterir (0028 `active`). Böylece Edge ücretsiz yoldayken uygulama Pro özelliği vaat etmez. B8'den 2–3 dakika sonra (Kural 3 penceresinde) kontrol edin:
  ```sql
  select public.football_paid_config() ->> 'active' as uygulama_ucretli, public.football_paid_config() ->> 'plan_state' as plan_durumu;
  ```
  Beklenen: `uygulama_ucretli` = `true`, `plan_durumu` = `paid`. 5 dakika içinde `true` olmazsa `sync-matches` logunda `ÜCRETLİ PLAN AKTİF DEĞİL` ya da `HESAP ASKIDA` satırını arayın ve R1'i uygulayın.
- [ ] **B9. Takvimi doğrulayın.**
  ```sql
  select jobname, schedule, command from cron.job
   where jobname like 'skor-sync-%' or jobname like 'nba-%' order by 1;
  ```
  Beklenen: tam **5 satır** (`command` sütunu uzundur; yalnız `cadence` kısmına bakın):

  | jobname | schedule | command içinde |
  |---|---|---|
  | `nba-sync-live` | `*/30 23,0-6 * * *` | A4'tekiyle aynı (değişmedi) |
  | `nba-sync-schedule` | `0 20 * * *` | A4'tekiyle aynı (değişmedi) |
  | `skor-sync-cleanup` | `15 23 * * *` | `{"mode":"live"}` (değişmedi; `cadence` yok, bu doğru) |
  | `skor-sync-live` | `* 9-23 * * *` | `"cadence":"paid"` |
  | `skor-sync-schedule` | `0 3,15 * * *` | `"cadence":"paid"` |

  A4'teki diğer 3 satır (`skor-growth-cleanup`, `skor-invite-recount`, `skor-maintenance`) bu sorguda görünmez ve değişmez.
- [ ] **B10. Fikstür doldu mu?** B8 fikstür senkronunu bir kez kuyruğa aldı. İş arka planda 1–2 dakika sürer.

  **1) Log.** B8'den 2–3 dakika sonra Dashboard → Edge Functions → `sync-matches` → Logs'ta `schedule ok` satırını arayın. Beklenen biçim:
  ```
  [sync-matches] schedule ok {"scheduled":<N>,"enriched":<E>,"skipped":[],"quota":<Q>}
  ```
  - `scheduled` = 9 günde (dün … +7) upsert edilen **maç satırı** sayısıdır; gün ya da istek sayısı değildir. Takip edilen liglerde genelde onlarca–birkaç yüz arasıdır. `0` olmamalı.
  - `"skipped":[]` boş olmalı. İçinde tarih varsa o günler reddedilmiştir (plan henüz Pro değil ya da geçici API hatası).
  - `quota` = Pro kotasında kalan istek. 7.500'e yakın olmalı (ör. 7.4xx). 100'ün altındaysa plan Pro değildir: **DURUN**.
  - `enriched` istatistiği eksik biten maç sayısıdır; `0` da olabilir. Bu partiler yüzünden istek sayısı 9'dan fazla olabilir.
  - `budget` (Döngü 22): bugünün ve yarının (UTC) tahmini istek sayısı, ör. `[{"day":"…","matches":60,"total":2002,"withMargin":3003,"ok":true}]`. `withMargin` = tahmin × 1,5; `ok` = `withMargin` + 500 rezerv ≤ 7.500. `ok:false` olursa logda `[quota] GÜNLÜK TAHMİN LİMİTİ AŞIYOR` satırı da çıkar; o gün `live_detail` bayrağını kapatmayı düşünün (rezerv freni yine korur). Model: `supabase/functions/_shared/footballBudget.ts` (en kötü cumartesi 60 maç ≈ 2.000 istek; 120 maçta ≈ 2.900).
  - `schedule atlandı: ücretsiz plan takvimi dışında (ücretli plan doğrulanmadı ya da aktif değil (/status))` satırı görünüyorsa plan Pro doğrulanmadı: B5'i tekrarlayın. `(ücretli mod kapalı (api_paid false))` görünüyorsa B8 uygulanmadı ya da eski kod çalışıyor (A2). Sonra aşağıdaki elle çağrıyı yapın.

  **2) Veri.** Bugüne göre gün farkı başına futbol maçı sayısı:
  ```sql
  select (kickoff_at at time zone 'Europe/Istanbul')::date
         - (now() at time zone 'Europe/Istanbul')::date as gun_farki,
         count(*) as mac
    from public.matches
   where sport_type = 'football' and kickoff_at >= now() - interval '1 day'
   group by 1 order by 1;
  ```
  Ücretsiz planda (B8'den önce) en büyük `gun_farki` 1'dir. B10'da `gun_farki` 2…7 olan satırlar görünmeli. Maç olmayan günler listede hiç görünmez; bu normaldir. 2…7 arasında hiç satır yoksa fikstür çekilmemiştir.

  **Elle çağrı (yalnız gerekirse).** 3 dakika içinde `schedule ok` görünmediyse ya da `gun_farki` ≥ 2 satırı yoksa bir kez çalıştırın:
  ```sql
  select public.call_edge_function('sync-matches', '{"mode":"schedule","cadence":"paid"}'::jsonb);
  ```
  Sonuç tek bir sayıdır (pg_net istek kimliği). 2–3 dakika sonra log ve veri sorgusunu tekrarlayın.

  Not: `net._http_response` URL tutmaz. Dakikalık canlı çağrılar da `202` döndüğü için fikstür çağrısını oradan ayırt edemezsiniz. Bu yüzden kontrol log ve veri sorgusuyla yapılır.
- [ ] **B11. B8'den 10 dakika sonra kontrol edin** (Kural 3 penceresi içinde, 09:00–19:30 UTC).
  - `sync-matches` logunda `live ok` her dakika bir kez görünmeli (10 dakikada yaklaşık 10 satır). `live atlandı` satırı ve `kota rezervi korunuyor` uyarısı görünmemeli.
  - `live ok` satırındaki `quota` alanı her dakika azalır. `/status` → `requests.current` (B5'teki komut) artar: canlı maç yokken **dakikada 1** (yalnız canlı liste), canlı maç varken **dakikada 2–3** (canlı liste + detay partisi; yeni biten maç varsa +1). 10 dakikada canlı maç yoksa yaklaşık +10 beklenir.
  - NBA değişmedi mi? NBA işleri bu saatlerde çalışmaz; log kontrolü yerine şu sorguyu çalıştırın:
    ```sql
    select
      (select schedule from cron.job where jobname = 'nba-sync-live') as nba_live,
      (select schedule from cron.job where jobname = 'nba-sync-schedule') as nba_schedule,
      (select value from public.app_config where key = 'nba_api_paid') as nba_api_paid;
    ```
    Beklenen: tek satır → `*/30 23,0-6 * * *`, `0 20 * * *`, `false`.
  - Uygulamayı arka plana alıp öne getirin (Döngü 8: plan ön plana dönüşte yenilenir). Futbolda 9 gün ve "sık güncellenir" notu görünmeli.

Beklenen bütçe: en kötü cumartesi yaklaşık 2.350 istek/gün (tavan yaklaşık 3.000 / 7.500). Kalan istek 500'ün (`FOOTBALL_QUOTA_RESERVE_PAID` varsayılanı) altına inerse isteğe bağlı çekimler (canlı maç detayı, maç önü, devre arası) durur. Canlı skor ve fikstür devam eder.

## C. Geri dönüş (Pro'dan ücretsize)

Sıra önemlidir: önce DB, sonra secret.

- [ ] **R1. Planı kapatın.**
  ```sql
  update public.app_config set value = 'false'::jsonb, updated_at = now() where key = 'api_paid';
  ```
  Tetikleyici 0004 takvimine döner. B9'daki sorguyla doğrulayın: `*/30 12-22 * * *` ve `0 9 * * *`, gövdede `cadence` **yok**.
- [ ] **R2. Secret kontrolü (Döngü 22: çoğunlukla gereksiz).** R1 Edge'i de ≤ 60 sn içinde ücretsiz moda alır. Yalnız `API_FOOTBALL_PAID` tanımlıysa (eski kılavuz) silin. Eski `FOOTBALL_QUOTA_RESERVE` secret'ı tanımlıysa (ör. eski kılavuzdan kalan `500`) onu da silin; ücretsiz plan varsayılanı 6'dır. (Döngü 9 kodu ücretsiz planda bu değeri en fazla 50'ye kırpar, ama silmek doğru durumdur.) `FOOTBALL_QUOTA_RESERVE_PAID` tanımlıysa kalabilir; ücretsiz planda okunmaz. Ardından:
  ```
  npm run deploy:functions
  ```
  Secret'ı R1'den önce kapatmayın.
- [ ] **R3. Yalnız gerekirse: migration'ları da geri alın.** Önce 0019:
  ```sql
  drop function if exists public.fixture_days_ahead();
  delete from public.app_config where key = 'fixture_days_ahead';
  ```
  Ardından 0018'in sonundaki GERİ DÖNÜŞ bloğunu sırasıyla çalıştırın:
  ```sql
  drop trigger if exists app_config_api_paid_schedule on public.app_config;
  update public.app_config set value = 'false'::jsonb, updated_at = now() where key = 'api_paid';
  select public.apply_football_sync_schedule();
  drop function if exists public.on_api_paid_change();
  drop function if exists public.apply_football_sync_schedule();
  drop function if exists public.api_paid_for(text);
  select cron.unschedule('skor-invite-recount');
  drop function if exists public.invite_recount_held();
  delete from public.app_config where key = 'nba_api_paid';
  ```
  Sonra `supabase/migrations/0017_growth_invites.sql` dosyasını yeniden çalıştırın. En son şunu çalıştırın:
  ```sql
  drop function if exists public.invite_try_activate(uuid);
  ```
  Uygulama `api_paid()` yedeğine düşer (3 gün). Bu sıra PGlite testinde hatasız çalışır.
- Uygulamalar planı ön plana dönüşte yeniden okur. +2…+7 günlerde eski fikstür kalabilir; bu günler ücretsiz planda şeritte görünmez.

## D. Bakım (abonelik bitişi — GELISTIRMELER 3.39)

Pano aboneliği otomatik yenilenmez. Ücretli mod açıkken (`api_paid=true`; Döngü 22 öncesi `API_FOOTBALL_PAID=1`) `sync-matches` en çok 10 dakikada bir `/status` okur (günlük kotaya sayılmaz). Elle kontrol: `npm run verify:api -- --no-sample` (B5).
- Uygulama da (0028) plan `degraded` iken ücretsiz arayüze döner: puan durumu ve alarm vaatleri kalkar, şerit 3 gün olur.

- Plan `Free`, `active=false`, `end` geçmiş ya da `limit_day` ≤ 100 ise Edge **kendiliğinden ücretsiz moda düşer**: canlı iş yalnız :00/:30 (12–22 UTC) API'ye gider, fikstür −1…+1 gün, ücretsiz rezerv. Logda `[quota] ÜCRETLİ PLAN AKTİF DEĞİL — ücretsiz moda düşüldü` görünür. Plan yenilenince sonraki kontrolde ücretli moda döner.
- `end`'e 3 gün ya da daha az kaldıysa logda günde bir `[quota] ÜCRETLİ PLAN … GÜN İÇİNDE BİTİYOR` uyarısı çıkar.
- `api_paid` **otomatik değişmez**. Yenilemeyecekseniz bölüm C'yi (R1–R3) yine elle uygulayın; emniyet yalnız kotayı korur.
- Durum `app_config`'e yazılır (0022 uygulanmışsa). Kontrol sorgusu (tek satır):
  ```sql
  select (select value from public.app_config where key = 'api_paid') as api_paid, (select value ->> 'state' from public.app_config where key = 'football_plan_state') as plan_durumu, (select value -> 'reasons' from public.app_config where key = 'football_plan_state') as sebepler, (select value #>> '{}' from public.app_config where key = 'football_plan_end') as plan_bitis, (select round((extract(epoch from ((value #>> '{}')::timestamptz - now())) / 86400)::numeric, 1) from public.app_config where key = 'football_plan_end') as kalan_gun, (select updated_at from public.app_config where key = 'football_plan_state') as son_kontrol;
  ```
  Beklenen (ücretli, geçerli): `plan_durumu = paid`, `sebepler = []`, `kalan_gun` > 3. `plan_durumu = degraded` ise abonelik bitmiştir: yenileyin ya da bölüm C'yi uygulayın. Satır yoksa (`null`) secret kapalıdır ya da 0022 uygulanmamıştır.

### D3. Hesap askısı (Döngü 24)

API-Sports hesabı askıya alınırsa (ör. ödeme/kullanım sorunu) **her** istek `{"errors":{"access":"Your account is suspended, check on https://dashboard.api-football.com."}}` alır; futbol ve NBA verisi güncellenmez.

- Loglarda (`sync-matches`, `sync-nba`, `generate-preview`, `generate-halftime`) instance başına 10 dakikada bir tek satır görünür: `[api-sports] HESAP ASKIDA (API-Football) — tüm istekler reddediliyor, veri güncellenmez. …` (NBA için `(API-NBA)`). Ardından gelen `HATA` satırları `API-Football: HESAP ASKIDA (access suspended)` der.
- `npm run verify:api -- --no-sample` çıkış kodu **3** ve `SONUÇ: HESAP ASKIDA` yazar (0 istek; yine de askı sürerken gereksiz yere çalıştırmayın).
- Askı sürerken: elle API çağrısı yapmayın, B adımlarına geçmeyin, `api_paid`'i açmayın. Ücretli mod açıksa R1'i uygulayın. Panodan (dashboard.api-football.com) hesabı çözün; askı kalkınca `verify:api` 0 dönmeli.

### D2. NBA akıllı zamanlayıcı (0026 — GELISTIRMELER 3.45)

NBA ücretsiz kalır (100/gün). 0026 uygulandıysa `nba-sync-live` (`*/30 23,0-6`) yerine `nba-sync-tick` (`2-59/5 * * * *`) çalışır. Tick maç penceresi yoksa API'ye gitmez. Maç varken aralık kalan NBA kotasına göre 4–30 dk'dır. Başlama, devre arası ve maç sonu anlarında ek yoklama yapar. Futbol işleri ve bu belgedeki adımlar değişmez.

- **Kurulum sırası (Döngü 13 bulgu 1; atlamayın).** 0026, eski `sync-nba` üzerinde çalışırsa eski sürüm `{"mode":"tick"}` çağrısını `live` sayar. Bu durumda 5 dk'da bir API çağrılır (~288/gün) ve NBA kotası birkaç saatte biter. Sıra:
  1. `npm run deploy:functions` (mode=tick bilen `sync-nba`).
  2. SQL Editor'de elle bir tick çağrısı yapın (0026 henüz yokken):
     ```sql
     select public.call_edge_function('sync-nba','{"mode":"tick"}'::jsonb);
     ```
  3. Supabase panosu → Edge Functions → `sync-nba` → Logs. Beklenen satır: `[sync-nba] tick ok {"tick":"no_state"}`. Satırda `tick` anahtarı yoksa (ör. `{"updated":…,"enriched":…}`) eski sürüm çalışıyor demektir: 1. adımı tekrarlayın, 0026'yı çalıştırmayın.
  4. Ancak bundan sonra `0026_smart_scheduler.sql`.
- Kural 4 artık `nba-sync-tick` için geçerlidir: futbol geçişinde ve geri dönüşte ona dokunmayın. Dakikalık NBA (`cron.alter_job`) yalnız API-NBA ücretli plana geçtiğinde (`API_NBA_PAID=1`) yapılır; komut 0026 başlığındadır.
- 0026'dan sonra A4 listesinde `nba-sync-live` yerine `nba-sync-tick` görünür. Ayrıca `skor-poll-log-cleanup` (`52 4 * * *`) satırı eklenir. B11 sorgusunda `nba_live` `null` döner; bu beklenir. B9 etkilenmez.
- 0026'dan sonra 0003 ya da 0004'ü yeniden çalıştırmayın: `nba-sync-live` geri gelir ve `nba-sync-tick` ile birlikte iki NBA canlı işi çalışır (kota iki kat; Döngü 13 bulgu 6). Yanlışlıkla çalıştırıldıysa: `select cron.unschedule('nba-sync-live');`.
- Haftalık kontrol (UTC günü başına, tek sorgu):
  ```sql
  select polled_at::date as gun, count(*) filter (where reason <> 'enrich') as yoklama, count(*) filter (where reason = 'milestone') as olay, count(*) filter (where reason = 'enrich') as zenginlestirme, sum(requests) as istek, min(remaining_after) as en_dusuk_kalan, max(gap_min) as en_uzun_aralik_dk from public.sync_poll_log where sport = 'nba' and polled_at > now() - interval '7 days' group by 1 order by 1 desc;
  ```
  Beklenen: `istek` ≤ ~90, `en_dusuk_kalan` ≥ 5, `en_uzun_aralik_dk` ≤ 30. Maçsız günde satır yoktur. Bir günde `istek` > 94 olursa ya da `sync_state.last_reason = 'budget_exhausted'` gece yarısından (UTC) 1 saatten fazla önce görülürse 0026 sonundaki GERİ DÖNÜŞ bloğunu çalıştırın.

## Notlar

- 0018 yeniden çalıştırılırsa ardından 0019'u da çalıştırın. Aksi halde tetikleyici DELETE korumasını kaybeder.
- Gün sayısını değiştirmek için (1–7):
  ```sql
  update public.app_config set value = '5'::jsonb, updated_at = now() where key = 'fixture_days_ahead';
  ```
  Edge bir sonraki fikstür senkronunda bu değeri kullanır. Uygulama ön plana dönüşte okur.
- `api_paid` satırını silmeyin. Silinirse 0019 takvimi ücretsize döndürür. Secret açık kalırsa durum R1 sonrası ile aynıdır: R2'yi uygulayın.
