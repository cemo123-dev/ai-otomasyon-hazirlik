# Skor+ Test Raporu

Tarih: 2026-11-18. İncelenen commit'ler: `0af4f5a`, `fea17d2` (NBA logo kopyalama, futbol terimi bekçisi, NBA dosyası v3, Guard/Forward/Pivot mevkileri, iki takımlı box score).

## 1. Kalite kapıları

| Kapı | Sonuç |
|---|---|
| `npx tsc --noEmit` | Geçti: 0 hata |
| `npx eslint src` | Geçti: 0 hata, 0 uyarı |
| `npm run test:functions` | Geçti: 57 geçti, 0 başarısız, 2 atlandı. İlk koşu 56/56 idi; test ajanı 1 geçen ve 2 `ignore` testi ekledi. |
| `deno check */index.ts` | Geçti: 7/7 fonksiyon (ask-assistant, generate-analysis, generate-halftime, generate-preview, process-alert, sync-matches, sync-nba) |

Eklenen test dosyası: `supabase/functions/tests/sportTerms.edge.test.ts`. Atlanan 2 test bilinen hataları belgeliyor (bulgu 3 ve 4). Düzeltmeden sonra `ignore: true` kaldırılmalı.

## 2. E2E (http://localhost:8084, önizleme modu)

`npm run e2e` geçti: 8/8 betik, sayfa hatası yok.

- ht_ui: 3 kontrol
- alerts_ui: 4 kontrol
- nba_ui: 3 kontrol (seri alarmı, box score ev, box score deplasman)
- chat_ui: 4 kontrol
- teams_ui: 5 kontrol
- account_ui: 5 kontrol
- lineup_ui: 6 kontrol (NBA kadro sekmesi yok kontrolü dahil)
- preview_ui: 2 kontrol

Ekran görüntüleri 390 px genişlikte incelendi:

- `a4-nba.png`: Özet ekranı temiz. Seri alarmı ve çeyrek tablosu doğru, taşma yok, futbol terimi yok.
- `a5-boxscore.png`: iki takım alt alta, sabit oyuncu sütunu ve yatay kaydırma doğru. TOPLAM satırı ve mevki harfleri (G/F/C) doğru. Taşma yok.
- Ekran görüntüsündeki "DESERT VİPERS" (Türkçe büyük İ) hatası, koordinatöre göre güncel kodda düzeltildi. `BoxScoreTab.tsx:118` artık `toUpperCase()` kullanıyor. Görüntü düzeltmeden önce alınmıştı.

## 3. Bulgular

### 1. [yüksek] Boş oyuncu yanıtı veren maçlar box score geri doldurmasında sürekli yeniden istenir ve ortak API kotasını tüketir

- **Yer:** `supabase/functions/sync-nba/index.ts:169`, `:173-176`, `:189-217`
- **Senaryo:** Biten bir maç için `/players/statistics?game=` boş dizi dönebilir, ya da tüm oyuncular 0 dakika gelebilir. Bu durumda `toBoxScore` `null` döner ve `storeBoxScore` hiçbir şey yazmadan `true` döner. Sayaç `n++` artar ama `box_score` NULL kalır.
- **Etkisi:** Aynı maç sonraki her canlı çalıştırmada yeniden seçilir. Canlı senkron günde 16 kez çalışır, her çalıştırmada en fazla 5 istek yapılır ve bu 3 gün sürer. Bu, günde 80 isteğe kadar çıkar. API-Football ve API-NBA günde 100 isteklik kotayı paylaşıyor. `NBA_QUOTA_RESERVE` yalnızca 5. Kota UTC 00:00'da sıfırlanır; NBA gece kotayı tüketirse aynı günün futbol senkronu (TSİ 15:00 ve sonrası) kotasız kalır.
- **Not:** Bu commit'te sınır `MAX_ENRICH - done` (≤3) yerine bağımsız 5 oldu.
- **Öneri:**
  - Boş sonucu kalıcı olarak işaretle: örneğin `box_score = []`, ya da `box_attempts` / `box_checked_at` sütunu kullan ve sorguda `.is('box_score', null)` koşulunu buna göre değiştir.
  - Boş sonucu `n` sayacına katma.
  - Geri doldurmayı kalan kotaya bağla, ya da `MAX_BOX_BACKFILL` değerini 2–3'e düşür.
- **Durum:** Düzeltildi. Boş oyuncu yanıtı geri doldurmada `box_score = []` ile işaretlenir (`_shared/nbaBox.ts` `boxScoreToStore`), `.is('box_score', null)` bir daha seçmez; boşlar `n`'e katılmaz. İlk zenginleştirmede boş yanıt işaretlenmez, geri doldurma aynı çalıştırmada o maçı atlar. `MAX_BOX_BACKFILL` 3; geri doldurma `hasNbaQuota(1 + NBA_BOX_BACKFILL_RESERVE)` (varsayılan 20) ile. `BoxScoreTab` [] için "box score yok" metni gösterir.

### 2. [orta] Logo kovası listesi bir kez hata verirse boş küme önbellekte kalır; logolar Wikimedia'ya geri döner

- **Yer:** `supabase/functions/_shared/logoMirror.ts:19-27`, `:32-37`, `sync-nba/index.ts:49`
- **Senaryo:** `storage.list('nba')` geçici bir hata döner. `mirrored` modül düzeyinde `new Set()` olarak kalır ve sıcak worker yaşadığı sürece öyle kalır. Sonraki her `upsert` → `withMirroredLogos` çağrısı satırlara API'nin Wikimedia adresini geri yazar. Android'de 403 alınır ve logolar kaybolur.
- **Etkisi:** Aynı çalıştırmada `mirrorNbaLogos` boş küme yüzünden 12 logoyu yeniden indirir ve yükler. Ardından satırları tekrar Storage adresine taşır. Logolar her çalıştırmada gidip gelir ve Wikimedia'ya gereksiz trafik gider.
- **Öneri:**
  - Hata durumunda `mirrored`'ı önbelleğe alma (`null` bırak).
  - Bilinmeyen kümede `withMirroredLogos` mevcut satırın logosunu ezmesin: upsert'ten `home_logo` / `away_logo` alanlarını çıkar. Alternatif: Storage adresi zaten yazılmışsa koru.
- **Durum:** Düzeltildi. Liste hatası önbelleğe alınmaz (`loadMirrored` → `null`). Küme bilinmiyorsa `applyMirroredLogos` logo alanlarını tüm satırlardan çıkarır (upsert kolonları satırların birleşimi olduğu için mevcut logo korunur); `mirrorNbaLogos` o çalıştırmada atlanır.

### 3. [orta] Futbol terimi bekçisi, Türkçe büyük İ/I içeren terimleri kaçırıyor (yanlış negatif)

- **Yer:** `supabase/functions/_shared/sportTerms.ts:6-7`
- **Senaryo:** JS'nin `/iu` bayrağı Türkçe İ↔i ve I↔ı eşleşmesini yapmıyor. Şu metinler yakalanmıyor (deno ile doğrulandı):
  - "İlk 11'de değişiklik yok."
  - "İLK 11"
  - "PENALTI kararı"
  - "DEVRE ARASI skor 50-48"
  - "TEKNİK DİREKTÖR"
- **Etkisi:** Cümle başındaki "İlk 11" en olası durum. NBA analizinde veya sohbet yanıtında futbol terimi kalır.
- **Öneri:** Testten önce metni `toLocaleLowerCase('tr')` ile küçült ve desenleri küçük harfle yaz. Büyük harfe duyarlı `VAR` / `xG` testi orijinal metinle kalsın.
- **Test:** `tests/sportTerms.edge.test.ts`, ilk ignore testi.
- **Durum:** Düzeltildi. Desenler küçük harf, test `toLocaleLowerCase('tr')` metinde; `VAR`/`xG` orijinal metinde. İlk ignore testi açıldı.

### 4. [düşük-orta] Bekçide yanlış pozitifler ve boşluk hassasiyeti

- **Yer:** `supabase/functions/_shared/sportTerms.ts:6`, `:13`
- **Senaryo:**
  - `NBA_NAMES = /golden state/` tek boşluk bekliyor. "Golden  State" (çift boşluk) veya "Golden\nState" metninde `gol…` eşleşir ve metin atılır.
  - Türk basketbol yayınlarında yaygın olan "korner üçlüğü" futbol terimi sayılıyor. Bu durumda doğru LLM metni şablona düşer.
  - "Golf" ve "Golan" da işaretleniyor.
  - Ters yönde, "kırmızı  kart" (çift boşluk) yakalanmıyor.
- **Öneri:**
  - Boşlukları `\s+` ile eşleştir: `golden\s+state`, `(sarı|kırmızı)\s+kart`, `teknik\s+direktör` vb.
  - `korner` için `korner(?!\s*üçl)` istisnası ekle.
  - `gol\p{L}*` yerine Türkçe ek listesi kullan: `gol(ü|e|de|den|ler\p{L}*|cü\p{L}*|ü\p{L}*)?`
- **Durum:** Düzeltildi. Çok kelimeli terimlerde `\s+` (`golden\s+state` dahil), `korner(?!\s+üçl)`, `gol` yalnız Türkçe eklerle (`ü…`, `e`, `de`, `le…/lü…`, `cü…`, `süz…`; Golf/Golan/golden geçer). İkinci ignore testi açıldı, ek testler eklendi.

### 5. [düşük] `dropFootballSentences` üretimde kullanılmıyor ve paragraf/madde yapısını bozuyor

- **Yer:** `supabase/functions/_shared/sportTerms.ts:26-32`
- **Senaryo:** Bölme yalnızca `[.!?]` ve büyük harf sınırında yapılıyor. `"Q3'te fark açıldı.\n\n- Madde: bench iyi.\n- Gol yok.\nSon."` girdisi `"Son."` döndürür. Temiz ilk cümle ve madde de atılır, satır sonları `join(' ')` ile kaybolur.
- **Not:** `dossier.ts:268` `sanitizeAnswer` aynı bölme mantığını kullanıyor. NBA sohbet yanıtı madde işaretli gelirse fazla cümle atılabilir. Yanıt <6 kelimeye düşerse soru hakkı iade edilir; bu güvenli ama yanıt kaybolur.
- **Öneri:** Kullanılmayan fonksiyonu sil, ya da önce satırlara böl (`\n`) ve sonra cümlelere böl. Satır yapısını koru.
- **Durum:** Düzeltildi. `dropFootballSentences` ve testi silindi. `sanitizeAnswer` önce satırlara, sonra cümlelere böler ve satır yapısını korur (yeni test).

### 6. [düşük] Analiz etiketleri ve çeyrek kırılmaları süzgeç sonrası boş kalabilir

- **Yer:** `supabase/functions/_shared/nbaAnalysis.ts:333`, `:340`, `:361-364`
- **Senaryo:**
  - `verdict_label` (`o.el`) bekçiden geçmiyor; LLM etiketine futbol terimi girerse doğrudan görünür.
  - `quarter_runs` filtresi 3 kırılmanın hepsini atabilir. Kart boş liste ile çizilir; boş durum metni var mı kontrol edilmeli.
  - `star` bulunamazsa ve `o.y.l` futbol terimi içerirse `headline` `''` olur.
- **Öneri:**
  - `verdict_label` için `basketballOr(o.el, …)` kullan.
  - Filtre sonrası boşsa `mt.decisive` / `mt.quarters` üzerinden deterministik bir kırılma satırı üret.
  - `headline` için skor tabanlı yedek cümle kullan.
- **Durum:** Düzeltildi. `verdict_label` `basketballOr` ile (yedek etiket türüne göre); süzgeç sonrası kırılma kalmazsa `deterministicRun` (kırılma periyodu, yoksa en büyük fark); spotlight başlığı yıldız yoksa skor cümlesi. Testler: `tests/nbaAnalysis.test.ts`.

### 7. [düşük] Skor null ise yedek başlık "0-0 kazandı" yazar

- **Yer:** `supabase/functions/_shared/nbaAnalysis.ts:315-317`, `:327-331`
- **Senaryo:** `home_score` / `away_score` null ya da eşit olabilir. Bu bozuk veya eksik senkronda olur. `hs >= as` ev sahibini kazanan sayar ve başlık "X, Y karşısında 0-0 kazandı" olur.
- **Öneri:** Skor eşit ya da null ise "X ile Y maçı ws-ls bitti" gibi nötr bir cümle kullan.
- **Durum:** Düzeltildi. `nbaResultSentence`: skor null ise "X ile Y maçı sona erdi", eşitse "X ile Y maçı a-b bitti".

### 8. [düşük] Box score gelmeyen NBA maçının dosyası hiç önbelleğe alınmaz

- **Yer:** `supabase/functions/ask-assistant/index.ts:93-94`
- **Senaryo:** API'nin oyuncu verisi hiç vermediği maçlarda (bulgu 1 ile aynı durum) ya da 0014 kurulmamışsa `box_score` hep boş kalır. Her soru dosyayı yeniden derler: 4 DB sorgusu. Token harcanmaz.
- **Öneri:** Maç bitişinden belli bir süre sonra (ör. 6 saat) box score olmadan da önbelleğe al. Alternatif: bulgu 1'deki "denendi" işaretine bak.
- **Durum:** Düzeltildi. `isNbaBoxPending`: `box_score` [] ise ya da başlamadan 9 saat (maç ~3 sa + 6 sa) geçtiyse dosya box score'suz önbelleğe alınır; `kickoff_at` seçime eklendi.

### 9. [düşük] `mirrorNbaLogos` her çalıştırmada tüm NBA maç satırlarını tarıyor; başarısız logolar sınırsız yeniden deneniyor

- **Yer:** `supabase/functions/_shared/logoMirror.ts:129-133`, `:152-168`
- **Senaryo:**
  - Sorguda tarih veya `limit` yok. Tablo büyüdükçe her 30 dakikada tam tarama yapılır; PostgREST 1000 satır sınırından sonra bazı takımlar görülmeyebilir.
  - `MAX_PER_RUN` yalnızca başarılı kopyaları sayıyor. Logosu hiçbir yoldan inmeyen takımlar için her çalıştırmada takım başına 4–5 Wikimedia isteği yapılır ve bunlar sırayla, zaman aşımı olmadan çalışır. Bu, edge fonksiyonunun süre sınırına yaklaşabilir.
- **Öneri:**
  - Satırları `distinct` takım listesi ya da son 30 gün ile sınırla.
  - Denemeleri say: `attempts >= MAX_PER_RUN` olunca dur.
  - `fetch` için `AbortSignal.timeout(8000)` kullan.
- **Durum:** Düzeltildi. Tarama son 30 gün (`kickoff_at`), deneme sayısı `MAX_PER_RUN` ile sınırlı (başarısızlar da sayılır), tüm `fetch` çağrılarında `AbortSignal.timeout(8000)`.

### 10. [düşük] Önizleme NBA verisinde "Devre arasında" ifadesi var

- **Yer:** `src/lib/data/nbaMockData.ts:127`
- **Senaryo:** Önizleme modunda NBA analiz kartında "Devre arasında 55-55 olan skor…" görünüyor. Sunucu bekçisi "devre arası"nı futbol terimi sayıyor; ekip kendi kuralıyla çelişiyor.
- **Öneri:** "İlk yarıyı 55-55 kapatan skor…" yaz.
- **Durum:** Düzeltildi. "İlk yarıyı 55-55 kapatan skor…".

### 11. [bilgi] Önizleme sohbet şablonları NBA'de futbol odaklı

- **Yer:** `src/lib/data/assistantMockData.ts:8-27`
- **Senaryo:** NBA maçında önizlemede "kırılma" veya "hakem" sorulursa yanıt "şut kalitesi", "penaltı, kırmızı kart veya VAR" der. Yalnızca önizlemede görülür.
- **Öneri:** Önizleme şablonlarını `m.sport_type === 'nba'` için ayır.
- **Durum:** Düzeltildi. `mockAnswer` NBA maçında `mockNbaAnswer`'a gider (çeyrek, rotasyon, faul, seri dili).

## 4. NBA'den erişilen arayüzde futbol terimi taraması

- `NbaAnalysisCards`, `NbaStatsBars`, `QuarterTable` ve `BoxScoreTab`: yalnızca kod yorumlarında "Kart" kelimesi var. Ekranda görünen metinde futbol terimi yok.
- `PaywallGate`, `GeneratingLoader` (NBA_STEPS) ve `AssistantChat` (chip ve placeholder): NBA dalları temiz.
  - `PaywallGate.tsx:53-54` "Teknik direktör" yalnızca futbol yer tutucusunda.
- `match/[id].tsx`: `FollowBar` ("devre arası raporu al") yalnızca futbolda gösteriliyor (`!nba` koşulu, satır 68). `StatsBars` ("xG & Şutlar") yerine NBA'de `NbaStatsBars` kullanılıyor.
- Kalan bulgular: önizleme verisi ve şablonları (bulgu 10 ve 11).

## Döngü 2

Tarih: 2026-11-18. Kapsam: tüm uygulama (edge function'lar, migration'lar/RLS, istemci, UX). Döngü 1'deki düzeltmeler yeniden raporlanmadı.

### Kalite kapıları

| Kapı | Sonuç |
|---|---|
| `npx tsc --noEmit` | Geçti: 0 hata |
| `npx eslint src` | Geçti: 0 hata, 0 uyarı |
| `npm run test:functions` | Geçti: 69 geçti, 0 başarısız |
| `deno check */index.ts` | Geçti: 7/7 fonksiyon |
| `npm run e2e` | Geçti: 8/8 betik, sayfa hatası yok |

Eklenen test: `e2e/narrow_ui.mjs`. Liste, maç, istatistik, kadro, paywall, ayarlar ve NBA ekranlarını 360 px genişlikte açar. Yatay taşma yok, sayfa hatası yok (`n1`–`n6` ekran görüntüleri). 360 px'te "Canlı · N" çipi iki haneli sayıyla sınıra çok yakın. Büyük sistem yazı tipinde filtre satırı taşabilir; `flexWrap` veya yatay kaydırma önerilir.

### Bulgular

#### 1. [yüksek] Verisi hazır olmayan maçta AI analizi denemeleri tükenir ve analiz kalıcı olarak kilitlenir
- **Yer:** `supabase/migrations/0001_init.sql:136-147`, `supabase/functions/generate-analysis/index.ts:44`, `:51`. Aynı desen: `0005_prematch.sql:135-145` + `generate-preview/index.ts:67`.
- **Senaryo:** Maç `FT` ama `stats` NULL olabilir. Örnekler:
  - Ücretsiz planda `schedule` modu biten maçların yalnız 3'ünü zenginleştirir.
  - API biten maçta `statistics: []` döner (hazırlık maçları, düşük kapsamlı elemeler).
  - NBA'de `enrichFinished` henüz çalışmamıştır.
- **Akış:** Pro kullanıcı AI sekmesini açar. RPC `analysis_attempts`'i artırır, fonksiyon "istatistik yok" ile `failed` yazar. 3 açılış veya "Tekrar dene" sonrası `attempts >= 3` olur. İstatistik sonradan gelse bile hiçbir şey sayacı sıfırlamaz. Analiz o maç için herkese kalıcı olarak "Analiz şu an alınamıyor" gösterir; "Tekrar dene" butonu işe yaramaz.
- **Maç önü raporu:** Aynı sorun var. "İlk 11 açıklanmadı" (T-45 dk kapısı) 4 denemeyi tüketir ve her deneme 1 API isteği harcar.
- **Ek:** `generating` + 3 dk koşulunda deneme sınırı yok. Sürekli çöken bir üretim her istekte yeniden Gemini çağırır.
- **Öneri:**
  - RPC'de `stats is null` (NBA'de `stats->'metrics'`) ise sayaç artırmadan `'not_ready'` dönsün. İstemcide "veri bekleniyor" durumu gösterilsin.
  - "Veri yok" hatasında `failed` yerine `none` yazılsın, deneme iade edilsin.
  - Senkron `stats` yazınca `analysis_status='failed'` satırlarını `none / attempts=0` yapsın.
  - `generating` yeniden denemesine `attempts < 3` koşulu eklensin.
- **Durum:** Düzeltildi. `0015_quality.sql`: `request_match_analysis` istatistik yoksa (NBA'de `stats->'metrics'`) sayaç artırmadan `'not_ready'` döner; `request_match_preview` ilk 11 son 5 dk içinde denenmişse `'not_ready'` döner (maç başına 5 dk'da en fazla 1 API isteği). Takılı `generating` yeniden denemesi deneme sınırına tabi; hakkı biten takılı üretim `failed` döner. Yeni `matches_reset_ai_attempts` tetikleyicisi senkron yeni `stats` / `lineups` / `lineup_detail` yazınca `failed` satırları `none / attempts=0` yapar. `generate-analysis` ve `generate-preview` "veri yok" durumunda `failed` yerine `none` yazıp denemeyi iade eder. İstemci: "Maç verisi bekleniyor" / "İlk 11 henüz açıklanmadı" kartları + "Tekrar kontrol et".

#### 2. [yüksek] Ücretsiz planda biten maçlar saatlerce "canlı 90'" görünür
- **Yer:** `supabase/functions/sync-matches/index.ts:140-146`, `_shared/apiFootball.ts:74`, `:96-107`
- **Senaryo 1:** Canlı listeden düşen (`gone`) maçlar yalnız `getFixturesByIds` ile güncellenir. Ücretsiz planda bu çağrı çalıştırma başına en fazla 3 maç çeker. Cumartesi ~17:00 UTC'de PL, Bundesliga, Serie A ve LaLiga'dan 10–15 maç aynı anda biter. Her 30 dk'da yalnız 3'ü `FT` olur. Sonuncusu 1,5–2,5 saat "canlı 90'" kalır ve "Canlı · N" sayısını şişirir. Kota rezervi dolarsa hiçbiri güncellenmez.
- **Senaryo 2:** Son canlı çalıştırma 22:30 UTC. O anda uzatma veya penaltıda olan maç (Şampiyonlar Ligi gecesi) ertesi gün 09:00 UTC `schedule`'a kadar canlı kalır. Canlı maçlar "Bugün" listesinde de gösterildiği için ertesi sabah dünün maçı "Canlı" görünür.
- **Öneri:**
  - `gone.length > MAX_SINGLE_FETCH` olduğunda önce tek `/fixtures?date=<bugün>&timezone=Europe/Istanbul` isteğiyle (1 istek) tüm maçların durum ve skorunu `mapCore` ile güncelle. Detay için 3 maç sınırı kalsın (NBA tarafı zaten tarih sorgusu kullanıyor).
  - Son canlı çalıştırmayı DB'de canlı maç kaldıkça uzat, ya da 23:00 UTC'ye ek bir "temizlik" çalıştırması koy.
- **Durum:** Düzeltildi. `sync-matches` canlı modda listeden düşen maç sayısı `MAX_SINGLE_FETCH`'i aşınca (veya kota rezervi doluysa) başlama günü başına tek `/fixtures?date=&timezone=Europe/Istanbul` isteğiyle durum/skor günceller (`hasQuotaForStatus`: kalan ≤10 değilse). Detay (olay/istatistik) sonraki çalıştırmalarda `summary_teaser` boş biten maçlardan tamamlanır. Senaryo 2: 0015 ile 23:15 UTC'de tek ek `skor-sync-cleanup` çalıştırması. Tarih gruplama `_shared/syncUtils.ts` + `tests/syncUtils.test.ts`.

#### 3. [yüksek] Ana ekranda yükleme hatası çıkmazdır: yeniden deneme yok
- **Yer:** `src/app/index.tsx:131-132`, `src/hooks/useMatches.ts:32-40`, `:75-86`
- **Senaryo:** Uygulama ağsız veya zayıf ağda açılır. `listMatches` hata verir ve yalnız düz hata metni gösterilir. `SectionList` (ve `RefreshControl`) render edilmediği için çekip yenileme yok. Buton da yok. `load` yalnız spor değişince veya gün dönünce yeniden çalışır. Ağ gelse bile ekran hata metninde kalır; kullanıcı uygulamayı kapatıp açmak zorundadır. Hata metni İngilizce ham `PostgrestError`/`TypeError` olabilir ("Failed to fetch" / "Network request failed").
- **Öneri:**
  - Hata durumunda "Tekrar dene" butonu ve anlaşılır Türkçe metin göster ("Bağlantı yok, tekrar dene").
  - Uygulama öne gelince otomatik `load()` çağır (bkz. bulgu 4).
- **Durum:** Düzeltildi. Hata durumunda Türkçe metin (`lib/errors.ts`: ağ hatası → "Bağlantı kurulamadı. İnternetini kontrol edip tekrar dene."), "Tekrar dene" butonu ve çekip yenileme. Uygulama öne gelince otomatik yeniden yükleme (bulgu 4). Yeni e2e: `e2e/home_error_ui.mjs` (`?mockFail=list`).

#### 4. [orta] Uygulama arka plandan dönünce veri tazelenmez; kaçan Realtime olayları kaybolur
- **Yer:** `src/hooks/useMatches.ts:66-68` (AppState yalnız gün kontrolü yapıyor), `src/hooks/useMatch.ts:9-23`
- **Senaryo:** Kullanıcı uygulamayı arka plana alır, işletim sistemi WebSocket'i kapatır. Bu sırada skorlar değişir. Geri gelince kanal yeniden bağlanır ama kaçan olaylar tekrar gönderilmez. Liste ve maç ekranı çekip yenilemeye kadar eski skoru gösterir; maç ekranında yenileme de yok.
- **Öneri:** `AppState` `active` olayında `loadRef.current()` çağır. `useMatch`'e de aynı tazelemeyi ve `RefreshControl` ekle.
- **Durum:** Düzeltildi. `useMatches`: `AppState` `active` olayında liste her durumda yeniden çekilir. `useMatch`: aynı tazeleme + maç ekranında `RefreshControl`.

#### 5. [orta] Maç ekranında ağ hatası "Maç bulunamadı." gösterir; söz yanıtlanmamış reddedilir
- **Yer:** `src/hooks/useMatch.ts:15-18`, `src/app/match/[id].tsx:59-60`
- **Senaryo:** `getMatch` hata fırlatır (ağ yok, ya da push ile açılışta oturum hazır değil). `.then().finally()` zincirinde `catch` yok ve unhandled rejection oluşur. `match` null kaldığı için "Maç bulunamadı." yazar. Bu yanlış bir mesajdır ve yeniden deneme yolu yok. Metin `ScrollView`/arka plan dışında render edildiği için de stilsiz görünür.
- **Ek:** Geç dönen `getMatch` sonucu, arada gelen daha yeni Realtime satırını ezer (`setMatch(m)` birleştirme yapmıyor).
- **Öneri:** `catch` ile `error` durumu ve "Tekrar dene" ekle. Sonucu `prev` ile birleştirerek yaz (`updated_at` karşılaştırmasıyla).
- **Durum:** Düzeltildi. `useMatch` hataları yakalar (`error` + `reload`); maç ekranı ağ hatasında "Maç bulunamadı" yerine hata metni ve "Tekrar dene" gösterir (stilli, arka planlı). Sonuç `updated_at` karşılaştırmasıyla birleştirilir: geç dönen çekim daha yeni Realtime satırını ezmez.

#### 6. [orta] İlk açılışta eşzamanlı `ensureSession` çağrıları birden çok anonim kullanıcı oluşturur
- **Yer:** `src/lib/supabase.ts:40-50`. Çağıranlar aynı anda çalışır: `usePremium.tsx:23-36` (`getPremium`, `isTestUser`) ve `useFollows.tsx:35-41` (`listFollowedIds`, `listFollowedTeams`).
- **Senaryo:** İlk açılışta 4 çağrı oturum yok görür ve her biri `signInAnonymously()` çağırır. Kurulum başına 4 anonim `auth.users` kaydı oluşur; MAU ve tablo şişer. Son biten oturum kalır, önceki yanıtlar başka uid'e aittir. Supabase'in IP başına anonim giriş sınırı (varsayılan saatte 30) CGNAT arkasındaki mobil kullanıcılarda 4 kat hızlı dolar. Bu durumda "anonim oturum açılamadı" olur; takip, Pro ve asistan RPC'leri çalışmaz.
- **Öneri:** `ensureSession`'a tek uçuş (in-flight promise) önbelleği ekle: `let pending: Promise<string|null> | null`.
- **Durum:** Düzeltildi. `ensureSession` tek uçuş: eşzamanlı çağrılar aynı oturum söz'ünü paylaşır, yalnız bir `signInAnonymously()` çalışır.

#### 7. [orta] Asistan sorusu `pending`'de takılırsa hak yanar ve sohbet kalıcı olarak kilitlenir
- **Yer:** `supabase/functions/_shared/gemini.ts:34-38` (fetch zaman aşımı yok), `0008_assistant.sql:97-107`, `0009_maintenance.sql` (pending temizliği yok), `src/hooks/useAssistant.ts:52-57`, `src/components/analysis/AssistantChat.tsx:25`
- **Senaryo:** Gemini isteği askıda kalır, ya da pg_net/edge çağrısı düşer. Edge Function duvar saati sınırında öldürülür, `catch` çalışmaz ve satır `pending` kalır.
- **Sunucu tarafı:** `pending` satırı 3 haktan birini sayar (`status <> 'failed'`).
- **İstemci tarafı:** `pending` true kaldığı sürece giriş ve çipler kalıcı olarak devre dışıdır. "Maç verisine bakılıyor…" sonsuza kadar döner ve her 4 sn'de `listChat` sorgusu atılır.
- **Aynı risk:** Generate fonksiyonlarındaki Gemini çağrılarında da aynı zaman aşımı riski var.
- **Öneri:**
  - `fetch`'e `AbortSignal.timeout(25_000)` ekle.
  - `run_maintenance` (veya `ask_assistant` başı) 5 dk'dan eski `pending` satırları `failed` + iade metniyle kapatsın.
  - İstemci 2 dk'dan eski `pending`'i başarısız gibi göstersin ve yoklamayı durdursun.
- **Durum:** Düzeltildi. `_shared/gemini.ts`: deneme başına `AbortSignal.timeout(25 sn)` (`GEMINI_TIMEOUT_MS`). 0015: `ask_assistant` 2 dk'dan eski kendi `pending` sorusunu `failed` + iade metniyle kapatır (hakka sayılmaz); `run_maintenance` 5 dk'dan eski tüm `pending` satırları kapatır. İstemci 2 dk'dan eski `pending`'i başarısız gösterir ve yoklamayı durdurur.

#### 8. [orta] Ertelenen, iptal edilen veya askıya alınan maç "başlayacak maç" gibi görünür
- **Yer:** `src/lib/types.ts:168-172`, `src/components/MatchRow.tsx:45-51`, `src/app/match/[id].tsx:214-221`
- **Senaryo:**
  - `PST`, `CANC`, `ABD`, `AWD`, `WO`, `TBD` durumları ne canlı ne bitmiş sayılır. Listede ve maç başlığında yalnız başlama saati yazar ("20:00"), skor "–" olur.
  - Sunucu `SUSP`'u canlı sayar (`_shared/types.ts:133`) ama istemcinin `LIVE_STATUSES` listesinde `SUSP` yok. Askıya alınan maç istemcide "başlamamış" görünür.
  - AI sekmesi ertelenen maçta "Analiz maç bitince hazırlanır" der.
- **Öneri:** Durum etiketi eşlemesi ekle: Ertelendi, İptal, Yarıda kaldı, Askıda, Hükmen. `SUSP`'u istemci listesine ekle. Bu durumlarda zil ve AI sekmesi için uygun boş durum göster.
- **Durum:** Düzeltildi. Yeni saf modül `src/lib/status.ts` (Deno testi `tests/status.test.ts`, sunucu `LIVE` ile eşitlik dahil): `SUSP` istemcide canlı; listede ve maç başlığında Ert./İptal/Yarıda/Hükmen etiketleri, canlı rozette "Askı"/"Ara", TBD'de saat yerine "—"/"Saat belli değil". Bu durumlarda zil/takip çubuğu gizli, AI sekmesi "AI taktik analizi üretilmez" kartı gösterir.

#### 9. [orta] Takım takibi bırakılınca maç takipleri kalır; tek maçtan çıkmak mümkün değil
- **Yer:** `supabase/migrations/0010_teams.sql:48-59`, `:75-81`, `supabase/functions/sync-matches/index.ts:69`, `sync-nba/index.ts:76`
- **Senaryo 1:** Takım takip edilince takımın başlamamış maçları `match_follows`'a eklenir. Takip bırakılınca yalnız `team_follows` satırı silinir; otomatik eklenen maç takipleri kalır. Kullanıcı artık takip etmediği takımın maçları için "Maç başladı" ve devre arası bildirimleri almaya devam eder.
- **Senaryo 2:** Takımı takip eden kullanıcı bir maçın zilini kapatır. Her günlük `schedule` çalıştırmasında `follow_team_fixtures` aynı maçı `on conflict do nothing` ile yeniden ekler. Kullanıcının tercihi ertesi gün geri alınır.
- **Öneri:**
  - `match_follows`'a `source` ('manual' | 'team') kolonu ekle. Takım bırakılınca `source='team'` ve `NS` satırlarını sil.
  - Elle bırakılan maçlar için `match_unfollows` (veya `muted`) kaydı tut ve `follow_team_fixtures` bunları atlasın.
- **Durum:** Düzeltildi. 0015: `match_follows.source` ('manual' | 'team') + tek seferlik geçiş (takip edilen takımın başlamamış maçları 'team'), `match_unfollows` tablosu. Takım bırakılınca yalnız `source='team'` ve `NS` maç takipleri silinir (kullanıcının takip ettiği diğer takımın maçı kalır). Elle bırakılan maç `match_unfollows`'a yazılır; `toggle_team_follow` ve `follow_team_fixtures` bunları yeniden eklemez. Önizleme verisi aynı davranışı taklit eder.

#### 10. [orta] Ücretsiz planda vaat edilen bildirimler gelmez; NBA "maç başladı" bildirimi futbol özelliği vaat eder
- **Yer:**
  - `sync-matches/index.ts:166` ve `sync-nba/index.ts:115`: akıllı alarmlar yalnız `PAID`.
  - `_shared/teamEvents.ts:48`
  - `src/app/match/[id].tsx:196`
  - `src/app/settings.tsx:14-19`, `:53`
- **Senaryo:** Üretim ücretsiz planda çalışıyor.
  - Baskı, kırmızı kart ve NBA seri alarmları hiç üretilmez. Ayarlar ekranı bu türleri açılıp kapanabilir gösteriyor. Takip çubuğu "akıllı alarm ve devre arası raporu al" diyor.
  - Devre arası tespiti 30 dk'lık cron ile ~15 dk'lık devre arasını yaklaşık %50 olasılıkla yakalar.
  - "Maç başladı" bildirimi her kullanıcıya "Devre arası raporu ve akıllı alarmlar takipte." der. Ücretsiz kullanıcıda rapor Pro'ya kilitli, alarmlar hiç yok.
  - NBA'de aynı metin gidiyor; NBA'de devre arası raporu yok (Döngü 1 terim politikasıyla da çelişiyor).
- **Öneri:**
  - Push metnini spora ve plana göre ayır (NBA: "Seri alarmı takipte" ya da yalnız "başladı").
  - `PAID` değilken alarm satırlarını ayarlarda "yakında" olarak devre dışı göster ve takip çubuğu metnini gerçek davranışa uydur.
- **Durum:** Düzeltildi. "Maç başladı" metni `syncUtils.kickoffBody`: ücretsiz planda yalnız "X - Y başladı.", ücretli futbolda devre arası + akıllı alarm, ücretli NBA'de "Seri alarmı takipte" (NBA'de devre arası yok; testli). 0015 `api_paid()`'i istemciye açar (`useApiPaid`). Ücretsiz planda ayarlarda Baskı / Kırmızı Kart / NBA Seri "Yakında" ile devre dışı; plan bilinmiyorsa nötr not. Takip çubuğu ücretsizde "maç başlayınca bildirim al".

#### 11. [orta] Asistan girişi: klavye gönder butonunu yutar ve hatada yazılan soru kaybolur
- **Yer:** `src/app/match/[id].tsx:66` (`ScrollView`'da `keyboardShouldPersistTaps` yok, `KeyboardAvoidingView` yok), `src/components/analysis/AssistantChat.tsx:27-31`
- **Senaryo:**
  - Klavye açıkken "Sor"a ilk dokunuş yalnız klavyeyi kapatır; soru ikinci dokunuşta gider.
  - Giriş uzun `ScrollView`'un en altında. Android edge-to-edge'de klavye giriş satırını örtebilir.
  - `send` sorudan önce `setText('')` çağırır. `busy`, `invalid` veya ağ hatası dönerse kullanıcının yazdığı soru silinmiş olur.
- **Öneri:**
  - `keyboardShouldPersistTaps="handled"` ve `automaticallyAdjustKeyboardInsets` (veya `KeyboardAvoidingView`) ekle.
  - Metni yalnız `res === 'queued'` olunca temizle.
- **Durum:** Düzeltildi. Maç ekranı `ScrollView`: `keyboardShouldPersistTaps="handled"`, iOS'ta `automaticallyAdjustKeyboardInsets`, Android'de `KeyboardAvoidingView`. Soru metni yalnız `'queued'` dönünce temizlenir. Klavye davranışı gerçek cihazda doğrulanmalı.

#### 12. [orta] OTA güncellemesi açılıştan saniyeler sonra uygulamayı habersiz yeniden başlatır
- **Yer:** `src/lib/updates.ts:26-29`, `src/app/_layout.tsx:16-18`
- **Senaryo:** Mobil veride indirme 5–20 sn sürebilir. Bu arada kullanıcı maç açar, soru yazar veya bildirime dokunarak maç ekranına gelir. `reloadAsync()` uygulamayı ana ekrana sıfırlar ve yazılan metin ile gezinti kaybolur. Bildirimden açılan maç kaybolur; bu, soğuk açılış bildirim yönlendirmesini de etkisiz kılar.
- **Öneri:**
  - Yeniden yüklemeyi yalnız kısa bir süre içinde (ör. 3 sn) bittiyse ve kullanıcı hâlâ ana ekrandaysa yap.
  - Aksi halde güncellemeyi sonraki açılışa bırak, ya da "Yeni sürüm hazır, yeniden başlat" bandı göster.
  - Not: soğuk açılışta bildirim dokunuşu için `useLastNotificationResponse` / `getLastNotificationResponse` kullanılmıyor (`_layout.tsx:13` yalnız dinleyici kuruyor). Gerçek cihazda doğrulanmalı.
- **Durum:** Düzeltildi. `lib/updates.ts`: `reloadAsync` yalnız güncelleme açılıştan ≤3 sn içinde indiyse ve kullanıcı ana ekrandan ayrılmadıysa (`usePathname` / bildirim açılışı `markUserNavigated`); aksi halde sonraki açılışta uygulanır. Bildirim yönlendirmesi `useLastNotificationResponse` + `clearLastNotificationResponse` (SDK 58 `expo-notifications` 58.1.9 tipleri ve v58 dokümanıyla doğrulandı); yalnız native'de render edilir. Gerçek cihazda soğuk açılış doğrulanmalı.

#### 13. [düşük] Kalabalık maçta push alıcı sorgusu URL sınırını aşıp sessizce düşebilir
- **Yer:** `supabase/functions/_shared/notify.ts:18-31`
- **Senaryo:** `notification_prefs` ve `push_tokens` sorguları tüm takipçi uid'lerini `in.(…)` ile GET URL'ine koyar (uid başına ~37 karakter). Popüler bir derbide yüzlerce takipçide URL sınırı aşılabilir. Hatalar okunmadığı için (`tokens` null) bildirim hiç gitmez ve log da düşmez.
- **Öneri:** Alıcıları tek bir SQL RPC ile seç (join + tercih filtresi), ya da uid listesini 100'lük parçalara böl ve hataları logla.
- **Durum:** Düzeltildi. `notify.ts`: uid ve token listeleri 100'lük parçalarla sorgulanır (`syncUtils.chunk`, testli); takipçi/token/silme hataları loglanır.

#### 14. [düşük] Liste sorgusu kullanılmayan ağır JSON kolonlarını çeker
- **Yer:** `src/lib/data/supabaseSource.ts:24-28`
- **Senaryo:** Ana liste 3 günlük tüm maçlar için `events`, `stats` ve `lineups` (maç önü kadro) çekiyor. Bu kolonlar `MatchRow`'da kullanılmıyor. Mobil veride açılış yavaşlar ve gereksiz veri harcanır.
- **Öneri:** Liste için hafif kolon kümesi kullan. Ağır kolonlar yalnız `getMatch`'te çekilsin.
- **Durum:** Düzeltildi. `supabaseSource.listMatches` yalnız `LIST_COLUMNS` çeker (events, stats, lineups yok; satırda `null`). `getMatch` ağır kolonları ve 42703 geri düşüşlerini korur.

#### 15. [düşük] Sessiz hatalar ve erişilebilirlik eksikleri
- **Yer:**
  - Sessiz hatalar: `MatchRow.tsx:24`, `match/[id].tsx:192`, `:249` (`toggle(...).catch(() => {})`)
  - Eksik rol ve etiketler: `index.tsx:66-71` (Pro butonu), `:102` (filtre çipleri), `MatchRow.tsx:40` (satır)
- **Senaryo:**
  - Ağsızken zil veya yıldız dokunuşu hiçbir geri bildirim vermez; kullanıcı takip ettiğini sanar.
  - Filtre çiplerinde `accessibilityRole`/`accessibilityState` yok. Pro butonunda rol ve etiket yok. Maç satırında özet etiket yok (ekran okuyucu skorları bağlamsız okur).
- **Öneri:**
  - Hata durumunda kısa bir uyarı göster (toast veya satır içi metin).
  - Çiplere `accessibilityRole="tab"` + `selected` ekle.
  - Satıra `accessibilityLabel` ekle: "Ev 1, Deplasman 0, 58. dakika".
- **Durum:** Düzeltildi. Zil / yıldız / takip çubuğu hatası `useFollows.followError` ile 4 sn'lik uyarı (`FollowErrorNotice`, liste ve maç ekranı). Filtre çipleri `tablist`/`tab` + `selected` + etiket ("Canlı, N maç"), Pro butonu `button` + etiket, maç satırı özet etiketi ("Ev 1, Deplasman 0, 58. dakika"; web'de iç içe buton olmasın diye rol yalnız native'de). Filtre satırı `flexWrap`.

KRİTİK/YÜKSEK/ORTA SAYISI: 12 (kritik 0, yüksek 3, orta 9)

## Döngü 3

Tarih: 2026-11-18. Kapsam: Döngü 2 düzeltmelerinin regresyon incelemesi (commit edilmemiş diff, `0015_quality.sql`) + kalan sorunlar. Döngü 1–2'de raporlananlar yeniden yazılmadı.

### Kalite kapıları

| Kapı | Sonuç |
|---|---|
| `npx tsc --noEmit` | Geçti: 0 hata |
| `npx eslint src` | Geçti: 0 hata, 0 uyarı |
| `npm run test:functions` | Geçti: 78 geçti, 0 başarısız |
| `deno check */index.ts` | Geçti: 7/7 fonksiyon |
| `npm run e2e` | Geçti: 9/9 betik, sayfa hatası yok |
| `node e2e/narrow_ui.mjs` | Geçti: 360 px'te 7 ekranda yatay taşma yok |

Eklenen test: `e2e/refresh_error_ui.mjs`. `npm run e2e`'ye eklenmedi; bulgu 1 düzelene kadar `exit 2` ile biter. Test önce listeyi yükler, sonra ağı keser ve uygulamayı öne getirir (`visibilitychange`). Sonuç: `hata kutusu=true, liste görünür=false` (`e2e/shots/r1-arka-plan-hatasi.png`).

Regresyon incelemesinde sorun bulunmayanlar:
- `ensureSession` tek uçuş: `inflight` hata ve başarıda sıfırlanıyor.
- `useMatch`: `updated_at` birleştirmesi.
- OTA: yeniden yükleme penceresi + `usePathname`.
- `useLastNotificationResponse`: yalnız native'de.
- `status.ts` etiketleri.
- `LIST_COLUMNS`: liste arayüzü düşürülen kolonların hiçbirini okumuyor.
- `hasQuotaForStatus` + tarih başına durum düzeltmesi.
- `gemini.ts` zaman aşımı.
- `ask_assistant` pending temizliği.
- `AssistantChat`: metin yalnız `queued` dönünce siliniyor.
- 0015 RPC yetkileri: `anon`/`public` kapalı; `follow_team_fixtures` yalnız `service_role`; `match_unfollows` RLS açık ve politikasız.

### Bulgular

#### 1. [orta] Arka plan yenilemesi başarısız olunca yüklü liste tam ekran hata kutusuyla değişir
- **Yer:** `src/hooks/useMatches.ts:38-40`, `:93-94`; `src/app/index.tsx:141-162`
- **Senaryo:**
  - Döngü 2 ile uygulama her öne gelişte listeyi yeniden çeker.
  - Telefon uykudan dönerken radyo henüz hazır değildir; ilk istek "Network request failed" verir.
  - `failure` set edilir. `index.tsx` `error ?` dalını listeden önce değerlendirir.
  - Az önce görünen maç listesi kaybolur, yerine "Bağlantı kurulamadı" kutusu gelir.
  - Aynı durum ağsızken çekip yenilemede ve gece yarısı zamanlayıcısında da olur.
  - e2e ile doğrulandı (`refresh_error_ui.mjs`).
- **Öneri:**
  - Hata kutusunu yalnız elde liste yokken göster (`error && data?.sport !== sport`).
  - Liste varken yenileme başarısızsa listeyi koru ve kısa bir uyarı göster (`FollowErrorNotice` benzeri).
  - Başarılı yüklemede `failure`'ı temizlemeye devam et.
- **Durum:** Düzeltildi. `useMatches` elde liste varken hatayı `refreshError` olarak ayırır (`src/hooks/useMatches.ts:98-103`); `index.tsx:149` listeyi korur ve üstünde "Liste yenilenemedi" bandı gösterir, tam ekran hata yalnız liste yokken. `e2e/refresh_error_ui.mjs` geçiyor ve `npm run e2e`'ye eklendi (uyarı + toparlanınca kalkma da doğrulanır).

#### 2. [orta] AI sekmesi istek sonrası eski `analysis_status` / `preview_status` ile yanlış kart gösterir
- **Yer:** `src/hooks/useAnalysis.ts:94-101`, `src/hooks/usePreview.ts:95-100`
- **Senaryo:** RPC `'generating'` döner ve sunucuda durum `generating` olur. İstemcideki `match.analysis_status` ise Realtime güncellemesi gelene kadar eski değerinde kalır. Türetilmiş durum bu eski değere bakar:
  - **İlk açılış:** Eski durum `none`'dır. Kullanıcı "Maç verisi bekleniyor … Deneme hakkından düşülmedi" kartını görür. Oysa deneme sayıldı ve üretim sürüyor. Bu dal Döngü 2'de eklendi.
  - **"Tekrar dene":** Eski durum `failed`'dır. Buton anında yine "Analiz üretilemedi" gösterir.
  - **Realtime kopuksa:** Yanlış kart üretim bitene kadar kalır. Güvenlik yoklaması `generating` durumunu işlemez.
  - **Maç önü raporu:** `preview_status` için de aynısı geçerli.
- **Öneri:**
  - Türetmeyi yalnız istekten SONRA gözlenen durum değişikliğine uygula. Örnek: `generating` görülene kadar `none`/`failed` yok sayılsın (`sawGenerating` ref'i).
  - Ya da RPC dönüşünde yerel `match` durumu iyimser olarak `generating` yapılsın.
- **Durum:** Düzeltildi. RPC 'generating' dönünce o anki eski durum + `updated_at` saklanır; satır değişene kadar eski `none`/`failed` "üretim sürüyor" sayılır (`src/hooks/useAnalysis.ts:61`, `:89`; `src/hooks/usePreview.ts:61`, `:91`).

#### 3. [orta] Maç önü raporu kota bekçisi olmadan maç başına ~9 API isteği harcayabilir
- **Yer:** `supabase/functions/generate-preview/index.ts:77-78`, `supabase/migrations/0015_quality.sql:121-123`
- **Senaryo:**
  - 0015 öncesi: ilk 11 yoksa en fazla 4 deneme yapılıyordu (4 istek).
  - Şimdi: "ilk 11 yok" denemesi iade ediliyor. Tek sınır 5 dk'lık kısma.
  - Sonuç: T-45 dk ile başlama arasında maç başına 9 `getLineups` isteği atılabilir.
  - API'nin kadro vermediği alt lig ve kupalar bu üst sınıra ulaşır.
  - Bir cumartesi 10 maç ~90 istek eder. Günlük 100'lük ortak kota NBA rezervini (45) de yer.
- **Ek:** `getLineups` ve (kadro bulununca) `getInjuries` öncesinde `hasQuotaForOptional()` kontrolü yok. Pro kullanıcı açılışları kota rezervini hiç dikkate almadan istek harcar.
- **Öneri:**
  - `getLineups` öncesi `hasQuotaForOptional()` kontrolü ekle. Kota yoksa istek atmadan `notReady` dön.
  - "Veri yok" denemelerine ayrı bir sayaç veya üst sınır koy (ör. maç başına en fazla 4 kadro sorgusu). Ya da kısmayı 10–15 dk'ya çıkar.
- **Durum:** Düzeltildi. `generate-preview` ilk 11 öncesi `primeQuota` (/status, kotaya sayılmaz) + `hasQuotaForOptional()`; sakatlık isteği de kotaya bağlı (`supabase/functions/generate-preview/index.ts:80-99`). `0016_quality3.sql`: maç başına en fazla 4 ilk 11 sorgusu (`preview_lineup_checks`), "veri yok" sonrası 10 dk bekleme; sınır dolunca `not_supported` (`:54`, `:67`).

#### 4. [orta] Ayarlar yüklenemezse varsayılanlar gösterilir ve ilk dokunuş kayıtlı tercihlerin üzerine yazar
- **Yer:** `src/app/settings.tsx:33-38`, `:40-51`; `src/lib/data/supabaseSource.ts:231-232`
- **Senaryo:**
  - `getNotificationPrefs` ağ hatası verir, ya da oturum açılamaz ve `DEFAULT_PREFS` döner.
  - Ekran tüm türleri açık gösterir.
  - Kullanıcı yalnız "Maç Başladı"yı kapatır. `setNotificationPrefs(next)` 5 kolonun hepsini yazar.
  - Daha önce kapattığı Devre Arası, Baskı vb. sessizce yeniden açılır. İstemediği bildirimler gelmeye başlar.
- **Ek:** Kaydetme hatası ham İngilizce metinle gösterilir (`:50`, "Failed to fetch"). `friendlyError` kullanılmıyor.
- **Öneri:**
  - Yükleme hatasında anahtarları devre dışı bırak. "Ayarlar yüklenemedi" metni ve yeniden deneme butonu göster.
  - Varsayılan değerlerle kaydetme.
  - Hata metnini `friendlyError` ile göster.
- **Durum:** Düzeltildi. Yükleme hatasında anahtarlar kilitli + "Ayarlar yüklenemedi" ve "Tekrar dene" (`src/app/settings.tsx:38-49`, `:69`, `:78-91`); oturum yoksa `getNotificationPrefs` artık hata verir (varsayılan dönmez). Kayıt hatası `friendlyError` ile (`:64`). Yeni e2e: `e2e/settings_error_ui.mjs` (`?mockFail=prefs`).

#### 5. [düşük] Liste yeniden yüklemesi `updated_at` karşılaştırmadan haritayı tümüyle değiştirir
- **Yer:** `src/hooks/useMatches.ts:36`
- **Senaryo:**
  - Öne gelme yenilemesi sürerken Realtime daha yeni bir skor satırı iletir.
  - Geç dönen `listMatches` sonucu haritayı tümüyle değiştirir ve yeni skoru eskisiyle ezer.
  - Ücretsiz planda listede bir sonraki senkrona kadar (~30 dk) eski skor kalır.
  - `useMatch` bu yarışa karşı korunuyor; `useMatches` korunmuyor.
- **Öneri:** `setData` içinde önceki haritayla `useMatch.merge` mantığıyla birleştir: `updated_at` daha yeni olan kalsın.
- **Durum:** Düzeltildi. `useMatch.merge` → dışa açık `mergeMatch`; liste yüklemesi ve Realtime güncellemesi `updated_at` ile birleşir (`src/hooks/useMatches.ts:40`, `:91`).

#### 6. [düşük] NBA satırında ekran okuyucu çeyreği "dakika" olarak okur
- **Yer:** `src/lib/status.ts:40`, `src/components/MatchRow.tsx:33-38`
- **Senaryo:** NBA'de `elapsed_minute` çeyrek numarasıdır (`_shared/nbaApi.ts:95`). Canlı NBA satırının etiketi "Lakers 80, Celtics 75, 3. dakika" olur. Bilgi yanlıştır ve Döngü 1 basketbol terim politikasıyla çelişir.
- **Öneri:** NBA'de `statusSpeech` yerine `status_detail` kullan ("3. çeyrek 04:12"). Ya da `statusSpeech`'e `sport` parametresi ekle.
- **Durum:** Düzeltildi. `statusSpeech(status, minute, sport)`: NBA'de "3. çeyrek" / "uzatma" (`src/lib/status.ts:43`, `src/components/MatchRow.tsx:34`); Deno testi eklendi.

#### 7. [düşük] AI sekmesindeki "Tekrar dene" butonlarında erişilebilirlik rolü yok
- **Yer:** `src/app/match/[id].tsx:171`, `:223`, `:254`
- **Senaryo:** Döngü 2'de eklenen "Tekrar kontrol et" butonlarında `accessibilityRole="button"` var (`:151`, `:204`). Analiz, maç önü ve devre arası hata kartlarındaki "Tekrar dene" `Pressable`'larında yok. Ekran okuyucu bunları düz metin olarak okur.
- **Öneri:** Üç butona da `accessibilityRole="button"` ekle.
- **Durum:** Düzeltildi. Üç "Tekrar dene" butonuna `accessibilityRole="button"` (`src/app/match/[id].tsx:189`, `:241`, `:272`).

#### 8. [düşük] Ayarlardan takım takibini bırakma hatası görünmez
- **Yer:** `src/app/settings.tsx:206`
- **Senaryo:**
  - `toggleTeam(t).catch(() => {})` hatayı yutar.
  - `followError` yalnız liste ve maç ekranındaki `FollowErrorNotice` ile gösterilir. Ayarlar ekranında bu bileşen yok.
  - Ağsızken "bırak" dokunuşu hiçbir şey yapmaz.
  - Kullanıcı 4 sn içinde geri dönerse uyarıyı yanlış ekranda görür.
- **Öneri:** Ayarlar ekranına `<FollowErrorNotice />` ekle.
- **Durum:** Düzeltildi. Ayarlar ekranına `<FollowErrorNotice />` (`src/app/settings.tsx:77`); "Bırak" butonu 44 pt.

#### 9. [düşük] Cihaz saati ileriyse yeni soru hemen "yanıt alınamadı" görünür
- **Yer:** `src/hooks/useAssistant.ts:60-68`
- **Senaryo:**
  - Bayatlık, cihaz saati (`Date.now()`) ile sunucunun `created_at` değeri karşılaştırılarak ölçülür.
  - Saati 2 dk'dan fazla ileri olan cihazda yeni soru anında "Yanıt alınamadı; bu soru hakkından düşülmedi" gösterir. Yoklama durur ve giriş açılır.
  - Yeni soru sunucuda `busy` döner, çünkü sunucuya göre soru hâlâ taze.
  - Realtime yanıtı sonradan gelirse ekran düzelir.
- **Öneri:** Bayatlığı yerel gözlem anından ölç: `pending`'in ilk görüldüğü zamanı istemcide sakla. Ya da sunucu saatini referans al (`ask_assistant` dönüşü veya yanıttaki `Date` başlığı).
- **Durum:** Düzeltildi. Bayatlık mesajın istemcide ilk görüldüğü andan ölçülür (`seenAt`, `src/hooks/useAssistant.ts:31`, `:75`).

#### 10. [düşük] Elle bırakılan her maç kalıcı "unfollow" kaydı bırakır; sonradan takım takibi o maçı atlar
- **Yer:** `supabase/migrations/0015_quality.sql:219-224`, `:262-267`
- **Senaryo:**
  - Kullanıcı, takımı takip etmiyorken Galatasaray maçını zil ile takip eder, sonra bırakır. `match_unfollows` satırı yazılır.
  - Ertesi gün Galatasaray'ı ☆ ile takip eder.
  - `toggle_team_follow` bu maçı eklemez; takımın en yakın maçında bildirim gelmez.
  - Oysa kullanıcının son ve açık niyeti takımı takip etmektir.
- **Öneri:** `match_unfollows`'a yalnız `source='team'` satırı silinince yaz. Ya da `toggle_team_follow` takibi başlatırken o takımın `match_unfollows` kayıtlarını temizlesin.
- **Durum:** Düzeltildi (`0016_quality3.sql`). `toggle_follow` yalnız takım kaynaklı satır silinince ya da kullanıcı maçın takımını takip ederken kayıt yazar (`:126`); `toggle_team_follow` takip başlarken o takımın kayıtlarını siler (`:172`); 0015 kuralıyla yazılmış gereksiz kayıtlar temizlenir (`:189`).

#### 11. [düşük] Takipçi sorgusu PostgREST satır sınırında (varsayılan 1000) kesilir
- **Yer:** `supabase/functions/_shared/notify.ts:25`
- **Senaryo:** `match_follows` sorgusu sayfalanmıyor. Derbide 1000'den fazla takipçi olabilir (takım takibiyle otomatik eklenenler dahil). İlk 1000 dışındakilere "Maç başladı" ve devre arası bildirimi gitmez. Hata da log da düşmez.
- **Öneri:** `.range()` ile sayfala. Ya da alıcıları tek bir SQL RPC ile seç (join + tercih filtresi + token).
- **Durum:** Düzeltildi. Takipçiler `.range()` ile 1000'lik sayfalarla okunur, sayfa sayısı ve hatalar loglanır (`supabase/functions/_shared/notify.ts:19-41`).

KRİTİK/YÜKSEK/ORTA SAYISI: 4 (kritik 0, yüksek 0, orta 4)

## Döngü 4

Tarih: 2026-11-18. Kapsam: Döngü 3 düzeltmelerinin regresyon incelemesi (commit edilmemiş diff ve `0016_quality3.sql`; 0016 prod'a uygulanmadı), kota mantığı, tasarım geçişinin arayüz ve erişilebilirlik etkisi.

Yeni bilgi: API-Sports kotaları ürün başına AYRIDIR (futbol 100/gün, NBA 100/gün; prod loglarıyla doğrulandı). Ortak kota varsayan kod bulgu sayıldı.

### Kalite kapıları

| Kapı | Sonuç |
|---|---|
| `npx tsc --noEmit` | Geçti: 0 hata |
| `npx eslint src` | Geçti: 0 hata, 0 uyarı |
| `npm run test:functions` | Geçti: 79 geçti, 0 başarısız |
| `deno check */index.ts` | Geçti: 7/7 fonksiyon |
| `npm run e2e` | Geçti: 11/11 betik, hepsinde "hatalar: yok" |
| `node e2e/narrow_ui.mjs` | Geçti: 360 px'te yatay taşma yok; derin bağlantıdan geri dönüş OK |

Not: büyük yazı tipi web önizlemesinde test edilemez. RN-web px kullanır; tarayıcı metin yakınlaştırması ölçeklemez. Cihazda elle doğrulanmalı.

Regresyon incelemesinde sorun bulunmayanlar:
- 0016 RPC'leri `security definer` ve `set search_path = ''` kullanıyor. Tüm adlar şema nitelikli (`public.…`, `auth.uid()`).
- 0016 yetkileri: `anon`/`public` kapalı, yalnız `authenticated` açık. Tetikleyici fonksiyonu definer değil ve yetkisi kapalı.
- 0016 idempotent: `add column if not exists`, `create or replace`. Temizlik yeniden çalışınca yalnız hiçbir şeyi engellemeyen kayıtları siler.
- 0016 tek seferlik temizlik veri kaybı açısından güvenli. Silinen kayıtları (kullanıcının takip ettiği takıma ait olmayan maçlar) `follow_team_fixtures` ve `toggle_team_follow` zaten okumuyordu. Takım sonradan takip edilirse 0016 bu kayıtları zaten siler.
- `primeQuota`: `/status` günlük kotaya sayılmaz. Sonuç modül değişkeninde, örnek (instance) başına önbelleğe alınır; yalnız değer `null` iken istek atılır.
- `mergeMatch`: eşit `updated_at`'te gelen satır kazanır; eski çekim yalnız eksik alanları tamamlar.
- `notify.ts` sayfalama `order('user_id')` ile kararlı; `in.(…)` sorguları 100'lük parçalarda.
- Ayarlar hata durumu: tercihler okunamazsa varsayılanlarla kayıt yapılmıyor (e2e doğruladı).
- `LiveMinute` "Hareketi azalt" açıkken sabit. NBA `statusSpeech` çeyrek ve uzatmayı doğru okuyor.
- Kontrast: `textDim` surface üstünde 5.08:1, `textMuted` 6.0:1, `accent` ve `danger` en az 5.5:1. Dolu renkler üstünde `onFill` en az 5.9:1. Aktif gün düğmesinde (`liveGlow`, bg üstünde) `textMuted` 4.59:1.

### Bulgular

#### 1. [yüksek] Kota bekçileri ortak kota varsayıyor; iki üründe günde ~65 istek boşa ayrılıyor
- **Yer:**
  - `supabase/functions/_shared/apiFootball.ts:50-57`: `FOOTBALL_QUOTA_RESERVE` = 45, "gece NBA için".
  - `supabase/functions/_shared/nbaApi.ts:25-30`: `NBA_QUOTA_RESERVE` = 5.
  - `supabase/functions/sync-nba/index.ts:6`, `:23-24` (`NBA_BOX_BACKFILL_RESERVE` = 20, "futbol için"), `:137`.
  - `supabase/migrations/0004_quota.sql:1-7`; `GELISTIRMELER.txt` 3.10.
- **Senaryo:**
  - Futbol anahtarı yalnız futbol kotasını (100/gün) tüketir. NBA çağrıları bu sayacı düşürmez.
  - Futbolda kalan kota 45'e inince isteğe bağlı detay, maç önü ilk 11'i ve sakatlık çekimleri durur. Futbolun ~45 isteği hiç kullanılmaz.
  - NBA geri doldurması kalan 25'in altında durur ("futbol için pay"). NBA'nin ~20 isteği de boşa gider.
  - Sonuç: kota varken biten maç detayları ve maç önü raporu "kota rezervi korunuyor" diye ertelenir.
- **Öneri:**
  - `FOOTBALL_QUOTA_RESERVE` varsayılanını futbolun kendi akşam ihtiyacına göre düşür (ör. 10–15). Bu, gün sonu durum düzeltmesi ve MS detayı için yeterli.
  - `NBA_BOX_BACKFILL_RESERVE` varsayılanını küçült (ör. 5) ya da kaldır.
  - "Ortak kota" yorumlarını düzelt: `apiFootball.ts:51`, `nbaApi.ts:25`, `sync-nba/index.ts:6,23,137,197`, `nbaBox.ts:33`, `0004_quota.sql:1-7` ve GELISTIRMELER 3.10.
  - Cron sıklıkları ayrı bütçeyle yeniden hesaplanabilir.
- **Durum:** Düzeltildi (F12a ile birlikte). Yeni saf modül `supabase/functions/_shared/quota.ts:45` (`createQuotaGuard`): her ürün kendi bekçisi, çapraz rezerv yok. Varsayılanlar `quota.ts:23` (`DEFAULT_RESERVES`): futbol isteğe bağlı 45 → 6, durum tabanı 10 → 3, NBA 5, NBA geri doldurma 20 → 6. Kullanım: `_shared/apiFootball.ts:56-65`, `_shared/nbaApi.ts:31-34`, `sync-nba/index.ts:25`. "Ortak kota" yorumları düzeltildi (`apiFootball.ts:51`, `nbaApi.ts:9,25`, `sync-nba/index.ts:6,24,138,198`, `nbaBox.ts:33`, GELISTIRMELER 3.10). `0004_quota.sql` uygulanmış olduğu için değiştirilmedi; doğru bilgi `quota.ts` başlığında ve GELISTIRMELER 3.31'de. Testler: `tests/quota.test.ts` (9). Cron sıklıkları F12b'ye bırakıldı.

#### 2. [orta] Kota bekçisi devreye girince maçın 4 ilk 11 sorgu hakkından biri yanar; kullanıcı yanlış mesaj görür
- **Yer:** `supabase/functions/generate-preview/index.ts:80-83`; `supabase/migrations/0016_quality3.sql:54-56`, `:61-67`.
- **Senaryo:**
  - RPC talebi sahiplenirken `preview_lineup_checks`'i artırır.
  - Kalan kota rezervin altındaysa (bulgu 1'e göre ≤45) `generate-preview`, `getLineups` çağırmadan `notReady` döner. Deneme iade edilir, sayaç iade edilmez.
  - Kullanıcı 10 dk arayla 4 kez denerse sayaç dolar. Kota yüzünden hiç sorgu atılmamış olsa bile maç kalıcı olarak `not_supported` olur ("bu maç için maç önü analizi üretilmedi").
  - Ara denemelerde istemci "İlk 11 henüz açıklanmadı" der; gerçek neden kotadır.
- **Öneri:**
  - Kota yolunda sayacı da iade et: `preview_lineup_checks = greatest(0, preview_lineup_checks - 1)`. Bunun için kota yoluna ayrı bir `notReady` varyantı yaz.
  - İsteğe bağlı: bir neden alanı yaz; istemci "Veri kotası doldu, daha sonra tekrar dene" desin.
- **Durum:** Düzeltildi. Kota yolunda `notReady(…, refundCheck=true)` ilk 11 sorgu hakkını da iade eder (`preview_lineup_checks - 1`; `supabase/functions/generate-preview/index.ts:56`, `:93`). Kolon ayrı sorguyla okunur: 0016 kurulmamışsa yalnız iade atlanır. Neden alanı (isteğe bağlı) yapılmadı: kolon gerektirir; bulgu 1 ve 7 sonrası kota yolu nadir.

#### 3. [orta] Spor değiştirirken geç dönen eski istek yeni sporun listesini gizler; ekran sonsuz yüklenir
- **Yer:** `src/hooks/useMatches.ts:34-46`, `:97-103`.
- **Senaryo:**
  - `load` kapanışı `sport`'u yakalar ve sonucu seçili spor değişmiş olsa da `setData({ sport: <eski>, … })` ile yazar.
  - Yavaş ağda Futbol isteği sürerken NBA'ye geçilir. NBA listesi önce, Futbol listesi sonra döner.
  - `data.sport` `'football'` olur. NBA için `hasData=false`, `failed=null`, yani `loading=true`.
  - Uygulama yeniden öne gelene kadar NBA sekmesi dönen çark gösterir.
  - Eski sporun başarılı yanıtı `setFailure(null)` ile yeni sporun hata kutusunu da siler.
- **Öneri:**
  - `sportRef` ya da istek kimliği tut. Yanıt geldiğinde `sport !== sportRef.current` ise `setData` ve `setFailure` çağırma.
  - `setFailure(null)` yalnız `failure?.sport === sport` ise yapılsın.
- **Durum:** Düzeltildi. `sportRef` ile yanıt geldiğinde spor değişmişse `setData`/`setFailure` çağrılmaz; başarı yalnız aynı sporun hatasını temizler (`src/hooks/useMatches.ts:35-53`).

#### 4. [orta] Asistan: takılı kalmış eski soru her ekran açılışında girişi 2 dk kilitler (Döngü 3 `seenAt` regresyonu)
- **Yer:** `src/hooks/useAssistant.ts:31-34`, `:46`, `:72-80`; `src/components/analysis/AssistantChat.tsx:25`.
- **Senaryo:**
  - Saatler önce sorulmuş bir soru sunucuda `pending` kalmış.
  - Ekran açılınca `stamp` ona `seenAt = Date.now()` verir. Soru 2 dk (`STALE_PENDING_MS`) boyunca "bakılıyor" görünür.
  - `pending=true` olduğu için giriş ve çipler kilitlidir; 4 sn'de bir yoklama yapılır.
  - `seenAt` bileşen durumunda tutulur. Ekrandan çıkıp dönünce süre baştan başlar.
  - Döngü 3'ten önce `created_at` kullanıldığı için bu soru anında "başarısız" görünüyordu.
- **Öneri:** İlk yüklemede `now - created_at` makul saat kaymasından (ör. 10 dk) büyükse `seenAt = created_at` kullan; değilse `now`. Saati ileri cihaz sorunu çözülmüş kalır, gerçekten eski sorular hemen kapanır.
- **Durum:** Düzeltildi. `firstSeen`: `created_at` 10 dk'dan (saat kayması payı) eskiyse ilk görülme = `created_at`, değilse yerel "şimdi" (`src/hooks/useAssistant.ts:31-46`, `:59`).

#### 5. [orta] Maç satırındaki zil iOS VoiceOver'da erişilemez; etiket hangi maç olduğunu söylemiyor
- **Yer:** `src/components/MatchRow.tsx:20-23` (zil), `:50-57` (satır).
- **Senaryo:**
  - Satır `Pressable`'ı varsayılan olarak `accessible=true` ve kendi `accessibilityLabel`'ına sahip.
  - iOS bunu tek erişilebilirlik öğesi yapar. İçteki zil düğmesine VoiceOver ile odaklanılamaz; ekran okuyucu kullanıcısı listeden maç takip edemez.
  - Android ve web'de zil erişilebilir. Ancak tüm ziller aynı "Maçı takip et" etiketini taşır; hangi maç olduğu anlaşılmaz.
- **Öneri:**
  - Satıra `accessibilityActions` ile "Takip et / Takibi bırak" eylemi ekle ve `onAccessibilityAction` ile `toggle` çağır.
  - Ya da satır içeriğini ayrı bir Pressable'a al, zili onun kardeşi yap.
  - Zil etiketine takım adlarını ekle: "Galatasaray - Fenerbahçe maçını takip et".
- **Durum:** Düzeltildi. Satıra `accessibilityActions` "Takip et / Takibi bırak" + `onAccessibilityAction` (`src/components/MatchRow.tsx:63-70`); zil etiketi takım adlarını söyler: "Ev - Deplasman maçını takip et" (`:21`). `e2e/ht_ui.mjs` seçicisi güncellendi.

#### 6. [düşük] Maç önü: sayaç 4'teyken üretim çökerse kullanıcı başlama saatine kadar "üretilemedi" görür
- **Yer:** `supabase/migrations/0016_quality3.sql:54`, `:67`, `:80-84`.
- **Senaryo:**
  - 4. talepte işçi zaman aşımına uğrar ya da çöker. `preview_status='generating'` ve `preview_lineup_checks=4` kalır.
  - Satır 54 `generating`'i sınırdan muaf tutar; `update` ise `preview_lineup_checks < 4` koşuluna takılır.
  - Yeniden seçimde durum bayat `generating` olduğu için `'failed'` döner. Her "Tekrar dene" aynı hatayı verir; `not_supported` beklenirdi.
- **Öneri:** Satır 84'ten önce `if v_checks >= 4 then return 'not_supported'; end if;` ekle.
- **Durum:** Düzeltildi (0016 yerinde düzenlendi). Son seçimde sayaç da okunur; `v_checks >= 4` ise `'not_supported'` (`supabase/migrations/0016_quality3.sql:83-89`).

#### 7. [düşük] `primeQuota` önbelleği UTC gece yarısı kota sıfırlamasını görmez
- **Yer:** `supabase/functions/_shared/apiFootball.ts:57`, `:70-71`.
- **Senaryo:**
  - Sıcak kalan bir `generate-preview` örneği 23:5x UTC'de `quotaRemaining=40` öğrenir.
  - Gece yarısı kota 100'e döner. Değer `null` olmadığı için `primeQuota` tekrar sormaz.
  - `hasQuotaForOptional()` false kalır ve `getLineups` hiç çağrılmaz; değer de hiç tazelenmez.
  - Örnek geri dönüştürülene kadar her maç önü talebi reddedilir. Bulgu 2 nedeniyle her talep sayacı da yakar.
- **Öneri:** Kota değeriyle birlikte zaman damgası sakla. Değer önceki UTC gününe aitse ya da 10 dk'dan eskiyse `primeQuota` yeniden sorsun.
- **Durum:** Düzeltildi. Değer öğrenildiği anla saklanır; önceki UTC gününe aitse geçersiz, 10 dk'dan eskiyse `primeQuota` yeniden sorar (`_shared/quota.ts:14`, `:45-63`; `_shared/apiFootball.ts:73`). Testler: `tests/quota.test.ts` (gece yarısı, TTL).

#### 8. [düşük] "Bayat durum" sezgisi `updated_at`'e dayanıyor; AI durum değişiklikleri `updated_at`'i değiştirmez
- **Yer:** `src/hooks/usePreview.ts:89-91`, `:100-109`; `src/hooks/useAnalysis.ts:88-89`, `:98-106`; `supabase/migrations/0013_lineups_freshness.sql:22`, `:31-35`.
- **Senaryo:**
  - `none → generating → none` (ilk 11 yok ya da kota) veya `failed → generating → failed` gidiş-dönüşü hızlı olur.
  - `updated_at` değişmediği için durum saklanan bayat değere yeniden eşit olur. Ekran "üretiliyor" gösterir; doğru kart 10 sn'lik yoklamayla gelir.
  - Yoklama `getMatch` hatasını yakalamaz. Çevrimdışıyken 10 sn'de bir işlenmemiş promise reddi oluşur.
- **Öneri:**
  - Durum bayat değerden bir kez farklı görülünce `stale` işaretini temizle; `updated_at`'e gerek kalmaz.
  - Yoklama gövdesini `try/catch` ile sar.
- **Durum:** Düzeltildi. Bayat işaret, durum saklanan değerden bir kez farklı görülünce bırakılır; `updated_at` kullanılmaz (`src/hooks/usePreview.ts:93`, `src/hooks/useAnalysis.ts:91`). Yoklama gövdesi `try/catch` içinde; Realtime yolundaki `loadPayload` reddi yakalanır.

#### 9. [düşük] Switch kapalı izi yetersiz kontrastta; kilitli durumda neredeyse görünmez
- **Yer:** `src/app/settings.tsx:112`, `:117`; `src/theme.ts:6`.
- **Senaryo:**
  - Kapalı iz `borderStrong` (#3A4656), surface (#121821) üstünde 1.86:1. WCAG 1.4.11 en az 3:1 ister.
  - Kilitli durumda `opacity: 0.4` ile iz 1.23:1'e düşer; yalnız açık renkli başparmak görünür.
- **Öneri:** Kapalı iz için en az 3:1 bir ton kullan (ör. #5A6678, ≈3.2:1). Kilitli durumda opaklık yerine `disabled` ve açıklama metni yeterli.
- **Durum:** Düzeltildi. Yeni token `colors.trackOff` #5E6B7E (surface üstünde 3.29:1; `src/theme.ts:7`), Switch'te kullanılıyor (`src/app/settings.tsx:114-116`). Kilitli opaklık kaldırıldı; ayarlar okunamazsa bildirim kartı hiç çizilmez (tasarım B-3, `settings.tsx:93`).

#### 10. [düşük] Bazı dokunma alanları hâlâ 44 pt altında
- **Yer:** `src/components/analysis/AssistantChat.tsx:149` (öneri çipi `minHeight: 36`, `hitSlop` yok); `src/components/SegmentedTabs.tsx:47` (sekme `minHeight: 40`, `hitSlop` yok).
- **Senaryo:**
  - Tasarım geçişi 44 pt hedefliyor. `index.tsx` çipleri (40 + hitSlop 4) ve takım yıldızı (32 + hitSlop 6) hedefi karşılıyor.
  - Asistan çipleri ve maç sekmeleri karşılamıyor. Çipler alt alta sarıldığı için yanlış çipe dokunma riski var.
- **Öneri:** `minHeight: hit` kullan ya da dikey `hitSlop` ekle.
- **Durum:** Düzeltildi. Asistan çipi `minHeight: hit` (`src/components/analysis/AssistantChat.tsx:149`); sekme 40 pt + dikey `hitSlop` 2 = 44 pt (`src/components/SegmentedTabs.tsx:26`, `:40-41`).

#### 11. [düşük] Bildirim tercihleri bir parçada okunamazsa sonraki kullanıcıların "kapalı" tercihi yok sayılır
- **Yer:** `supabase/functions/_shared/notify.ts:60-66`.
- **Senaryo:**
  - Parçalı okumada bir parça hata verirse döngü `break` ile biter.
  - Sonraki parçalardaki, bildirimi kapatmış kullanıcılar da bildirim alır.
  - Eski tek sorguda da hata "tümü açık" sayılıyordu; parçalama bunu kısmi ve daha az görünür yaptı.
- **Öneri:** `break` yerine `continue` kullan. Okunamayan parçanın kullanıcılarını bu bildirimden çıkar (şüphede gönderme) ya da hatada bir kez yeniden dene.
- **Durum:** Düzeltildi. Parça hatasında bir kez yeniden okunur; yine okunamazsa o parçanın kullanıcıları bu bildirimden çıkarılır (şüphede gönderme) ve döngü sürer. Tablo/kolon yoksa eski davranış (herkes açık) korunur (`supabase/functions/_shared/notify.ts:18-20`, `:62-80`).

#### 12. [düşük] `toggle_follow` çift dokunuşta benzersizlik hatası verir
- **Yer:** `supabase/migrations/0016_quality3.sql:125-141`.
- **Senaryo:**
  - Aynı maça hızlı iki dokunuş iki RPC'yi eşzamanlı çalıştırır. İkisi de silinecek satır bulamaz ve ikisi de `insert` yapar.
  - İkincisi `duplicate key` hatası alır; istemci "takip güncellenemedi" uyarısı gösterir.
  - Sorun önceden de vardı. 0016 bu fonksiyonu zaten yeniden yazdığı için düzeltmek kolay.
- **Öneri:** `insert … on conflict (user_id, fixture_id) do nothing;` kullan.
- **Durum:** Düzeltildi (0016 yerinde düzenlendi). `insert … on conflict (user_id, fixture_id) do nothing` (`supabase/migrations/0016_quality3.sql:147-149`).

KRİTİK/YÜKSEK/ORTA SAYISI: 5 (kritik 0, yüksek 1, orta 4)

## Döngü 5

Tarih: 2026-11-18. Kapsam: Döngü 4 düzeltmelerinin regresyon incelemesi (commit edilmemiş diff, GELISTIRMELER 3.31). İncelenenler: `_shared/quota.ts` ve bağlantıları, `0016_quality3.sql` (hâlâ prod'a uygulanmadı), istemci durumları, erişilebilirlik, 360 px ve büyük yazı, Türkçe metin, belgelerde "ortak kota" kalıntısı.

### Kalite kapıları

| Kapı | Sonuç |
|---|---|
| `npx tsc --noEmit` | Geçti: 0 hata |
| `npx eslint src` | Geçti: 0 hata, 0 uyarı |
| `npm run test:functions` | Geçti: 94 geçti, 0 başarısız (6'sı yeni: `tests/quota_edge.test.ts`) |
| `deno check */index.ts` | Geçti: 7/7 fonksiyon |
| `npm run e2e` | Geçti: 11/11 betik, hepsinde "hatalar: yok" |
| `node e2e/narrow_ui.mjs` | Geçti: 360 px'te yatay taşma yok; derin bağlantıdan geri dönüş OK |
| `node e2e/largefont_ui.mjs` (yeni) | Bulgu: 360 px ve yazı ×1,24 / ×1,3 benzetiminde tek satırlık metinler kırpılıyor (bulgu 3–5) |

Yeni testler:
- `supabase/functions/tests/quota_edge.test.ts`: kalan tam rezervde, `needed=0`, TTL sınırı, NaN/Infinity, 23:59:59.999 → 00:00 sınırı ve gece yarısını geçen geç yanıt (bulgu 2; mevcut davranışı belgeler).
- `e2e/largefont_ui.mjs`: RN-web'de fontScale yok. Görünür metinlerin `font-size`'ı `FONT_SCALE` (varsayılan 1,3) ile çarpılır, sonra `numberOfLines=1` metinlerde `scrollWidth > clientWidth` aranır. Ekran görüntüsü: `e2e/shots/lf1-mac-buyukyazi.png`.

Regresyon incelemesinde sorun bulunmayanlar:
- Kota matematiği: `allows` = `kalan − needed ≥ rezerv`. Kalan tam rezervdeyse ret, rezerv+1'de son isteğe izin. Bilinmiyorsa ya da önceki UTC gününe aitse izin. NBA geri doldurma `hasNbaQuota(1 + 6)` ile en az 12 kalanda çalışır. Testlerle doğrulandı.
- Futbol ve NBA bekçileri ayrı modül örnekleri. Çapraz rezerv yok. Başlık yoksa değer ezilmiyor.
- 0016 `request_match_preview`:
  - `checks ≥ 4` iken `generating` dışındaki her durumda `not_supported` döner.
  - Taze `generating`, `update` koşulu (`preview_lineup_checks < 4`) tutmasa da yeniden okumada `generating` döner.
  - Bayat `generating` ile dolu sayaç `not_supported` döner. Sonsuz `failed` yok.
- 0016 `toggle_follow`: `on conflict (user_id, fixture_id) do nothing`, 0006'daki birincil anahtarla eşleşiyor. `match_unfollows` eklemesi de `on conflict do nothing`.
- `generate-preview` kota yolu iadesi: `preview_attempts` ve `preview_lineup_checks` birer azalır. 0016 kurulmamışsa yalnız sayaç iadesi atlanır.
- Kicker metinleri: `ui.tsx`'te `textTransform` yok. Tüm `kicker=` dizeleri kaynakta büyük harfle yazılmış ve "İ" doğru ("İLK 11 & DİZİLİŞ", "KİLİT EŞLEŞME", "TEKNİK DİREKTÖR & KULÜBE"). `LineupTab` "YEDEKLER" de doğru. Kodda başka `textTransform` kalmadı.
- `useMatches` `sportRef`: spor değişince geç dönen eski liste ve hata yok sayılıyor. `useAssistant` `firstSeen`: 10 dk'dan eski `pending` ilk açılışta bayat sayılıyor.
- `notify.ts`: parça hatasında bir kez yeniden deneme, sonra o parça atlanır. Tablo yoksa herkes açık sayılır.
- `SegmentedTabs` 40 pt ve hitSlop ile 44 pt. Saha orta dairesi 48 px.

### Bulgular

#### 1. [orta] Devre arası kuyruğu kota rezervini aynı döngüde birden çok kez harcayabilir
- **Yer:** `supabase/functions/sync-matches/index.ts:125-133`; işçi: `supabase/functions/generate-halftime/index.ts:49` (bekçisiz `apiGet`).
- **Senaryo:**
  - Kalan 8 iken 4 maç aynı anda devre arasına girer.
  - `hasQuotaForOptional()` her turda `8 − 1 ≥ 6` sonucuyla izin verir. Kuyruğa alınan işler henüz istek atmamıştır.
  - 4 iş kuyruğa girer, işçiler 4 istek atar ve kalan 4'e düşer.
  - Futbolun günlük sabit işleri için ayrılan 6'lık rezerv yenmiş olur. Aynı saatte başlayan maçlar (cumartesi, Avrupa akşamları) bu durumu olası kılar.
- **Öneri:** `hasQuotaForOptional(needed)` dışa açılmalı ve döngüde `hasQuotaForOptional(halftimeQueued + 1)` kullanılmalı. Bir başka seçenek, işçide de `primeQuota` + `hasQuotaForOptional()` kontrolüdür.
- **Durum (Döngü 5, geliştirici):** Düzeltildi. `sync-matches/index.ts:128` `hasQuotaForOptional(halftimeQueued + 1)`; `_shared/apiFootball.ts:59` `needed` parametresi. Test: `quota_edge.test.ts` (kalan 8 → 2 iş).

#### 2. [düşük] Kota değeri yanıtın geldiği anla damgalanıyor; gece yarısını geçen yanıt ve boş başlık yanlış değer yazar
- **Yer:** `supabase/functions/_shared/apiFootball.ts:87-89`, `supabase/functions/_shared/nbaApi.ts:40-42`, `supabase/functions/_shared/quota.ts:52-56`.
- **Senaryo:**
  - Gece yarısı: istek 23:59:58Z'de gider, yanıt 00:00:02Z'de gelir. Başlıktaki dünkü kalan (ör. 2), `set(2)` ile "bugün" diye damgalanır.
  - Yeni gün kotası 100 olsa da bekçi, bir sonraki başlığa kadar isteğe bağlı çekimi reddeder. `generate-preview` 10 dk boyunca `/status` sormaz. Test: `tests/quota_edge.test.ts` son vaka.
  - Boş başlık: başlık var ama boşsa `Number('') = 0` olur. `has()` true döndüğü için `set(0)` çağrılır ve tüm isteğe bağlı çekimler durur.
- **Öneri:** `const sentAt = Date.now()` fetch'ten önce alınmalı, sonra `quota.set(rem, sentAt)` çağrılmalı. Başlık `raw?.trim()` ile boşsa yok sayılmalı.
- **Durum (Döngü 5, geliştirici):** Düzeltildi. `_shared/quota.ts:74` `remainingFromHeader` (boş/geçersiz → null); `apiFootball.ts:79,93` ve `nbaApi.ts:44` `quota.set(rem, sentAt)`. Test: `quota_edge.test.ts` iki yeni vaka.

#### 3. [orta] Büyük yazıda maç sekmesi "✦ AI Tak…" diye kırpılıyor
- **Yer:** `src/components/SegmentedTabs.tsx:29-32` (`numberOfLines={1}`; `maxFontSizeMultiplier` ve küçülme yok).
- **Senaryo:**
  - 360 px'te sekme genişliği ~80 px. Yazı ×1,24'te (iOS "xxLarge"; erişilebilirlik boyutlarının altında) "✦ AI Taktik" kırpılıyor (`largefont_ui.mjs`, `lf1-mac-buyukyazi.png`).
  - "✦" sekme adının içinde. Ekran okuyucu simgeyi okur ama "Pro" bilgisini vermez.
- **Öneri:** `adjustsFontSizeToFit` ve `minimumFontScale={0.8}` ya da `numberOfLines={2}` kullanılmalı. Pro sekmeye `accessibilityLabel={`${it.label}, Pro`}` verilmeli.
- **Durum (Döngü 5, geliştirici):** Düzeltildi. `SegmentedTabs.tsx:24` etiket "AI Taktik, Pro", `:32` `numberOfLines={2}` + ortalı. `largefont_ui.mjs` ×1,3'te kırpılma yok ve etiketi doğrular.

#### 4. [orta] Skor başlığında takım adı büyük yazıda kelime ortasından bölünüyor
- **Yer:** `src/app/match/[id].tsx:351-373` (`teamNameSize` yazı ölçeğini hesaba katmıyor).
- **Senaryo:**
  - Yazı ×1,3'te "Boğaziçi SK", "Boğazi / çi SK" diye bölünüyor (`lf1-mac-buyukyazi.png`).
  - Native'de `adjustsFontSizeToFit` en fazla %80'e küçültür. ×1,5 ve üstünde aynı bölünme beklenir.
- **Öneri:** Boyut `useWindowDimensions().fontScale` ile bölünmeli ya da `maxFontSizeMultiplier={1.2}` verilmeli. Web'de `wordBreak: 'keep-all'` kullanılmalı.
- **Durum (Döngü 5, geliştirici):** Düzeltildi. Skor başlığı adı yazı ölçeğiyle büyümez (`[id].tsx:365` `TEAM_NAME_MAX_SCALE = 1`, `:390` `maxFontScale`). `lf1-mac-buyukyazi`: "Boğaziçi / SK" kelime sınırında.

#### 5. [düşük] Büyük yazıda olay satırlarında oyuncu adı kayboluyor
- **Yer:** `src/components/match/Timeline.tsx:84-89` (`numberOfLines={1}`); ayrıca `src/app/index.tsx:56`.
- **Senaryo:**
  - ×1,24'te "Çıkan: Tolga Sezer", "Çıkan: Hakan Çelik" ve "Penaltı incelemesi" kırpılıyor. ×1,3'te "Asist: Emre Coşar" da kırpılıyor.
  - Liste başlığında "18 Kasım Çar" da kırpılıyor.
  - Kırpılan kısım bilginin kendisi: oyuncu adı.
- **Öneri:** `numberOfLines={2}` kullanılmalı.
- **Durum (Döngü 5, geliştirici):** Düzeltildi. `Timeline.tsx:99,102` ve `index.tsx:57` `numberOfLines={2}`; liste takım adları ×1,2 sınırlı (`MatchRow.tsx`). `largefont_ui.mjs` artık hata verir ve `npm run e2e` zincirinde.

#### 6. [orta] Saha dizilişinde oyuncu işaretleri ekran okuyucuda parça parça okunuyor
- **Yer:** `src/components/match/LineupTab.tsx:73-91` (`Marker`), `:211` (saha).
- **Senaryo:**
  - VoiceOver ve TalkBack her oyuncu için "1", "6.3", "Demir" diye ayrı öğeler okur. Hangi puanın kime ait olduğu ve puan renginin anlamı kaybolur.
  - Sahadaki `accessibilityLabel="Saha dizilişi"`, `accessible` olmadan native'de etkisizdir.
- **Öneri:** `Marker`'a `accessible` ve "Demir, 1 numara, puan 6.3" biçiminde `accessibilityLabel` verilmeli.
- **Durum (Döngü 5, geliştirici):** Düzeltildi. `LineupTab.tsx:75` `markerLabel`, `:86` `accessible` + "Demir, 1 numara, puan 6.3" (numara yoksa mevki: "kaleci"…). Saha etiketi e2e için kaldı.

#### 7. [düşük] Maç satırı takip durumunu söylemiyor; erişilebilirlik eylemi sonrası geri bildirim yok
- **Yer:** `src/components/MatchRow.tsx:61-63`, `:53-55`.
- **Senaryo:**
  - VoiceOver satırı "Ev 1, Dep 0, 58. dakika" diye okur. Takip durumu yalnız eylem menüsündeki "Takibi bırak" etiketinden anlaşılır.
  - Eylem sonrası duyuru yapılmaz. Hata yalnız `FollowErrorNotice` ile görünür.
- **Öneri:** Etikete takip ediliyorsa ", takip ediliyor" eklenmeli. Başarıda `AccessibilityInfo.announceForAccessibility('Maç takip ediliyor')` / `'Takip bırakıldı'` çağrılmalı.
- **Durum (Döngü 5, geliştirici):** Düzeltildi. `MatchRow.tsx:66` etiket sonuna ", takip ediliyor"; başarıda `announceForAccessibility` (`:57`).

#### 8. [düşük] Ham İngilizce hata metni hâlâ dört yerde ekrana yazılıyor
- **Yer:** `src/hooks/usePreview.ts:78-79`, `src/hooks/useAnalysis.ts:75-76`, `src/hooks/useHalftime.ts:58-59`, `src/app/settings.tsx:191`.
- **Senaryo:** Ağ yokken "Maç önü analizi alınamadı: TypeError: Failed to fetch" ya da Postgrest mesajı görünür. Döngü 4'teki `friendlyError` geçişi bu dört yeri atlamış.
- **Öneri:** Bu yerlerde `friendlyError(e, '… alınamadı. Tekrar dene.')` kullanılmalı.
- **Durum (Döngü 5, geliştirici):** Düzeltildi. `usePreview.ts:80`, `useAnalysis.ts:76`, `useHalftime.ts:60`, `settings.tsx:193` `friendlyError`.

#### 9. [düşük] Kota yüzünden ertelenen maç önü raporu "İlk 11 henüz açıklanmadı" diyor
- **Yer:** `src/app/match/[id].tsx:215-225`; neden: `supabase/functions/generate-preview/index.ts:92-93`.
- **Senaryo:**
  - Kota rezervi korunurken ilk 11 açıklanmış olsa da kullanıcı "İlk 11 henüz açıklanmadı … Birkaç dakika sonra tekrar dene" görür.
  - Bu arada RPC 10 dk boyunca `not_ready` döner. "Birkaç dakika" içindeki denemeler sonuçsuz kalır.
- **Öneri:** Metin nedenden bağımsız olmalı ve süreyi doğru vermeli: "Maç önü analizi şu an hazırlanamıyor. ~10 dk sonra tekrar dene."
- **Durum (Döngü 5, geliştirici):** Düzeltildi. `[id].tsx:233` "Maç önü analizi şu an hazırlanamıyor" + "~10 dk sonra tekrar dene".

#### 10. [düşük] Belgelerde kota paylaşımı hâlâ çözülmemiş soru olarak duruyor
- **Yer:** `docs/rakip-arastirmasi.md:263` ("Kota gerçekten ortak mı? Önemli belirsizlik … Doğrulanamadı") ve `:304` ("ortak mı ürün başına mı olduğu belirlenmeli").
- **Senaryo:**
  - Kodda ortak kota iddia eden yorum kalmadı.
  - `supabase/migrations/0004_quota.sql:1-2` uygulanmış migration olduğu için bilerek bırakılmış; `quota.ts:7`'de not var.
  - Rakip araştırması ise soruyu hâlâ açık gösteriyor.
- **Öneri:** İki satıra "Çözüldü (2026-11-17 prod logu): kotalar ürün başına ayrı" notu eklenmeli.
- **Durum (Döngü 5, geliştirici):** Düzeltildi. `docs/rakip-arastirmasi.md` iki satıra "Çözüldü" notu.

#### 11. [düşük] Türkçe metin: "İLK 5 VS BENCH" ve yerel ayarsız büyük harf
- **Yer:** `src/components/nba/NbaAnalysisCards.tsx:114`; `src/components/preview/PreviewCards.tsx:135`.
- **Senaryo:**
  - Kicker'da İngilizce "BENCH" kalmış; başka yerlerde "yedek" deniyor.
  - `label.toUpperCase()` yerel ayarsız. Bugünkü etiketlerde "i" yok, ama ileride eklenecek "i" "I" olur.
  - Aynı rozet satır 169'da küçük harfle gösteriliyor.
- **Öneri:** "İLK 5 VS YEDEKLER" yazılmalı. Rozette `toLocaleUpperCase('tr-TR')` kullanılmalı ya da iki yerde de küçük harf bırakılmalı.
- **Durum (Döngü 5, geliştirici):** Düzeltildi. `NbaAnalysisCards.tsx:114` "İLK 5 VS YEDEKLER"; `PreviewCards.tsx:135` `toLocaleUpperCase('tr-TR')`.

KRİTİK/YÜKSEK/ORTA SAYISI: 4 (kritik 0, yüksek 0, orta 4)


## Döngü 6

Tarih: 2026-11-18. Kapsam: Döngü 5'te eklenen F3/F4 büyüme özelliği (GELISTIRMELER 3.32): `0017_growth_invites.sql`, `src/lib/share.ts`, `src/lib/growth.ts`, `useInvite`, `ShareButton`, `InviteCard`, ayarlar / `_layout` / maç ekranı bağlantıları, `legal.ts` metni, önizleme anahtarları (`?dl=0`, `?invite=0`, `?mockFail=invite`) ve Döngü 5 düzeltmelerinin regresyonu. Öncelik: 0017'nin güvenliği ve doğruluğu.

### Kalite kapıları

| Kapı | Sonuç |
|---|---|
| `npx tsc --noEmit` | Geçti: 0 hata |
| `npx eslint src` | Geçti: 0 hata, 0 uyarı |
| `npm run test:functions` | Geçti: 113 geçti, 0 başarısız |
| `deno check */index.ts` | Geçti: 7/7 fonksiyon |
| `npm run e2e` | Geçti: 13/13 betik (`share_ui.mjs` dahil), hepsinde "hatalar: yok" |
| `node e2e/narrow_ui.mjs` | Geçti: 360 px'te yatay taşma yok; derin bağlantıdan geri dönüş OK |
| `node e2e/growth_largefont_ui.mjs` (yeni) | Geçti: 360 px + yazı ×1,3'te davet kartı taşmıyor; "‹ Maçlar" ile "Paylaş" ayrık |
| 0017 gerçek Postgres testi (yeni, PGlite PG16) | Geçti: 28/28 kontrol. İki kontrol mevcut hatalı davranışı belgeler (bulgu 1 ve 4) |

Yeni testler:
- `supabase/sql-tests/0017_growth_invites.pglite.mjs`: 0017'yi WASM Postgres'te (PGlite) iki kez çalıştırır. `auth.users`, `auth.uid()`, `cron.schedule/unschedule`, `anon` / `authenticated` / `service_role` rolleri ve Supabase varsayılan yetkileri taklit edilir. 0001'deki `profiles` ve tetikleyici aynen kurulur. Prod'a dokunmaz. Çalıştırma: `npm i --no-save @electric-sql/pglite@0.2.17 && node supabase/sql-tests/0017_growth_invites.pglite.mjs`.
- `e2e/growth_largefont_ui.mjs`: davet kartı ve "Paylaş" başlık düğmesi, 360 px + ×1,3 yazı. Ekran görüntüleri: `e2e/shots/c6-davet-buyukyazi-360.png`, `e2e/shots/c6-paylas-buyukyazi-360.png`. `npm run e2e` zincirine eklenmedi (package.json'a dokunulmadı); eklenmesi önerilir.

Gerçek Postgres'te doğrulanan, sorun çıkmayanlar:
- Söz dizimi ve tipler: migration hatasız derleniyor. İkinci çalıştırma da hatasız (idempotent). Kısıtlar `pg_constraint` kontrolüyle tekrar eklenmiyor. Cron işi tek kalıyor (`unschedule ... where exists` + `schedule`).
- Yetkiler: `anon` üç kullanıcı RPC'sini de çağıramıyor (`permission denied`). `authenticated` için `invite_random_code`, `admin_growth_report` ve `admin_invite_leaderboard` kapalı. `user_activity_days` tablosuna doğrudan `select` ve `insert` reddediliyor. `profiles` güncellemesi 0 satır etkiliyor (UPDATE politikası yok): `invited_by`, `invite_code` ve sayaçlar istemciden yazılamıyor.
- Veri sızıntısı yok: kullanıcı `profiles`'ta yalnız kendi satırını görüyor. Başkasının kodunu ya da aktivitesini okuyamıyor. `match_chat` da yalnız kendi satırı (0008), bu yüzden `invited_by` UUID'si başka veriyle eşleştirilemiyor.
- Kurallar:
  - Kendi kodu `self`, ikinci kod `already`, 10 günlük hesap `too_late`, karşılıklı davet `not_allowed` döner.
  - 10 hatalı denemeden sonra doğru kod da `rate_limited` döner.
  - `null` ve 100 000 karakterlik kod `invalid` döner. Küçük harf ve boşluklu kod (`abc 234`) kabul edilir.
  - Kod tekrar çağrıda sabit kalır. `touch_activity` aynı gün ikinci satırı eklemez.
- Kod üretimi: alfabe 31 karakter. İstemci regex'i, SQL CHECK ve `invite_random_code` aynı. Çakışmada `unique_violation` alt işlemde yakalanıp 10 kez yeniden deneniyor (31⁶ ≈ 887 milyon kod). Aynı kullanıcı aynı anda iki kez `get_my_invite` çağırırsa ikinci `update`, `invite_code is null` koşulu yeniden değerlendirildiği için 0 satır günceller ve ilk kodu okur.
- Eşzamanlı kod girme (aynı hesap): `select ... for update` kendi satırını kilitliyor. İkinci istek bekliyor, sonra `already` dönüyor.
- `security definer` fonksiyonların hepsinde `set search_path = ''` var, tüm adlar şemayla nitelenmiş. `get_my_invite`'ın `returns table` sütun adları gövdedeki adlarla çakışmıyor.
- İstemci:
  - Paylaş canlı, devre arası, PST/CANC maçta ve `?dl=0` iken çizilmiyor. NBA uzatması `FT`'ye normalize edildiği için uzatmalı maçta da paylaşım var.
  - `matchLink` sondaki `/`'ı, mevcut sorguyu ve `#`'ı koruyor. Eski `ref`/`k` atılıyor, değerler `encodeURIComponent` ile kodlanıyor.
  - 0017 yokken kart gizleniyor, bağlantı `k`'sız gidiyor, `touch_activity` sessiz kalıyor.
  - Metinler §8 ile uyumlu ("reklamsız", §8 ana mesaj 3 ile uyumlu).
  - KVKK metninde 120 gün ve davet bilgisi var. Erişilebilirlik etiketleri var.
- Döngü 5 düzeltmeleri (kota `needed`, `remainingFromHeader`, SegmentedTabs 2 satır, büyük yazı, Timeline "Maç başlamadı", InfoStrip): kapılarda ve e2e'de regresyon yok.

### Bulgular

#### 1. [orta] 120 günlük temizlik eski davetlileri "aktif" sayısından düşürüyor; sayaç ve sıralama geriye gidiyor
- **Yer:** `supabase/migrations/0017_growth_invites.sql:105-107` (`get_my_invite` active), `:202` (leaderboard), `:212-216` (cron).
- **Senaryo:**
  - Davetli 2 gün aktif olur ve sayaç "Aktif olan: 1" gösterir.
  - 120 gün sonra cron eski günleri siler.
  - Sayaç "Aktif olan: 0"a düşer, "Kurucu Destekçi" sıralaması da değişir. Kullanıcı kazandığını düşündüğü hakkı kaybeder.
  - PGlite testinde doğrulandı: aktif 1 → 0.
- **Düzeltme:**
  - `profiles`'a `invite_active_at timestamptz` ekleyin.
  - `touch_activity`, `invited_by` doluysa ve ikinci farklı gün yazıldıysa bu alanı bir kez doldursun.
  - Sayaç ve sıralama `user_activity_days` yerine bu alanı saysın. Temizlik böylece sayacı etkilemez.
- **Durum:** Düzeltildi (0017 yerinde). `profiles.invite_active_at` (`0017_growth_invites.sql:29`); `touch_activity` bir kez yazar (`:61-96`). `get_my_invite` (`:143`) ve `admin_invite_leaderboard` bunu sayar. PGlite: temizlikten sonra aktif 6 kalıyor.

#### 2. [orta] Sahte davet önlemi zayıf: "2 farklı gün" iki dakikada sağlanıyor, koddan önceki günler de sayılıyor
- **Yer:** `supabase/migrations/0017_growth_invites.sql:105-107`, `:118-167`. Yöntem: `docs/inovasyon-onerileri.md` §4.3 Risk.
- **Senaryo:**
  - Betik anon anahtarla `signInAnonymously` çağırır, hedef kodu `redeem_invite` ile girer.
  - 23:59 ve 00:01 TSİ'de `touch_activity` çağırır. Hesap 2 dakikada "aktif davet" olur; cihaz ya da uygulama gerekmez.
  - Kod girilmeden önceki günler de sayılır (`invited_at` filtresi yok).
  - Uygulama verisini silip yeniden kurmak da yeni davetli üretir.
  - Tek sınır Supabase'in anonim oturum IP limitidir (varsayılan saatte 30).
- **Düzeltme:**
  - Aktiflik için yalnız `day > (invited_at at time zone 'Europe/Istanbul')::date` olan günleri sayın. İki gün arasında en az bir tam gün olsun (`max(day) - min(day) >= 2`).
  - Davet edene günlük üst sınır koyun (ör. 24 saatte 5 `ok`).
  - `admin_invite_leaderboard`'a "hesap açılışından ≤ 5 dk sonra kod girilen" sayısını ekleyin; elle inceleme için.
  - Supabase Auth'ta anonim oturum için CAPTCHA'yı değerlendirin.
- **Durum:** Düzeltildi. Yalnız `day > (invited_at at time zone 'Europe/Istanbul')::date` günleri, `max(day) - min(day) >= 2` (`:79-84`). Davet eden başına 24 saatte en fazla 5 yeni aktif (`:88-93`, advisory lock); fazlası sonraki açılışlara kalır. `admin_invite_leaderboard.quick_redeem` (≤ 5 dk; `:248-256`, dönüş tipi değiştiği için önce `drop function if exists`). CAPTCHA: yalnız not, uygulanmadı (Supabase Auth ayarı, elle).

#### 3. [düşük] Karşılıklı davet kontrolünde yarış: eşzamanlı A→B ve B→A ikisi de `ok`
- **Yer:** `supabase/migrations/0017_growth_invites.sql:130` (yalnız kendi satırı kilitli), `:149`, `:160`.
- **Senaryo:**
  - A, B'nin kodunu girerken B de aynı anda A'nın kodunu girer.
  - Her işlem kendi satırını kilitler, karşı satırı kilitsiz okur.
  - Karşı tarafın `invited_by` değeri henüz commit edilmemiştir, iki işlem de `null` görür.
  - İkisi de `ok` döner, karşılıklı davet oluşur.
  - Bu, READ COMMITTED kurallarından çıkarıldı. Tek bağlantılı PGlite'ta yeniden üretilemez.
- **Düzeltme:** Davet edenin satırını okumadan önce çift için işlem kilidi alın: `perform pg_advisory_xact_lock(hashtextextended(least(v_uid, v_inviter.id)::text || greatest(v_uid, v_inviter.id)::text, 0));`. Ardından davet edenin satırını yeniden okuyun. Alternatif: iki satırı UUID sırasıyla `for update` kilitleyin.
- **Durum:** Düzeltildi. `redeem_invite` çift için `pg_advisory_xact_lock(hashtextextended(least||greatest))` alır, davet edeni yeniden okur (`:201-207`); davet eden arada silindiyse `invalid`. Gerçek eşzamanlılık PGlite'ta üretilemez; test kilidin gövdede olduğunu ve sıralı karşılıklı davetin hâlâ `not_allowed` olduğunu doğrular.

#### 4. [düşük] Davet eden hesabını silerse davetli 7 gün içinde ikinci bir kod girebiliyor
- **Yer:** `supabase/migrations/0017_growth_invites.sql:45-46` (`on delete set null`), `:109`, `:132`.
- **Senaryo:**
  - B, A'nın kodunu girer.
  - A hesabını siler. B'nin `invited_by` değeri `null` olur.
  - `get_my_invite` B'ye giriş satırını yeniden gösterir. B, F'nin kodunu girer ve `ok` alır (PGlite'ta doğrulandı).
  - Aynı davetli sırayla iki hesaba sayılabilir.
- **Düzeltme:** `already` ve `can_redeem` kontrolünde `invited_at is not null` kullanın. `invited_at`, FK ile silinmez.
- **Durum:** Düzeltildi. `already` (`:172`), `invited` ve `can_redeem` (`:144-145`) `invited_at`'e bakar. PGlite: A silinince B → F `already`, `can_redeem` false.

#### 5. [düşük] KVKK: davet eden, tek davetlisinin uygulamayı en az 2 gün açtığını sayaçtan öğreniyor
- **Yer:** `supabase/migrations/0017_growth_invites.sql:105-107`. Metin: `src/lib/legal.ts:36`, `:53`, `:75`.
- **Senaryo:**
  - Davetle tek kişi gelmiştir.
  - "Aktif olan: 0 → 1" değişimi, o kişinin uygulamayı en az 2 gün açtığını davet edene söyler.
  - Kullanım günleri böylece yalnız ölçüm için işlenmiyor, üçüncü kişiye türetilmiş bilgi olarak gösteriliyor.
  - Gizlilik ve KVKK metinleri bundan söz etmiyor.
- **Düzeltme:**
  - Metne ekleyin: "Bir davet kodu girdiyseniz, sizi davet eden kişi yalnız 'aktif davetli' sayısında sayıldığınızı görebilir."
  - Alternatif: "Aktif olan"ı yalnız `total ≥ 3` iken gösterin.
  - Hukukçu kontrolü (pazarlama Ek-5) bu maddeyi de kapsasın.
- **Durum:** Düzeltildi (ikisi birden). Sunucu `active`'i yalnız `total >= 3` iken döner (`:143`); istemci de aynı kural (`supabaseSource.ts` getInvite, `InviteCard.tsx:40`, 3'ten az davetlide "Aktif olan" ve noktalar yok). Gizlilik ve KVKK metinlerine cümle eklendi (`legal.ts:36`, `:75`). Hukukçu kontrolü hâlâ gerekli. e2e: `share_ui.mjs` `?invite=few`, `account_ui.mjs` KVKK cümlesi.

#### 6. [düşük] Paylaş'a erken dokunulursa bağlantı davet kodsuz (`k=` yok) gidiyor
- **Yer:** `src/components/ShareButton.tsx:13`, `:18`; `src/hooks/useInvite.ts:97-108`.
- **Senaryo:**
  - Maç ekranı açılır; yavaş ağda `get_my_invite` henüz dönmemiştir.
  - Kullanıcı hemen "Paylaş"a basar. `code` `null` olduğu için bağlantı `k`'sız gider; davet atfı sessizce kaybolur.
  - e2e bu durumu `waitForTimeout(500)` ile atlıyor (`e2e/share_ui.mjs:38`).
- **Düzeltme:** `onPress` içinde kodu kısa süre bekleyin. Örnek: `const c = code ?? (await Promise.race([load().then((v) => v?.code ?? null), timeout(1500, null)]))`. Bunun için `load` dışa açılmalı.
- **Durum:** Düzeltildi. `ShareButton` basınca `loadInviteCode(1500)` ile kodu bekler (`ShareButton.tsx:25`, `useInvite.ts:56`). e2e'deki `waitForTimeout(500)` kaldırıldı; hemen basışta `k=ABC234` geliyor.

#### 7. [düşük] Her maç açılışında, canlı maçta bile `get_my_invite` çağrılıyor ve kod üretiliyor
- **Yer:** `src/components/ShareButton.tsx:13-15` (`useInviteCode`, görünürlük kontrolünden önce).
- **Senaryo:**
  - Canlı maç açılır, "Paylaş" çizilmez.
  - Yine de `get_my_invite` çalışır ve kodu olmayan kullanıcıya `profiles`'ta kalıcı kod yazar.
  - Davet özelliğini hiç kullanmayan herkes için veri üretiliyor: veri en aza indirme ilkesine aykırı. Ayrıca gereksiz bir RPC.
- **Düzeltme:** `useInviteCode`'u yalnız `shareKind(match)` ve `downloadUrl` doluyken çizilen iç bileşene taşıyın. Daha iyisi: kodu yalnız düğmeye basınca alın. Bu, bulgu 6'yı da çözer.
- **Durum:** Düzeltildi. Kod yalnız basınca istenir; maç açılışında `get_my_invite` çağrılmaz. `useInviteCode` kaldırıldı.

#### 8. [düşük] Aktif gün kaydı: zaman damgası RPC'den önce yazılıyor; saatlik aralık gece yarısını kaçırıyor
- **Yer:** `src/lib/growth.ts:23`, `:28-31`.
- **Senaryo:**
  - Kullanıcı 23:40'ta, sonra 00:20'de açar. Aradaki süre 60 dk'dan az olduğu için yeni gün yazılmaz; D1 ve "aktif" eksik sayılır.
  - Çevrimdışı soğuk açılışta `ensureSession` `null` döner ve RPC gitmez. Zaman damgası yine de yazıldığı için 1 saat yeniden denenmez.
- **Düzeltme:**
  - AsyncStorage'a TSİ gün anahtarını (`YYYY-MM-DD`) yazın. Aynı günse atlayın, yeni günse çağırın.
  - Anahtarı yalnız RPC hatasız dönünce yazın.
  - Bu, çağrı sayısını da günde 1'e indirir.
- **Durum:** Düzeltildi. `growth.ts:25-45`: TSİ gün anahtarı `skor.activity.lastDay`, yalnız `touchActivity()` true dönünce yazılır (`DataSource.touchActivity(): Promise<boolean>`; oturum yok / ağ hatası false). Günde 1 başarılı RPC.

#### 9. [düşük] Kod `ok` döndükten sonra yeniden yükleme başarısız olursa başarı mesajı kayboluyor
- **Yer:** `src/hooks/useInvite.ts:84`; `src/components/InviteCard.tsx:29-36`.
- **Senaryo:**
  - Kod kaydedilir ve "Teşekkürler, davet kaydedildi." görünür.
  - Ardından `reload()` çalışır, `get_my_invite` ağ hatası verir.
  - Kartın tamamı "Davet bilgisi yüklenemedi" bandına döner.
  - Kullanıcı kodun kaydedilmediğini sanıp tekrar dener ve `already` alır.
- **Düzeltme:** Başarıdan sonra önbelleği yerelde güncelleyin (`invited: true, canRedeem: false`) ve arka planda sessiz yenileyin. Alternatif: hata dalında `result` varsa onu da gösterin.
- **Durum:** Düzeltildi. `ok` sonrası `markRedeemed` (`useInvite.ts:34`): önbellek yerelde `invited: true, canRedeem: false`, sessiz arka plan yenilemesi; hata olursa yerel durum kalır.

#### 10. [düşük] Hesap silme onay metni davet bilgisinden ve kullanım günlerinden söz etmiyor
- **Yer:** `src/app/settings.tsx:180`.
- **Senaryo:**
  - Onay metni: "Pro aboneliğin, takiplerin, bildirim ayarların ve asistan soruların kalıcı olarak silinir."
  - Davet kodu, davet ilişkisi ve kullanım günleri de (cascade ile) silinir. Seni davet edenin sayacı da azalır.
  - KVKK metni ile onay metni tutarsız.
- **Düzeltme:** Onay metnine "davet kodun ve kullanım günlerin" ekleyin.
- **Durum:** Düzeltildi. `settings.tsx:180` "… asistan soruların, davet kodun, davet bilgin ve kullanım günlerin kalıcı olarak silinir." `account_ui.mjs` onay metnini doğrular.

#### 11. [düşük] Paylaşım metni, skoru boş biten maçta "0-0" yazıyor
- **Yer:** `src/lib/share.ts:158`.
- **Senaryo:**
  - Veri gecikmesinde `status_short = 'FT'` iken skorlar `null` olabilir.
  - Metin "A 0-0 B (MS)" olur, yani gerçek olmayan bir skor paylaşılır.
  - Deno ile doğrulandı.
- **Düzeltme:** Skorlardan biri `null` ise `buildShareText` `null` dönsün, ya da skor yerine "Maç sona erdi" yazsın. Bu durumu teste ekleyin.
- **Durum:** Düzeltildi. Biten maçta skorlardan biri `null` ise `buildShareText` null (`share.ts:166`); `ShareButton` görünürlüğü `buildShareText` ile, düğme çizilmez. Deno testi eklendi (gerçek 0-0 yazılır).

#### 12. [düşük] `BANNED_SHARE_TERMS` pazarlama §8'i tam kapsamıyor; e2e listesi daha da dar
- **Yer:** `src/lib/share.ts:213-234`; `e2e/share_ui.mjs:29`.
- **Senaryo:**
  - Listede eksik ifadeler: "kupon", "oran", "dakika dakika", "en hızlı", "gol bildirimi", "baskı alarmı", "en iyi", "1 numara", "türkiye'nin ilk/tek", "%100".
  - İleride metne bunlardan biri girerse test yakalamaz.
  - e2e yalnız 5 ifade arıyor.
- **Düzeltme:**
  - Listeyi §8 ile eşitleyin. Kısa kökler ("oran") için sözcük sınırı kullanın; testteki `bannedRe` zaten öyle.
  - e2e, `BANNED` yerine `BANNED_SHARE_TERMS`'ten üretilen regex'i kullansın.
- **Durum:** Düzeltildi. `BANNED_SHARE_TERMS` §8'in tamamı, 37 ifade (`share.ts:236`) + `findBannedShareTerms` (sözcük sınırlı, `:287`). Deno testi ve `e2e/share_ui.mjs:30` aynı fonksiyonu kullanır (Node .ts tip ayıklama).

#### 13. [düşük] NBA uzatmalı maç paylaşımda "(MS)", ekranda "Maç Sonu (UZ)"
- **Yer:** `src/lib/share.ts:157`. Normalize: `supabase/functions/_shared/nbaApi.ts:62`.
- **Senaryo:** NBA uzatması `status_short = 'FT'` olarak saklanıyor. Uzatma bilgisi yalnız `status_detail` ve `period`'da. Paylaşım metni uzatmayı söylemiyor, ekranla tutarsız.
- **Düzeltme:** `ShareMatch`'e `period?: number | null` ekleyin. NBA'de `period > 4` ise ek "MS, uzatma" olsun.
- **Durum:** Düzeltildi. `ShareMatch.period_scores` / `status_detail`; NBA'de çeyrek sayısı > 4 ya da "Maç Sonu (UZ)" ise "(MS, uzatma)" (`share.ts:149`). Deno testi eklendi.

KRİTİK/YÜKSEK/ORTA SAYISI: 2 (kritik 0, yüksek 0, orta 2; düşük 11). Durum: 13/13 düzeltildi (geliştirici, kalite döngüsü 6; GELISTIRMELER 3.33).

## Döngü 7

Tarih: 2026-11-18. Kapsam: Döngü 6 düzeltmeleri (GELISTIRMELER 3.33): sertleştirilmiş `0017_growth_invites.sql`, `ShareButton` / `loadInviteCode`, `growth.ts` TSİ günü, `useInvite` `markRedeemed`, `findBannedShareTerms`, NBA "(MS, uzatma)", `SkeletonList`. Ek kapsam (koordinatör): 0015, 0016 ve 0017 artık prod'da uygulanmış durumda. Yayın hedefi Google Play oldu (APK satışı yok). API-Football ~2 hafta içinde Pro plana geçiyor (7500 istek/gün).

### Kalite kapıları

| Kapı | Sonuç |
|---|---|
| `npx tsc --noEmit` | Geçti: 0 hata |
| `npx eslint src` | Geçti: 0 hata, 0 uyarı |
| `npm run test:functions` | Geçti: 116 geçti, 0 başarısız |
| `deno check */index.ts` | Geçti: 7/7 fonksiyon |
| `npm run e2e` | Geçti: 15/15 betik (`skeleton_ui.mjs` ve `growth_largefont_ui.mjs` dahil), hepsinde "hatalar: yok" |
| `node e2e/narrow_ui.mjs` | Geçti: 360 px'te taşma yok, derin bağlantıdan geri dönüş OK |
| 0017 PGlite testi (genişletildi) | Geçti: 78/78 kontrol. 50 yeni saldırgan / sınır kontrolü eklendi. "BULGU" etiketli 6 kontrol, mevcut davranışı belgeler |
| 0001 → 0017 zincir testi (yeni) | Geçti: 39/39. Tam zincir sırayla, 0015–0017 ikinci kez ve 0017 → 0016 ters sırası hatasız |
| Prod salt okunur doğrulama | Yapılamadı: `execute_sql` (salt okunur `information_schema` sorgusu) izin sınıflandırıcısı tarafından reddedildi. Prod durumu koordinatörün bildirimine dayanıyor |

Yeni testler:
- `supabase/sql-tests/chain_0001_0017.pglite.mjs`: tüm migration'ları PGlite'ta sırayla çalıştırır. `auth`, `cron` (`schedule`, `unschedule`, `alter_job`), `net.http_post/get`, `vault.secrets` + `decrypted_secrets` + `create_secret`, `extensions.gen_random_bytes`, `storage` ve `supabase_realtime` yayını taklit edilir. `create extension pg_cron|pg_net` satırları yorum yapılır. Ayrıca şunlar denetlenir: cron işleri tekil (7 iş), `search_path`'siz `security definer` fonksiyon yok, 0017 → 0016 sırası da derleniyor. Çalıştırma: `npm i --no-save @electric-sql/pglite@0.2.17 && node supabase/sql-tests/chain_0001_0017.pglite.mjs`.
- `supabase/sql-tests/0017_growth_invites.pglite.mjs` sonuna "Döngü 7" bloğu eklendi. Kontroller:
  - TSİ sınırı: UTC 20:59:59 aynı gün, UTC 21:00 ertesi gün. Kod (T-3) 20:59 UTC'de girilirse T-2 sayılır ve davetli aktif olur. Kod 21:00 UTC'de girilirse T-2 kod günü sayılır ve davetli aktif olmaz.
  - Tekrar oynatma: aynı kod ve başka kod `already` döner. Kendi kodu küçük harf ve boşlukla girilince `self` döner. `ı` içeren kod, 5000 karakterlik girdi ve tırnaklı enjeksiyon denemesi `invalid` döner.
  - Hata sınırı: 10 hata sonrası `rate_limited`, 24 saat 1 dakika sonra `ok`. Davetli olduktan sonra `rate_limited` yerine `already` döner. 7 gün − 1 dakikada `can_redeem` ve `redeem` tutarlı.
  - Sınır: 30 uygun davetliden 24 saatte yalnız 5'i aktif olur. Sınır 23:59 sonra hâlâ dolu, yani TSİ gece yarısı sıfırlamıyor. 24:01 sonra 5 yeni aktif gelir (toplam 10). Danışma kilidi sıralı çağrıda doğru sayıyor. Gerçek eşzamanlılık PGlite'ta üretilemiyor; kilit sırası aşağıda gerekçelendirildi.
  - `invite_active_at` tekdüze: gün silme, ikinci `touch` ve tekrar kod girme alanı değiştirmiyor.
  - Lider tablosu: sıralama active azalan, sonra total azalan. Davet eden silinince satır düşüyor.
  - Silinen davet eden: davetlinin `touch` çağrısı hata vermiyor ve davetli aktif olmuyor.

Gerçek Postgres'te doğrulanan, sorun çıkmayanlar:
- Zincir: 0015 → 0016 → 0017 sırayla derleniyor. Üçü de ikinci kez hatasız çalışıyor. 0017'nin "0016'dan önce de çalışır" iddiası doğru. Tüm `security definer` fonksiyonlarda `search_path` ayarlı.
- Kilit sırası: `redeem_invite` önce kendi satırını `for update` ile kilitliyor, sonra çift danışma kilidini alıyor. Davet edenin satırını yalnız okuyor (kilitlemiyor). A→B ve B→A aynı anda gelirse ikisi farklı satır kilidi tutar, aynı danışma kilidini sırayla alır. İkincisi `not_allowed` döner. Döngüsel bekleme olmadığı için kilitlenme (deadlock) yok. `touch_activity` sınır sayımı, kilitten sonra yeni bir ifade anlık görüntüsüyle (READ COMMITTED) yapılıyor. Kilit commit'e kadar tutulduğu için 6. aktif yazılamıyor.
- Uç durumlar: TSİ sabit UTC+3. İstemci `istanbulDay` ve sunucu `Europe/Istanbul` aynı günü üretiyor.
- `findBannedShareTerms`: "Moran", "Oranje", "Kazanspor", "Kesinoglu", "Resmiye", "Canlıspor" ve "En İyilerspor" yanlış pozitif vermiyor. Davet kodu alfabesinde `I` olmadığı için kod bir yasaklı sözcük oluşturamıyor. Rakam harf sınıfında sayıldığından `oran23` de eşleşmiyor.
- İskelet: `progressbar` rolü ve "Maçlar yükleniyor" etiketi var. İç çizimler erişilebilirlikten gizli. Hareketi azalt açıkken opaklık sabit 0,8. Veri gelince ilk kartta kayma ≤ 4 pt. `useNativeDriver` kullanılıyor. e2e geçti.
- Döngü 6 düzeltmeleri (ShareButton 1,5 sn bekleme, `markRedeemed` epoch, TSİ anahtarı, NBA uzatma, SegmentedTabs ×1,2, ScoreHeader): kapılarda ve e2e'de regresyon yok.

### Bulgular

#### 1. [yüksek] Yan yüklenmiş APK kullanıcıları Play sürümüne geçemez; anonim hesap ve veriler kaybolur
- **Yer:** `app.json:13` (`com.skorplus.app`), `eas.json` `preview` profili (APK, EAS anahtar deposu).
- **Senaryo:**
  - Play App Signing varsayılan olarak Google'ın ürettiği anahtarla imzalar.
  - Aynı paket adındaki yan yüklenmiş APK'nın imzası farklıdır. Play, uygulamayı güncellemez ve "uygulama yüklenmedi" hatası verir.
  - Kullanıcı önce kaldırmak zorunda kalır. Anonim oturum, takipler, takımlar ve davet ilişkisi kaybolur (hesap kurtarma yok).
  - Erken dönem davet edenlerin "Kurucu Destekçi" sayaçları da yeni hesaplarda sıfırdan başlar.
- **Düzeltme:**
  - Play Console'da "mevcut uygulama imzalama anahtarını kullan" seçeneğini kullanın ve EAS'taki Android anahtar deposunu yükleyin (`eas credentials`). Böylece APK'dan Play'e güncelleme sorunsuz olur.
  - Bu yapılamıyorsa APK kullanıcılarına geçişi önceden duyurun. Yeni paket adı da bir seçenektir.
- **Durum:** Kullanıcı / Play Console adımı (kodla yapılamaz, geri alınamaz): Play App Signing'e mevcut EAS anahtarı (`eas credentials` → keystore → Console "Use existing app signing key"). Bkz. inovasyon §0.8 adım 1.

#### 2. [yüksek] Gizlilik Politikası ve KVKK metni hâlâ köşeli parantezli şablon; Play için herkese açık politika adresi yok
- **Yer:** `src/lib/legal.ts:8-13` (`[VERİ SORUMLUSU ADI / ŞİRKET UNVANI]`, `[İLETİŞİM E-POSTASI]`, `[ADRES]`, `[YAYIN TARİHİ]`), ekranı `src/app/legal/[doc].tsx`.
- **Senaryo:** Uygulama içinde politika yer tutucularla görünür. Play Console, uygulama içi metinle tutarlı ve herkese açık bir gizlilik politikası adresi ister. Veri sorumlusu ve iletişim bilgisi olmayan politika incelemede ret sebebidir.
- **Düzeltme:** Yer tutucuları doldurun ve metni hukukçuya kontrol ettirin. Aynı metni web'de yayınlayın (ör. indirme sayfası alan adında `/gizlilik`). Adresi Play Console'a girin ve Ayarlar'dan bağlantı verin.

- **Durum:** Kullanıcı / hukuk adımı. `src/lib/legal.ts` yer tutucuları doldurulmalı, metin web'de (ör. `/gizlilik`) yayınlanıp adresi Play Console'a girilmeli. Kod değişmedi.

#### 3. [orta] Gereksiz Android izinleri: depolama okuma/yazma ve `SYSTEM_ALERT_WINDOW`
- **Yer:** `app.json:12-24` (`android.permissions` tanımlı değil).
- **Senaryo:** `npx expo config --type introspect` çıktısındaki manifestte şu izinler var: `INTERNET`, `SYSTEM_ALERT_WINDOW`, `VIBRATE`, `READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE`. `android.permissions` boşken Expo varsayılanları ekliyor. Uygulama dosya ya da diğer uygulamaların üstünde çizim kullanmıyor. Play "Veri güvenliği" formu ve incelemesi gereksiz soru doğurur, kullanıcı güveni düşer.
- **Düzeltme:** `android.permissions` alanına yalnız gerekenleri yazın (bildirim için `POST_NOTIFICATIONS`'ı expo-notifications ekler). Ayrıca `"blockedPermissions": ["android.permission.READ_EXTERNAL_STORAGE", "android.permission.WRITE_EXTERNAL_STORAGE", "android.permission.SYSTEM_ALERT_WINDOW"]` ekleyin. Native değişikliktir; OTA ile gelmez, Play derlemesinde yapılmalı.

- **Durum:** Düzeltildi. `app.json:22` `android.blockedPermissions` (SDK 58 app config dokümanındaki anahtar; `tools:node="remove"`). `npx expo config --type introspect`: üç izin `[remove]`, kalanlar `INTERNET`, `VIBRATE`. Native: Play derlemesinde gelir (OTA ile gelmez).

#### 4. [orta] OTA yalnız `preview` kanalına gidiyor; Play (production) derlemesi güncelleme almaz
- **Yer:** `package.json:44` (`update:apk` → `--channel preview`), `eas.json` `production.channel = "production"`, `src/lib/updates.ts:5` (yorum: "kanal: preview").
- **Senaryo:** Play'e `production` profiliyle AAB yüklenir. Sonraki `npm run update:apk` yalnız APK kullanıcılarına ulaşır. Play kullanıcıları JS düzeltmelerini almaz. Tersine, production'a yayınlanmamış bir düzeltmenin Play'de olduğu sanılabilir.
- **Düzeltme:** `"update:prod": "npx eas-cli@latest update --channel production --environment production"` ekleyin. Geçiş döneminde her OTA'yı iki kanala da yayınlayın. `EXPO_PUBLIC_DOWNLOAD_URL` EAS `production` ortamında Play mağaza adresine ayarlanmalı. `runtimeVersion: appVersion` olduğu için `version` değişince eski derlemeler yeni OTA'yı almaz; bu beklenen davranış.

- **Durum:** Düzeltildi. `package.json:45` `update:prod` (`--channel production --environment production`); geçiş döneminde her OTA `update:apk` + `update:prod`. `updates.ts:5` yorumu iki kanala göre. `eas.json`: `production.android.buildType: app-bundle`, `submit.production.android: { track: internal, releaseStatus: draft }` (kimlik bilgisi yok). `EXPO_PUBLIC_DOWNLOAD_URL` EAS `production` ortamına Play adresi olarak elle girilmeli.

#### 5. [düşük] Silinmiş hesabın süresi dolmamış oturumu: üç RPC de FK hatası fırlatıyor
- **Yer:** `supabase/migrations/0017_growth_invites.sql:71` (`touch_activity` insert), `:124` (`get_my_invite`), `:169` (`redeem_invite`).
- **Senaryo:**
  - `delete_my_account` sonrası eski JWT ≤ 1 saat geçerli kalır.
  - `touch_activity` çağrısı `user_activity_days_user_id_fkey` hatası, `get_my_invite` ve `redeem_invite` çağrıları `profiles_id_fkey` hatası verir (PGlite'ta doğrulandı, "BULGU" kontrolleri).
  - İstemci hatayı yutuyor ve veri bozulmuyor. Yalnız günlükte 500 gürültüsü oluşur ve kart "Davet bilgisi yüklenemedi" gösterebilir.
- **Düzeltme:** Üç fonksiyonun başına `if not exists (select 1 from auth.users where id = v_uid) then return; end if;` ekleyin. `redeem_invite` bu durumda `'unauthenticated'` dönmeli.

- **Durum:** Düzeltildi (0018; 0017'ye dokunulmadı). `0018_pro_api.sql:118` `touch_activity`, `:141` `get_my_invite` (satır yok), `:188` `redeem_invite` (`'unauthenticated'`) `auth.users` kontrolüyle başlar. PGlite zincir testi bölüm 6d.

#### 6. [düşük] Üçlü halka (A→B→C→A) kabul ediliyor; yalnız ikili karşılıklı davet engelli
- **Yer:** `0017_growth_invites.sql:207-210`.
- **Senaryo:** Üç hesap birbirini halka hâlinde davet eder; her biri "1 davetli" kazanır (PGlite'ta `ok`). Hesap açmak ucuz (anonim) olduğundan sıralama şişirilebilir. Aktiflik ve 5/24 saat kuralı etkiyi sınırlıyor.
- **Düzeltme:** Ödül öncesi elle inceleme yeterli. Lider tablosuna "davetlisi de bu kişiyi zincirden davet etmiş" sayısını ekleyin. İsterseniz `redeem_invite` içinde davet edenin üst zincirini (ör. 5 derinlik, özyinelemeli sorgu) `v_uid` için tarayın.

- **Durum:** Karar: 3 uzunluğa kadar halka engellendi (`0018_pro_api.sql:232`, `'not_allowed'`, hatalı deneme sayılmaz). Daha uzun halkalar ve farklı çiftlerin aynı anda kapattığı 3'lü halka kabul edilen risk (ödül öncesi elle inceleme; `quick_redeem` + aktiflik + 5/24 saat). Zincir testi 6e.

#### 7. [düşük] Lider tablosu 3 harfli önekle gruplanıyor; farklı kişiler aynı önekte ayırt edilemiyor
- **Yer:** `0017_growth_invites.sql:252` (`left(inv.invite_code, 3)`).
- **Senaryo:** 31³ = 29 791 önek var. 250 davet edende en az bir çakışma olasılığı yaklaşık %65 (doğum günü problemi). PGlite'ta `QQQ234` ve `QQQ567` iki ayrı "QQQ" satırı üretti. Telegram'da "QQQ ile başlayan kodun sahibi" iki kişiyi kapsar.
- **Düzeltme:** Önek uzunluğunu 4 yapın (923 521 önek). Ya da satıra kısa bir sıra numarası ekleyin ve kullanıcının Ayarlar'da kendi numarasını görmesini sağlayın.

- **Durum:** Düzeltildi. `admin_invite_leaderboard` önek 4 karakter (`0018_pro_api.sql:251`). Zincir testi 6f.

#### 8. [düşük] Sınıra takılan davetli yalnız ertesi günün açılışında yeniden denenir; uygulamayı bir daha açmazsa hiç sayılmaz
- **Yer:** `src/lib/growth.ts:39` + `0017_growth_invites.sql:89-93`.
- **Senaryo:** `touch_activity` sınırda sessizce döner, istemci de günün anahtarını yazar. Bu, yorumdaki "fazlası sonraki açılışlara kalır" iddiasıyla yalnız kullanıcı ertesi gün de açarsa uyumlu. Gerçek davet eden için etki küçük; 5'ten fazla gerçek davetli aynı 24 saatte nadirdir.
- **Düzeltme:** Davranışı yorumda açıkça yazın. İsterseniz admin raporuna "uygun ama sınırda bekleyen" sayısını ekleyin.

- **Durum:** Düzeltildi. Aktiflik kararı `invite_try_activate` (`0018_pro_api.sql:81`); saatlik `skor-invite-recount` (`:287`) sınırda bekleyenleri (son 60 gün) sınır boşaldıkça sayar. `growth.ts:32` yorumu. Zincir testi 6g (6 uygun → 5 aktif → 24 saat sonra 6).

#### 9. [düşük] `findBannedShareTerms` yanlış negatifleri: ASCII büyük `I`, Türkçe ekler, akıllı kesme işareti, çift boşluk
- **Yer:** `src/lib/share.ts:283-291`.
- **Senaryo:** Deno ile denendi, aşağıdakilerin hepsi `[]` (temiz) döndü:
  - ASCII büyük `I`: `IDDAA`, `TAHMIN`, `KESIN`, `GARANTI`, `RESMI`, `FIYAT`, `BIRAZDAN`. `tr` küçültmesi `I`'yı `ı` yapıyor.
  - Türkçe ekli biçimler: `tahmini`, `oranı`, `kuponu`, `canlıda`, `garantili`, `kesinlikle`, `bahisçi`.
  - Akıllı kesme işareti: `Türkiye’nin ilk`, `Play Store’da` (U+2019).
  - Boşluk farkı: `en  iyi` (çift boşluk), `en iyi` (bölünmez boşluk), `gerçek-zamanlı`.
  - Bugün yalnız test kâhini (`share.test.ts`, `share_ui.mjs`); şablon değişirse ekli biçimler sızar.
- **Düzeltme:**
  - Metni `’`→`'`, `\s+`→` ` ile normalize edin. Hem `tr` hem kök (`toLowerCase`) küçültmesini deneyin.
  - Sözcük sonunu ek almaya açık bırakın: yalnız baş sınırı + terim. Yanlış pozitifler için küçük bir izin listesi tutun (ör. `oranje`, `kazanspor`).

- **Durum:** Düzeltildi. `findBannedShareTerms` (`share.ts:330`): kesme işaretleri silinir, NBSP / çoklu boşluk / harf arası tire normalize, Türkçe + kök küçültme, baş sınırı + Türkçe ad çekim ekleri (`SUFFIX`, `:300`; fiil ekleri yok). Deno testi tüm örnekleri kapsar.

#### 10. [düşük] `findBannedShareTerms` gerçek takım adlarında yanlış pozitif veriyor
- **Yer:** `src/lib/share.ts:236-291`.
- **Senaryo:** "MC Oran 1-0 USM Alger (MS)" → `oran`, "Rubin Kazan 2-1 Zenit (MS)" → `kazan`. Pro planla kapsam genişleyip bu ligler eklenirse `share_ui.mjs` / Deno fikstürleri sahte hata verir. Uygulama davranışı etkilenmez; işlev yalnız testte kullanılıyor.
- **Düzeltme:** Kontrolü takım adları çıkarılmış metne uygulayın (`home_team` / `away_team` önce boşaltılsın). Ya da izin listesi kullanın.

- **Durum:** Düzeltildi. İzin listesi `BANNED_TERM_ALLOW` (`share.ts:308`: mc oran, rubin kazan, resmiye) + `ignore` parametresi (takım adları). Döngü 7'nin yanlış pozitif listesi ve "MC Oran" / "Rubin Kazan" Deno testinde temiz.

#### 11. [düşük] Paylaş: 1,5 sn bekleme boyunca geri bildirim ve çift basış koruması yok
- **Yer:** `src/components/ShareButton.tsx:24-34`.
- **Senaryo:** İlk basışta `get_my_invite` yavaşsa 1,5 sn hiçbir şey olmaz. Kullanıcı yeniden basar ve iki `Share.share` çağrılır; Android'de iki paylaşım sayfası art arda açılabilir.
- **Düzeltme:** `busy` ref'i ekleyin (bekleme sürerken basış yok sayılsın). Bekleme sırasında `opacity` 0,5 ya da küçük gösterge gösterin.

- **Durum:** Düzeltildi. `ShareButton.tsx:30` `busy` ref (ikinci basış yok sayılır); bekleme boyunca opaklık 0,5 + `ActivityIndicator` (`:61`), `accessibilityState.busy`.

#### 12. [düşük] Play'de yanlış ya da eski APK dili
- **Yer:**
  - `src/app/settings.tsx:143`: " · APK içi kod".
  - `src/lib/share.ts:193`: "Kurulum anlatımı burada" (yan yükleme anlatımı).
  - `src/lib/share.ts:278`: `"play store'da"` yasaklı listede; Play'de yasal ve doğru ifade olur.
  - `src/lib/updates.ts:5-8`: yorumlar APK'ya göre yazılmış.
- **Düzeltme:**
  - Metni "uygulama içi sürüm" yapın.
  - Davet metnini "Google Play'den indir: <adres>" yapın.
  - `play store'da` terimini listeden çıkarın (pazarlama §8 ile birlikte güncelleyin).

- **Durum:** Düzeltildi. `settings.tsx:147` " · uygulama içi sürüm"; davetiye "Skor+. İndir: …", Play adresiyse "Google Play'den indir: …" (`share.ts:192-199`); `"play store'da"` yasak listesinden çıktı (pazarlama Sürüm 3); `updates.ts` ve `_layout.tsx` yorumları.

### Yayın hazırlığı

- **0016 / 0017 (SQL):** hazır. Koordinatöre göre prod'da uygulandı (salt okunur doğrulamayı bu döngüde yapamadım; izin reddedildi). Zincir ve tekrar çalıştırma PGlite'ta temiz. Saldırgan senaryolarda veri bozan ya da yetki açan durum yok. Bulgu 5–7 düşük; sonraki migration'a (ör. 0018) bırakılabilir.
- **`npm run deploy:functions`:** şimdi güvenli. Fonksiyonların çağırdığı tüm RPC'ler 0001–0016'da tanımlı. 0015/0016 prod'da olduğu için yeni sütun ve fonksiyon bağımlılıkları karşılanıyor. `deno check` 7/7 ve 116 Deno testi geçti. Pro plana geçince yapılacaklar kod değişikliği değil, secret değişikliği: `API_FOOTBALL_PAID=1` (toplu `ids=` çekimi), gerekirse `API_FOOTBALL_MAX_SINGLE_FETCH`, `api_paid` yapılandırması. Kota bekçisi başlıktaki kalan değeri okuduğu için 7500'e kendiliğinden uyar. `quota.ts` / `apiFootball.ts` içindeki "100/gün" yorumları güncellenmeli.
- **Mevcut ağacın OTA'sı (`npm run update:apk`, kanal preview):** şimdi güvenli. 0017 RPC'leri prod'da olduğu için davet kartı, paylaşım kodu ve aktif gün kaydı çalışır. e2e 15/15 ve tsc/eslint temiz. `EXPO_PUBLIC_DOWNLOAD_URL` EAS `preview` ortamında tanımlı değilse Paylaş ve davet kartı gizli kalır (güvenli varsayılan). Not: bu OTA Play derlemesine ulaşmaz (bulgu 4).
- **Google Play çıkışı:** hazır değil. Engeller: bulgu 1 (imza anahtarı / APK geçişi), bulgu 2 (gizlilik politikası şablonu ve herkese açık adres), bulgu 3 (gereksiz izinler, native), bulgu 4 (production OTA kanalı).

### Play Store hazırlığı (kod düzeyi kontrol listesi)

- [x] Hedef SDK: RN 0.88 / Expo 58 → `targetSdk 36`, `compileSdk 37`, `minSdk 24`. Play'in güncel hedef API şartını karşılıyor.
- [x] Biçim: `production` profili varsayılan AAB üretir; `autoIncrement` ve `appVersionSource: remote` açık.
- [ ] `eas.json` `submit.production.android`: `serviceAccountKeyPath` ve `track` (ör. `internal`) tanımlı değil.
- [ ] İzinler: depolama ve `SYSTEM_ALERT_WINDOW` engellenmeli (bulgu 3). `POST_NOTIFICATIONS` Android 13+'ta çalışma anında istenmeli (mevcut akış korunmalı).
- [ ] Gizlilik politikası: şablon doldurulmalı, herkese açık adres Play Console'a girilmeli (bulgu 2).
- [ ] Veri güvenliği formu. Beyan edilecekler:
  - Anonim kullanıcı kimliği (Supabase Auth).
  - FCM bildirim jetonu ve bildirim tercihleri.
  - Taktik Asistan soruları (Google Gemini'ye gider; kullanıcı içeriği).
  - Kullanım günleri (120 gün) ve davet ilişkisi.
  - Abonelik durumu.
  - Şifreleme: aktarımda HTTPS. Silme: `delete_my_account` uygulama içinde var.
- [ ] Yedekleme: `android:allowBackup="true"` (varsayılan). AsyncStorage'daki Supabase oturumu Google yedeğiyle yeni cihaza taşınabilir. Bu bilinçli seçilmeli ve veri güvenliği formunda tutarlı yazılmalı.
- [ ] İmza: APK kullanıcılarının Play'e geçişi için mevcut EAS anahtarı Play App Signing'e yüklenmeli (bulgu 1).
- [ ] OTA: `production` kanalına yayın betiği (bulgu 4). Play politikası açısından JS/OTA güncellemesi, uygulamanın amacını değiştirmediği sürece kabul edilir. Açılıştan sonraki 3 sn içinde `reloadAsync` (`updates.ts:48`) yalnız ana ekranda ve kullanıcı işlem yapmadan olur; ANR riski yok, ağ hatası yutuluyor.
- [ ] İndirme adresi: `EXPO_PUBLIC_DOWNLOAD_URL` production'da Play adresi olmalı (`https://play.google.com/store/apps/details?id=com.skorplus.app`). Play adresi `?ref=&k=` sorgusunu kuruluma taşımaz; kod elle girilmeye devam eder. Otomatik için Install Referrer (`&referrer=`) native modül ister.
- [ ] APK metinleri: "APK içi kod", "Kurulum anlatımı", `play store'da` yasağı (bulgu 12).
- [ ] Çökme / ANR: e2e'de sayfa hatası yok. Ağır iş JS iş parçacığında değil. `expo-updates` ve `expo-notifications` hataları yakalanıyor. Native çökme raporlama (Sentry / Crashlytics) yok; Play Console'un Android vitals'ı tek kaynak olacak.
- [ ] Mağaza: içerik derecelendirme anketi (bahis içeriği yok: "tahmin/oran" yasaklı listesi bunu destekliyor), hedef kitle 13+, reklam yok beyanı.

KRİTİK/YÜKSEK/ORTA SAYISI: 4 (kritik 0, yüksek 2, orta 2; düşük 8). Yüksek ve ortaların tamamı Play çıkışıyla ilgili; 0016/0017, `deploy:functions` ve preview OTA için engel yok.
Durum: 10/12 kodda kapatıldı (3–12; #6 halka için karar: 3'lüye kadar engel, daha uzunu kabul edilen risk). #1 (imza anahtarı) ve #2 (gizlilik politikası) kullanıcı / Play Console adımı. Ek: `eas.json` `submit.production.android` iskeleti (kimlik bilgisi yok). Geliştirici, döngü 7; GELISTIRMELER 3.34.

## Döngü 8

Kapsam: Döngü 7 değişiklikleri (GELISTIRMELER 3.34) — ücretli plan anahtarı (0018 tetikleyici + cron, `shouldRunSync` ikinci emniyeti, `_shared/paidFlags.ts`), 7.500/gün istek bütçesi, 0018 SQL güvenliği ve davet yeniden sayımı, `findBannedShareTerms`, 9 günlük şerit, Play hazırlığı. Uygulama kaynağına dokunulmadı; yalnız test eklendi.

### Kapılar

| Kapı | Sonuç |
|---|---|
| `npx tsc --noEmit` | 0 hata |
| `npx eslint src` | 0 hata |
| `npm run test:functions` | 133 geçti / 0 kaldı |
| `deno check */index.ts` | temiz |
| `node supabase/sql-tests/0017_growth_invites.pglite.mjs` | tümü geçti |
| `node supabase/sql-tests/chain_0001_0017.pglite.mjs` | tümü geçti (0001→0018 zinciri, 0015–0018 tekrar, 17→16 sırası, bölüm 6) |
| **YENİ** `node supabase/sql-tests/0018_paid_switch.pglite.mjs` | 30/30 geçti (aşağıda) |
| `npm run e2e` (15 betik) | 15/15 geçti (exit 0, sayfa hatası yok) |
| `node e2e/narrow_ui.mjs` | geçti (taşma yok) |
| **YENİ** `node e2e/daystrip_ui.mjs` (360 px, yazı x1,3) | 13/13 geçti |

Yeni testler:
- `supabase/sql-tests/0018_paid_switch.pglite.mjs`: jsonb biçimleri (`'"true"'` ve `1` → hata, işlem geri alınır; `'null'` → ücretsiz), aynı değeri yeniden yazmak işleri yeniden kurmaz (jobid aynı), ücretliyken 0018 tekrarı ücretli kalır, DELETE davranışı (bulgu 4), upsert'in iki yolu, `authenticated` app_config'e yazamaz (RLS, 0 satır), `anon` plan/davet fonksiyonlarını çağıramaz, 0018 sonundaki GERİ DÖNÜŞ bloğu satır satır hatasız çalışır → ücretsiz takvim, tetikleyici ve `skor-invite-recount` kalkar; ardından 0017 tekrarı, `invite_try_activate` düşürülmesi, istemcinin `api_paid()` yedeği ve 0018'in yeniden uygulanması.
- `e2e/daystrip_ui.mjs`: ücretli futbolda 9 gün, sayfa yatay taşmaz, x1,3 yazıda gün düğmelerinde kırpılma/sarma yok, +7 seçilince görünür alanda; NBA 3 gün, futbolda +5 seçiliyken NBA'e geçince Bugün; "Canlı" filtresinde tazelik notu spora göre; `?paid=0` futbol 3 gün + "~30 dk". (Not: RN-web `accessibilityState.selected`'ı `aria-selected` olarak yazmıyor; seçili gün başlık rengiyle doğrulanır. Native'de sorun değil.)

### Ücretli plan anahtarı — simülasyon (kod + PGlite)

Dört durum (DB = `app_config.api_paid`, S = secret `API_FOOTBALL_PAID`):

| DB | S | Cron (futbol) | Edge davranışı | API isteği | Sonuç |
|---|---|---|---|---|---|
| false | 0 | `*/30 12-22`, `0 9` (0004 ile birebir) | ücretsiz yol | bugünkü gibi | güvenli |
| false | 1 | aynı | gövdede cadence yok → her çağrı çalışır; ücretli yol (toplu `ids=`, 9 gün fikstür) | ~22 canlı çağrı/gün | **fırtına yok**. Ama "maç başladı" penceresi 5 dk, senkron 30 dk → bildirimler çoğunlukla kaçar (bulgu 6). Kısa tutulmalı. |
| true | 0 | `* 9-23`, `0 3,15` + `"cadence":"paid"` | canlı: yalnız :00/:30 (12–22 UTC) çalışır = 22/gün (doğrulandı, +60 sn pg_net gecikmesinde de 22). **Fikstür: 03:00 ve 15:00 hiçbir zaman ücretsiz dilim (09:00) değil → fikstür senkronu hiç çalışmaz** (bulgu 3) | canlı ücretsizle aynı | fırtına yok, ama yeni maçlar gelmez; istemci 9 gün gösterir |
| true | 1 | dakikalık | ücretli yol | bütçe aşağıda | hedef durum |

- NBA: `apply_football_sync_schedule` yalnız `skor-sync-live` / `skor-sync-schedule`'a dokunur; NBA işleri ve `skor-sync-cleanup` değişmiyor (PGlite 6c + yeni test). Yeni kodda NBA yalnız `API_NBA_PAID`'i okur (kaynak tarama testi). **Risk 1**: üretimde hâlâ eski (HEAD) `sync-nba` çalışıyorsa secret, deploy'dan ÖNCE açılırsa NBA bekçisi kapanır (bulgu 2). **Risk 2**: eski migration notları (`0006`/`0007` `cron.alter_job`) `nba-sync-live`'ı dakikalık yaptırır (bulgu 1).
- Tetikleyici: INSERT ✔, UPDATE ✔ (değer aynıysa no-op; jobid değişmez), upsert'in iki yolu ✔, DELETE ✘ (bulgu 4). `'true'::jsonb` gerekir; `'"true"'` (metin) ve `1` "cannot cast jsonb … to type boolean" ile güncellemeyi geri alır (güvenli, gürültülü hata). `'null'` → ücretsiz.
- 0018 tekrar (api_paid true iken) → takvim ücretli kalır, iş adları tekil. Geri dönüş bloğu PGlite'ta hatasız.
- pg_cron kullanımı: `cron.unschedule(jobid bigint)` + `cron.schedule(name, …)` Supabase pg_cron 1.6'da geçerli; fonksiyon security definer (sahibi `postgres`) olduğundan işler `postgres` kullanıcısıyla kurulur (`call_edge_function` vault okur). `cron.alter_job` 0018'de kullanılmıyor (doğru: iş adı + gövde birlikte değişiyor).
- Secret'lar modül yüklenirken okunur (`paidFlags.ts:30`): sıcak Edge örnekleri eski değeri birkaç dakika tutabilir → secret değişikliğinden sonra `deploy:functions` şart (prosedürde var).

### İstek bütçesi (koddan; 7.500/gün, 300/dk)

Takip edilen 16 lig (`apiFootball.ts:17`), hepsi Avrupa saatlerinde. En kötü cumartesi (~50–60 maç, 14:30–17:00 UTC arası 20+ maç aynı anda):

| Kalem | Kod | İstek/gün |
|---|---|---|
| Canlı liste `/fixtures?live=all` | `sync-matches:115`, `* 9-23` = 900 çağrı | 900 |
| Canlı detay `ids=` (20/istek) | `sync-matches:198,201`; canlı/biten maç olan dakikalar ~11:00–22:45 (~705 dk), >20 maç ~180 dk +1 | ~885 |
| Devre arası raporu | `generate-halftime:49`, maç başına 1 | ~60 |
| Maç önü raporu | `generate-preview`: ilk 11 ≤4 (0016) + sakatlık 1 + `team&last` 2 + `ids=` 1 | ≤ ~8/maç → ≤ ~480 |
| Fikstür | `0 3,15` × 9 gün + biten maç zenginleştirme | ~25 |
| Puan durumu | API'den çekilmiyor | 0 |
| Akıllı alarm | `runFootballAlerts` — ek istek yok | 0 |
| **Toplam** | | **~2.350 (tavan ~3.000)** |

300/dk: dakikalık iş en çok 1 + ⌈canlı/20⌉ ≈ 3 istek; maç önü raporları talep başına sınırlı (maç başına 10 dk arayla 4). Pratik tepe < 100/dk. Bütçe rahat. Ancak ücretli bekçi (`quota.ts:66`) hiçbir zaman durdurmuyor; `FOOTBALL_QUOTA_RESERVE=500` ücretli yolda etkisiz (bulgu 7).

### 0018 güvenlik

- Tüm yeni/değişen fonksiyonlar `security definer` + `search_path = ''` (zincir testi bölüm 4: search_path'siz definer yok).
- Yetkiler: `api_paid_for` → authenticated + service_role (anon kapalı; istemci önce anonim oturum açıyor). `apply_football_sync_schedule`, `on_api_paid_change`, `invite_try_activate`, `invite_recount_held`, `admin_invite_leaderboard` → anon/authenticated kapalı (PGlite'ta "permission denied"). service_role varsayılan yetkiyle çağırabilir (kabul edilebilir).
- `app_config` RLS açık, politika yok → istemci planı değiştiremez (doğrulandı).
- `invite_try_activate`: kural 0017 ile aynı; 5/24 saat sınırı davet eden başına advisory kilitle sıralı; `update … where invite_active_at is null` + `found` çift aktiflemeyi önler. Kilit yalnız aralık şartını geçenlerde alınır → saatlik turda kilit sayısı küçük.
- `invite_recount_held` maliyeti: son 60 günde kod girip aktif olmamış davetliler × (profil + `user_activity_days` PK aralığı) — indeksli; 10 bin davetlide bile milisaniyeler. API kotası 0.

### Play hazırlığı (yeniden kontrol)

- `expo config --type introspect`: `READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE`, `SYSTEM_ALERT_WINDOW` → `tools:node="remove"` ✔. Ana manifestte `INTERNET`, `VIBRATE`; `POST_NOTIFICATIONS` expo-notifications kütüphane manifestinden gelir (beklenen).
- `eas.json` production: `app-bundle` ✔, `autoIncrement` + `appVersionSource: remote` ✔, `channel/environment: production` ✔; submit `internal` + `draft` ✔ (ilk yükleme Play Console'dan elle yapılmalı — API ile ilk sürüm yüklenemez).
- Açık kalan (Döngü 7): `android:allowBackup="true"`; imza anahtarı; gizlilik politikası.

### Bulgular

1. **YÜKSEK** — Eski "ücretli plana geçince" notları NBA kotasını yakar ve tetikleyiciyi atlar. `supabase/migrations/0007_alerts.sql:123-127`, `0006_halftime.sql:212-216`, `0002_pipeline.sql:78-79`, `GELISTIRMELER.txt:1021-1024` ("0006/0007 sonundaki cron.alter_job satırları … sync-nba deploy"), `docs/inovasyon-onerileri.md:135-142`. Senaryo: kullanıcı Pro'ya geçerken bu notları izler. `nba-sync-live` `* 23,0-6` olur = 480 çağrı/gece. `sync-nba` canlı modu her çağrıda koşulsuz 1 istek atar (`sync-nba/index.ts:92`) → NBA 100/gün ~01:40 UTC'de biter; o gece ve ertesi gün NBA verisi durur. `skor-sync-live`'a `alter_job` da cadence'siz eski gövdeyi dakikalık yapar (ikinci emniyet devre dışı) ve sonraki `api_paid` değişikliğinde tetikleyici tarafından ezilir. Düzeltme: bu notları silin ya da "Pro geçişi yalnız 0018 prosedürüyle; `nba-sync-live`'a DOKUNMAYIN" ile değiştirin.
2. **ORTA** — 0018 başlığındaki sıra (`0018_pro_api.sql:8-10`: önce secret (2), sonra deploy (3)). Üretimde bayrak ayrımından önceki kod çalışıyorsa (HEAD'de `_shared/nbaApi.ts:17` ve `sync-nba/index.ts:18` `API_FOOTBALL_PAID` okur) secret açıldığı an NBA bekçisi `hasNbaQuota` → hep true, 6,5 sn bekleme yok. Kutu skoru geri doldurması sınırsız çalışır; 20:00 UTC fikstür ya da 23–06 UTC canlı işine denk gelirse NBA kotası biter. Düzeltme: sıra "deploy (bayraklar kapalıyken, davranış aynı) → secret → deploy". Aşağıdaki doğrulanmış prosedür bunu uygular. Başlıktaki sıra güncellenmeli.
3. **ORTA** — DB ücretli + secret kapalı iken fikstür senkronu hiç çalışmıyor. `_shared/syncUtils.ts:99` (`schedule` yalnız 09:00) + `0018_pro_api.sql:47` (`0 3,15`). Senaryo: adım 7, adım 5'ten önce yapılır ya da geri dönüşte önce secret kapatılır. Canlı istekler doğru biçimde ücretsiz dilime iner (22/gün, doğrulandı), ama 03:00/15:00 çağrıları hep atlanır. Yeni maçlar gelmez, takım takibi yeni maçlara bağlanmaz, istemci boş 9 gün gösterir. `tests/syncUtils.test.ts:121` bu davranışı sabitliyor. 0018 başlığı (satır 14-15) "ikinci emniyet" diyerek bunu gizliyor. Düzeltme: `shouldRunSync`'te `cadence==='paid'` + secret kapalıyken `schedule` modunu her zaman çalıştırın (ücretsiz 3 gün = 3 istek, günde 2 kez = 6; 100/gün içinde) ya da ücretli takvimi `0 3,9,15` yapın. Testi güncelleyin.
4. **DÜŞÜK** — Tetikleyici DELETE'i dinlemiyor (`0018_pro_api.sql:71-73`). `api_paid` satırı silinirse cron ücretli kalır, `api_paid_for` false döner. Secret açıksa ücretli tempo sürer ve istemci ücretsiz arayüz gösterir. PGlite'ta doğrulandı. Düzeltme: `after insert or update or delete` + `coalesce(new.key, old.key)`, ya da "satırı silmeyin" notu.
5. **DÜŞÜK** — Açılıştan sonra +2…+7 günler boş. İstemci 9 günü hemen gösterir, fikstür ise ilk `0 3,15` çağrısında gelir (12 saate kadar). Düzeltme: geçişten hemen sonra elle fikstür çağrısı (prosedür adım 9) ya da tetikleyici ücretliye geçerken `call_edge_function('sync-matches', '{"mode":"schedule","cadence":"paid"}')` çağırsın.
6. **DÜŞÜK** — Secret açık + DB ücretsiz aralığında "maç başladı" bildirimleri kaybolur. `sync-matches/index.ts:128` pencereyi `PAID`'den alır (5 dk), cron ise 30 dk'lık. Maçlar :00/:30'da başlar; o anki çağrıda henüz NS, sonraki çağrıda dakika 30 > 5. Aynısı geri dönüşte R1→R2 arasında olur. Düzeltme: pencereyi gövdedeki cadence'e göre seçin (`cadence==='paid'` → 5, yoksa 35) ya da aralığı dakikalarla sınırlı tutun (prosedür).
7. **DÜŞÜK** — Ücretli planda kota freni yok. `_shared/quota.ts:66` `paid → true`. 0018 başlığı (satır 9) `FOOTBALL_QUOTA_RESERVE=500` öneriyor, ama bu değer ücretli yolda etkisiz. Bütçe ~2,4k/7,5k olduğu için bugün sorun değil. Bir hata ya da döngü olursa 7.500'ün bitmesini durduracak bir şey yok, gün içi tüm futbol verisi durur. Düzeltme: ücretli yolda da başlıktaki kalanı rezervle karşılaştırın (`rem === null || rem - needed >= reserve`).
8. **DÜŞÜK** — `FIXTURE_DAYS_AHEAD` < 7 verilirse istemci yine 9 gün gösterir (`src/lib/days.ts:16` sabit), son günler boş kalır. Düzeltme: secret'ı tanımsız bırakın (prosedürde) ya da istemci sınırı `app_config`'ten okusun.
9. **DÜŞÜK** — `findBannedShareTerms` (yalnız test yardımcısı; çalışma anını etkilemez), `src/lib/share.ts:300-302`. Yanlış negatifler (doğrulandı): ünsüz yumuşaması / ünlü düşmesi "canlılığı", "kesinliği", "bahsi", "bahse"; ayrıca "resmen", "kazandırıyor", "resmîleşti". Yanlış pozitifler: `ignore` yalnız takım adlarını kapsıyor. Oyuncu soyadları ("Mehmet Kazancı", "Ali Ödül") ve takip dışı kulüpler ("ASM Oran") yakalanıyor. Sorunsuz geçenler: Oranje, Canlıspor, Kazanspor, Rubin Kazan / RUBIN KAZAN, MC Oran, Orange Vélodrome, Karl-Anthony Towns, Alperen Şengün, "Kazanan", "Tahminen", "Kesintisiz", "Orantılı", Bodø/Glimt, Qarabağ. Düzeltme: SUFFIX'e `lığ|liğ|luğ|lüğ` + iyelik, terimlere `bahs`, `resmen`, `kazandırıyor`; testlerde golcü adlarını da `ignore`'a geçin.
10. **DÜŞÜK** — Plan bilgisi oturum boyunca önbellekte (`src/hooks/useApiPaid.ts:7`). Açık uygulamalar geçişten sonra 3 günü, geri dönüşten sonra 9 günü uygulama yeniden başlayana kadar gösterir. Düzeltme: gerek yok, ama geri dönüşte bilinmeli (prosedür notu); istenirse uygulama ön plana dönünce yenilensin.

Regresyon yok: tazelik notu spora göre doğru, NBA 3 gün, 360 px/x1,3'te şerit temiz; alarm/maç önü/devre arası e2e'leri geçti.

### Ücretli plan geçiş prosedürü — doğrulanmış sıra

Kural: hiçbir an **DB ücretli + secret kapalı** durumunda kalınmaz (fikstür durur, bulgu 3). **Secret açık + DB ücretsiz** aralığı dakikalarla sınırlı tutulur (istek fırtınası yok, yalnız "maç başladı" bildirimi kaçar). Adımlar 5–8 NBA işlerinin çalışmadığı **07:00–19:30 UTC (10:00–22:30 TSİ)** arasında, :00/:30'dan uzak bir dakikada yapılır. `0002`/`0006`/`0007` içindeki `cron.alter_job` notları **asla** çalıştırılmaz; `nba-sync-live`'a dokunulmaz.

Hazırlık (bugün, ücretsiz planda; davranış değişmez):
1. Secret kontrol: `API_FOOTBALL_PAID` ve `API_NBA_PAID` tanımsız ya da `0`. `FIXTURE_DAYS_AHEAD` tanımsız.
2. `npm run deploy:functions`. Bayrak ayrımlı kod üretime çıkar; bayraklar kapalı olduğu için istek sayısı aynı kalır. 7 fonksiyonun hepsi "Deployed" olmalı. `sync-nba` başarısızsa DUR.
3. SQL Editor'de `0018_pro_api.sql`'i çalıştırın. Doğrulama:
   `select jobname, schedule from cron.job order by 1;` → `skor-sync-live */30 12-22 * * *`, `skor-sync-schedule 0 9 * * *`, `nba-sync-live */30 23,0-6 * * *`, `nba-sync-schedule 0 20 * * *`, `skor-invite-recount 20 * * * *`.
4. OTA: `npm run update:prod` (istemci `api_paid_for`'u okur; false iken 3 gün).

Geçiş (Pro aboneliği aktif olduktan sonra):
5. `/status` (kotaya sayılmaz): `plan` Pro, `limit_day` 7500. Değilse DUR.
6. Secret: `API_FOOTBALL_PAID=1` (tam olarak `1`), `FOOTBALL_QUOTA_RESERVE=500`. `API_NBA_PAID` tanımsız/0 kalır. `FIXTURE_DAYS_AHEAD` tanımlanmaz.
7. `npm run deploy:functions` (sıcak örnekler yeni bayrağı okusun). Hemen ardından adım 8.
8. `update public.app_config set value = 'true'::jsonb, updated_at = now() where key = 'api_paid';` (`'"true"'` DEĞİL; yanlış biçim hata verir ve hiçbir şey değişmez.)
9. Doğrulama: `select jobname, schedule, command from cron.job where jobname like 'skor-sync-%' or jobname like 'nba-%' order by 1;` → `skor-sync-live * 9-23 * * *` + `"cadence":"paid"`, `skor-sync-schedule 0 3,15 * * *` + `"cadence":"paid"`. NBA satırları DEĞİŞMEMİŞ olmalı.
10. Fikstürü hemen doldurun (bulgu 5): `select public.call_edge_function('sync-matches', '{"mode":"schedule","cadence":"paid"}'::jsonb);` (9 gün = 9 istek).
11. 10 dk sonra: Edge loglarında `sync-matches live ok` her dakika, `skipped` YOK. `quota` alanı ve `/status` `current` dakikada ~2–3 artıyor. `sync-nba` logunda 6,5 sn bekleme sürüyor (NBA ücretsiz). Uygulamayı yeniden başlatın: futbolda 9 gün ve "sık güncellenir" notu görünmeli.

Geri dönüş (Pro'dan ücretsize):
- R1. `update public.app_config set value = 'false'::jsonb, updated_at = now() where key = 'api_paid';` → tetikleyici 0004 takvimine döner. Adım 9'daki sorguyla `*/30 12-22` / `0 9` ve gövdede cadence olmadığını doğrulayın.
- R2. Hemen: secret `API_FOOTBALL_PAID=0` (ya da silin) → `npm run deploy:functions`. Sıra önemli: önce secret kapatılırsa bulgu 3 durumuna düşülür.
- R3. Gerekirse 0018'in tamamı: dosya sonundaki GERİ DÖNÜŞ bloğu sırasıyla (PGlite'ta hatasız). Ardından `0017_growth_invites.sql` tekrar, sonra `drop function if exists public.invite_try_activate(uuid);`. İstemci `api_paid()` yedeğine düşer.
- Açık uygulamalar yeniden başlayana kadar 9 günü gösterebilir (bulgu 10). +2…+7 günler eski fikstürle kalır.

KRİTİK/YÜKSEK/ORTA SAYISI: 3 (kritik 0, yüksek 1, orta 2; düşük 7). Yüksek ve ortalar geçiş prosedürüyle ilgili; yukarıdaki sıra izlenirse üçü de tetiklenmez. Kod düzeltmesi önerisi: bulgu 1 (notları silmek) ve bulgu 3 (`shouldRunSync` schedule).

Yapan / zaman: test ajanı (kalite döngüsü 8), 2026-11-18 20:46 TSS

### Durum (geliştirici, Döngü 8 — GELISTIRMELER 3.35)

Not: 0018 üretimde uygulandı (Döngü 7 içeriği). 0018'de yalnız yorumlar değişti; Döngü 8 SQL'i yeni `supabase/migrations/0019_paid_switch_safety.sql` dosyasında. Kontrol listesi: `docs/ucretli-gecis.md`.

1. **Durum:** Düzeltildi. `cron.alter_job` notları 0002, 0003, 0004, 0006, 0007, 0011'den kaldırıldı (yalnız yorum satırları; uygulanmış SQL anlamı aynı). Yerine "Ücretli geçiş: yalnız 0018 prosedürü (docs/ucretli-gecis.md; 0019 gerekir); nba-sync-live'a dokunmayın." GELISTIRMELER 3.x alarm notu, 3.34 sıra, §8 B ve `docs/inovasyon-onerileri.md` §0.7 taslağı (alter_job'lu eski 0018) + F12b notu güncellendi.
2. **Durum:** Düzeltildi. `0018_pro_api.sql` başlığı (yorum) doğrulanmış sırayı yazar: deploy (bayraklar kapalı) → 0018+0019 → OTA; /status → secret → deploy → app_config; doğrulama; geri dönüş R1 → R2 → R3.
3. **Durum:** Düzeltildi. `syncUtils.shouldRunSync`: `schedule` modu her zaman çalışır (DB ücretli + secret kapalı → ücretsiz yol, 3 gün, günde 2 × 3 = 6 istek). Canlı yine 22/gün. `tests/syncUtils.test.ts` güncellendi + gün simülasyonu; PGlite: cron takvimi × `shouldRunSync` → canlı 22, fikstür 2.
4. **Durum:** Düzeltildi (0019). Tetikleyici `after insert or update or delete`; `api_paid` silinince ücretsiz takvim. PGlite doğruladı (gövdede cadence yok, çağrı yok).
5. **Durum:** Düzeltildi (0019). Ücretliye geçişte tetikleyici `call_edge_function('sync-matches', {"mode":"schedule","cadence":"paid"})` çağrısını bir kez kuyruğa alır. Aynı değer, ücretsize dönüş ve silme çağrı almaz. Çağrı hatası plan geçişini geri almaz. Prosedür adım 10 artık doğrulama (+ gerekirse elle).
6. **Durum:** Düzeltildi. `isMinutelyCadence(PAID, cadence)`: 5 dk yalnız secret açık + `"cadence":"paid"` iken; diğer durumlarda 35 dk (`sync-matches` `syncLive(minutely)`).
7. **Durum:** Düzeltildi. `quota.allows` ücretli planda da `kalan − gerekli ≥ rezerv` (ücretsiz davranış aynı). Ücretli yolda canlı maç detayı (`ids=`) `hasQuotaForOptional(⌈n/20⌉)` ile; rezervin altında yalnız biten maçlar çekilir. `tests/quota.test.ts`.
8. **Durum:** Düzeltildi (0019 + istemci). Tek kaynak `app_config.fixture_days_ahead` (varsayılan 7) + `fixture_days_ahead()` (1…7). `sync-matches` bunu okur; 0019 yoksa eski secret. İstemci `useFixtureDaysAhead` + `dayOffsetsFor(paid, ahead)`. `e2e/daystrip_ui.mjs` `?days=3` → 5 gün.
9. **Durum:** Düzeltildi. SUFFIX'e `lığ|liğ|luğ|lüğ`; `TERM_FORMS` (bahis → bahs; resmi → resmen + resmileş…; resmî → resmîleş…; kazandırır → kazandır…); izin listesine `asm oran`. Soyadlar `ignore` ile (yeni test). Döngü 8'in "sorunsuz geçenler" listesi ve "bahsetti / bahsedilen" temiz.
10. **Durum:** Düzeltildi. `useApiPaid` / `useFixtureDaysAhead`: tek `AppState` dinleyicisi; ön plana dönüşte önbellek boşalır, açık ekranlar yeniden sorar.

Kapılar (geliştirici): `tsc` 0, `eslint src` 0, `npm run test:functions` 138/138, `deno check */index.ts` 7/7, PGlite `0017` 78 OK, `0018_paid_switch` 47 OK, zincir (0001→0019) 84 OK, `npm run e2e` 16/16 (daystrip_ui zincirde, 15/15), `narrow_ui` geçti.

Durum: 10/10 kodda kapatıldı.

Yapan / zaman: geliştirici ajanı (kalite döngüsü 8), 19 Kas 00:58 TSS

## Döngü 9

Yapan / zaman: test ajanı (kalite döngüsü 9), `date`: Thu Nov 19 01:15:44 TSS 2026

Kapsam: Döngü 8 değişiklikleri (GELISTIRMELER 3.35) — `docs/ucretli-gecis.md` (kullanıcı gözüyle, harfiyen), 0019 (DELETE tetikleyicisi, ücretliye geçişte tek fikstür çağrısı, `fixture_days_ahead`), `shouldRunSync` / `isMinutelyCadence`, ücretli planda `quota.allows` rezervi, sync-matches detay freni, istemci `useFixtureDaysAhead` / `dayOffsetsFor` / `useApiPaid` AppState yenilemesi, `findBannedShareTerms` eklemeleri, uygulanmış migration'larda yorum düzenlemeleri. Uygulama kaynağına dokunulmadı; yalnız test eklendi.

### Kapılar

| Kapı | Sonuç |
|---|---|
| `npx tsc --noEmit` | 0 hata |
| `npx eslint src` | 0 hata |
| `npm run test:functions` | 138 geçti / 0 kaldı |
| `deno check */index.ts` | temiz (7/7) |
| PGlite `0017_growth_invites` | 78 OK / 0 FAIL |
| PGlite `0018_paid_switch` | 47 OK / 0 FAIL |
| PGlite `chain_0001_0017` (0001→0019) | 84 OK / 0 FAIL |
| PGlite **yeni** `0019_runbook` | 35 OK / 0 FAIL |
| `npm run e2e` (:8084) | 16/16 betik geçti |
| `node e2e/narrow_ui.mjs` | geçti |

### Uygulanmış migration'lar: yalnız yorum mu?

- 0002, 0003, 0004, 0006, 0007, 0011: HEAD ile karşılaştırıldı. `--` yorumları ve boş satırlar çıkarıldıktan sonra içerik **birebir aynı**. Yalnız yorum satırları değişmiş; sonuna yorum eklenmiş SQL satırı yok.
- 0018: git'te yok (0015–0019 izlenmiyor). Döngü 7 kopyası da bulunamadı, bu yüzden metin karşılaştırması yapılamadı. Dolaylı kanıt: Döngü 8 raporundaki satır numaraları (`:47` → şimdi 61, `:287` → şimdi 301) başlığın 14 yorum satırı büyüdüğüyle tutarlı. Döngü 7'nin `0018_paid_switch` davranış testi değişmeden geçiyor. Bkz. bulgu 6.

### Yeni test: `supabase/sql-tests/0019_runbook.pglite.mjs`

Başlangıç üretim durumudur: 0001–0018 uygulanmış, `api_paid = false`. Test önce 0019'u iki kez çalıştırır (A3). Sonra `docs/ucretli-gecis.md` içindeki 11 ```sql bloğunu **dokümandan okuyarak** sırayla çalıştırır: A4, B8, B9, B10, Notlar, R1, R3 (0019 satırları → 0018 GERİ DÖNÜŞ → 0017 tekrar → `invite_try_activate` drop). Sonuçlar:
- Dokümandaki bütün SQL kopyala-yapıştır ile hatasız çalışıyor. A4, B9 ve R1'de beklenen takvim, gövde ve tetikleyici bitleri doğru.
- B8 fikstür çağrısını tam bir kez kuyruğa alıyor. Aynı değer ve R1 ise çağrı kuyruğa almıyor.
- `api_paid` satırı silinince takvim ücretsize dönüyor. 0018 tekrarı ve ardından 0019 tekrarı ücretli takvimi koruyor.
- R3 sonunda yalnız `api_paid()` kalıyor, tetikleyici yok ve takvim 0004 hâlinde.
- Sorunlar SQL'de değil; doğrulama metinlerinde ve secret adımlarında (aşağıda).

### Bulgular

1. **YÜKSEK** — Geri dönüş `FOOTBALL_QUOTA_RESERVE=500`'ü kaldırmıyor. Ücretsiz planda isteğe bağlı futbol çekimleri kalıcı olarak durur. B6 bu secret'ı ekler, ama R2 yalnız `API_FOOTBALL_PAID=0` der. Rezerv plandan bağımsız tek bir env değeridir (`_shared/apiFootball.ts:58`, `hasQuotaForOptional` `:61`). `quota.allows` artık iki planda da `kalan − gerekli ≥ rezerv` ister (`_shared/quota.ts:66-69`). Ücretsiz planda kalan ≤ 100 < 500 olur ve `primeQuota` /status ile kalanı öğrenir. Bu yüzden şunlar hep atlanır: maç önü raporu (`generate-preview/index.ts:92,102`), devre arası kuyruğu (`sync-matches/index.ts:148`) ve biten maç tekli detayı (`:173`, `apiFootball.ts:127`). Hata yoktur; özellikler sessizce kaybolur. **Düzeltme:** R2'ye şunu ekleyin: "`FOOTBALL_QUOTA_RESERVE` secret'ını silin (varsayılan 6), sonra deploy."
2. **ORTA** — B5 komutu Windows PowerShell'de çalışmıyor ve anahtar tanımsız. PowerShell 5.1'de `curl`, `Invoke-WebRequest` takma adıdır. Doğrulandı: `Cannot bind parameter 'Headers'. Cannot convert the "x-apisports-key: " value ...` (istek gönderilmedi). `$API_FOOTBALL_KEY` yerelde hiçbir yerde tanımlı değil (`.env` ve `.env.example` içinde yok). Anahtar yalnız Supabase secret'ıdır. Kullanıcı B5'i geçemez ya da boş anahtarla "plan Pro değil" sanıp durur. **Düzeltme:** `curl.exe -s https://v3.football.api-sports.io/status -H "x-apisports-key: <API_FOOTBALL_KEY değeriniz>"` yazın. Anahtarın nereden alınacağını belirtin (API-Football panosu).
3. **ORTA** — A4'ün ikinci bloğu 3 ifade içeriyor. Supabase SQL Editor yalnız son ifadenin sonucunu gösterir. Kullanıcı yalnız `app_config` satırlarını görür. "Tetikleyicide üçü de true" ve "`fixture_days_ahead()` = 7" beklentileri ekranda doğrulanamaz. PGlite'ta üç sonuç da doğru. **Düzeltme:** Üç sorguyu üç ayrı blok yapın ya da tek `select` içinde birleştirin.
4. **ORTA** — B10'un beklenen çıktısı doğrulanamaz ve yanıltıcı. Logdaki `scheduled` gün ya da istek sayısı değil, upsert edilen **maç satırı** sayısıdır (`sync-matches/index.ts:110`). Log gün bilgisi taşımaz. Biten maç zenginleştirmesi (`ids=` partileri) yüzünden istek sayısı 9'dan fazla olabilir. `net._http_response` sorgusunda URL yok. B8'den 1–2 dk sonra dakikalık canlı çağrılar da 202 döner. "Çağrı yok / hata verdi" ayrımı bu sorguyla yapılamaz ve beklenen `status_code` (202) yazılmamış. **Düzeltme:** Beklenen şunlar olsun: `schedule ok` logu ve `"skipped":[]`. Ek olarak `public.matches` içinde `kickoff_at` İstanbul gününe göre sayım (+2…+7 günlerde satır var mı). `net._http_response` için "hepsi 202" yazın.
5. **ORTA** — B11 kontrolleri Kural 3'ün saat aralığıyla çelişiyor. Kural 3 adım 5–8'e 07:00 UTC'den izin verir. Ücretli canlı iş yalnız `* 9-23` UTC'de çalışır. B8 07:00–08:50 UTC'de yapılırsa 10 dk sonra hiç `live ok` olmaz. Kullanıcı bunu arıza sanar. "sync-nba logunda 6,5 sn bekleme" kontrolü de yapılamaz: NBA işleri 07:00–19:30 UTC'de hiç çalışmaz (Kural 3'ün kendisi bunu söyler), bekleme de loglanmaz (`_shared/nbaApi.ts:43`). Canlı maç yoksa "/status dakikada 2–3 artar" beklentisi 1'dir. **Düzeltme:** Pencereyi 09:00–19:30 UTC yapın. NBA kontrolü yerine "B9'da nba-* değişmedi" yazın. Artışı "maç yokken 1, canlı maç varken 2–3" diye yazın.
6. **DÜŞÜK** — Üretimde uygulanmış 0015–0018 git'te izlenmiyor. Bu yüzden "0018'de yalnız yorum değişti" iddiası metin olarak doğrulanamadı; yalnız dolaylı kanıt var (yukarıda). Uygulanmış SQL sürüm kontrolünde değil. **Düzeltme:** 0015–0019'u commit'leyin. Sonraki döngüde `git diff` ile karşılaştırılabilsin.
7. **DÜŞÜK** — A4 "Beklenen satırlar" 5 iş listeliyor, ama sorgu 8 satır döndürür. Fazladan dönenler: `skor-maintenance` (30 4), `skor-sync-cleanup` (15 23), `skor-growth-cleanup` (40 4). B9'daki `like 'skor-sync-%'` da listede olmayan `skor-sync-cleanup`'ı döndürür. Harfiyen okuyan kullanıcı fazla satırı hata sanabilir. **Düzeltme:** "Ek olarak şu satırlar görünür ve değişmez: …" cümlesini ekleyin.

Sorunsuz doğrulananlar:
- 0019 idempotent; `api_paid` false iken 0 çağrı.
- Tetikleyici bitleri (4/8/16) doğru.
- `old.value is distinct from 'true'` mantığı doğru.
- Geri dönüş sırası (R3) hatasız; 0017 tekrarı çalışıyor.
- İstemci tarafı doğru: 0019 yokken `fixtureDaysAhead` → 7; `api_paid_for` yokken `api_paid()` yedeği; `dayOffsetsFor` 1…7 kırpar.
- `shouldRunSync`: `schedule` her zaman çalışır. `isMinutelyCadence`: yalnız secret + cadence ile.
- `fixture_days_ahead`: authenticated ve service_role çalıştırabilir, anon çalıştıramaz.
- `findBannedShareTerms` yoklaması doğru: "CANLI SKOR", "İDDAA", "oranında" yakalanıyor; "kazanamadı", "Anlıyorum", "Kadro kesinleşti" temiz.

### Karar

**ucretli-gecis.md olduğu gibi uygulanabilir: HAYIR**

Geçiş SQL'i (A3, B8, B9, R1, R3) harfiyen doğru çalışıyor. Engelleyenler şunlar:
- Bulgu 1: geri dönüş ücretsiz planı bozar.
- Bulgu 2: B5 Windows'ta çalışmaz.
- Bulgu 3–5: doğrulama adımları yazıldığı gibi gözlenemez.

Bulgu 1–5 düzeltildikten sonra EVET.

KRİTİK/YÜKSEK/ORTA SAYISI: 5 (0 kritik, 1 yüksek, 4 orta) · düşük: 2

### Durum (geliştirici, Döngü 9 — GELISTIRMELER 3.36)

Yapan / zaman: geliştirici ajanı (döngü 9), `date`: Thu Nov 19 01:29:58 TSS 2026

- Bulgu 1 (yüksek) — **Düzeltildi (kod).** Rezerv plana göre: `quota.footballOptionalReserve(paid, FOOTBALL_QUOTA_RESERVE, FOOTBALL_QUOTA_RESERVE_PAID)`. Ücretli → `FOOTBALL_QUOTA_RESERVE_PAID` (varsayılan 500); ücretsiz → `FOOTBALL_QUOTA_RESERVE` (varsayılan 6, en fazla 50). Unutulmuş eski `FOOTBALL_QUOTA_RESERVE=500` ücretsiz planı artık kilitlemez. B6 rezerv secret'ı ayarlamaz; A1 ve R2'ye "eski `FOOTBALL_QUOTA_RESERVE` tanımlıysa silin" eklendi; Kural 7. Deno testi eklendi (plan × env × kırpma).
- Bulgu 2 (orta) — **Düzeltildi.** B5: PowerShell `Read-Host` + `curl.exe`, bash `read -rs` + `curl`; anahtar panodan, dosyaya/geçmişe yazılmaz; beklenen alanlar `"plan":"Pro"`, `"active":true`, `"limit_day":7500`; Free / token hatası → DURUN.
- Bulgu 3 (orta) — **Düzeltildi.** A4 ikinci blok tek `select` (5 sütun, tek satır). Kılavuzdaki her doğrulama bloğu tek ifade (PGlite kontrol eder).
- Bulgu 4 (orta) — **Düzeltildi.** B10: log biçimi ve alan anlamları (`scheduled` = maç satırı), `"skipped":[]`, `quota` ≈ 7.4xx; gün farkına göre futbol maçı sayımı (B8 öncesi en büyük 1, sonra 2…7); `net._http_response` sorgusu kaldırıldı (gerekçesiyle); elle çağrı koşulu.
- Bulgu 5 (orta) — **Düzeltildi.** Kural 3: 09:00–19:30 UTC. B11: `live ok` dakikada bir; `/status` maç yokken +1/dk, canlı maçta 2–3/dk; NBA log kontrolü yerine tek `select` (`nba_live`, `nba_schedule`, `nba_api_paid`).
- Bulgu 6 (düşük) — **Açık (kullanıcı).** 0015–0019 commit'i kullanıcının kararı; commit yapılmadı. 0018 başlık yorumu hâlâ `FOOTBALL_QUOTA_RESERVE=500` der; uygulanmış dosyaya dokunulmadı, geçerli kaynak `docs/ucretli-gecis.md`.
- Bulgu 7 (düşük) — **Düzeltildi.** A4 tam 8 satırlık tablo; B9 tam 5 satırlık tablo (`skor-sync-cleanup` dahil). PGlite tabloları dokümandan okuyup sorgu sonucuyla sıra dahil karşılaştırır.

Kapılar: `npx tsc --noEmit` 0 hata · `npx eslint src` 0 hata · `npm run test:functions` 139 geçti / 0 kaldı · `deno check */index.ts` temiz (7/7) · PGlite `0017_growth_invites` 78 OK, `0018_paid_switch` 47 OK, `chain_0001_0017` 84 OK, `0019_runbook` 44 OK (0 FAIL) · `npm run e2e` (:8084) 16/16 · `node e2e/narrow_ui.mjs` geçti.

### Döngü 9 — yeniden doğrulama

Yapan / zaman: test ajanı (kalite döngüsü 9, yeniden doğrulama), `date`: Thu Nov 19 01:32:05 TSS 2026

Doküman, Windows PowerShell 5.1 kullanan bir kişinin gözüyle adım adım yeniden okundu.

- **PGlite `0019_runbook`** (geliştiricinin güncellediği sürüm, 12 blok): hepsi OK.
  - Her SQL bloğu tek ifade (R3 hariç). Bulgu 3 kapandı.
  - A4 tablosu 8 satır, B9 tablosu 5 satır. Bulgu 7 kapandı.
  - B10 log biçimi kodla aynı (`"skipped":[]`).
  - Diğer PGlite testleri (0017, 0018_paid_switch, chain) exit 0. `test:functions` 139/139, `deno check` temiz.
- **B5 (bulgu 2):** PowerShell parser ile denetlendi. 0 sözdizimi hatası.
  - `curl.exe` `C:\WINDOWS\system32\curl.exe` olarak çözülüyor.
  - `"x-apisports-key: $k"` genişletilip tek argüman olarak geçiyor. Ağ isteği atılmadan echo ile kontrol edildi.
  - Anahtar yalnız `Read-Host` ile giriliyor; dosyaya yazılmıyor. bash sürümü de doğru.
- **Bulgu 1 (rezerv):** `footballOptionalReserve` artık plana göre seçiliyor (`_shared/quota.ts:47-54`, `apiFootball.ts:59-63`).
  - Ücretli planda yalnız `FOOTBALL_QUOTA_RESERVE_PAID` okunur (varsayılan 500).
  - Ücretsiz planda `FOOTBALL_QUOTA_RESERVE` okunur (varsayılan 6) ve **en fazla 50**'ye kırpılır.
  - Geri dönüşte unutulmuş `500`, 100/gün kotada isteğe bağlı çekimleri artık kalıcı durduramaz. B6 bu secret'ı artık hiç ayarlatmıyor.
  - Ücretsiz planı kalıcı kilitleyen başka yol bulunamadı. `FOOTBALL_STATUS_QUOTA_FLOOR` ayrı ve dokümanda ayarlatılmıyor.
- **Bulgu 4 ve 5:** B10 beklentileri koda uygun. Kural 3 penceresi 09:00–19:30 UTC; ücretli canlı iş bu pencerede her dakika çalışır.

Kalan (DÜŞÜK, engel değil):
- Kural 7 "rezerv secret'larını geri dönüşte değiştirmeyin" diyor; R2 ise "eski `FOOTBALL_QUOTA_RESERVE=500` varsa silin" diyor. İki talimat çelişiyor. Hangisi uygulanırsa uygulansın plan kilitlenmez, çünkü değer 50'ye kırpılır. Silinmezse ücretsiz planda isteğe bağlı çekimler kalan 50'nin altında durur. Öneri: Kural 7'ye "R2'deki eski 500 hariç" ekleyin.

**ucretli-gecis.md olduğu gibi uygulanabilir: EVET**

## Döngü 10

Yapan / zaman: test ajanı (kalite döngüsü 10), `date`: Wed Dec  9 18:58:39 TSS 2026

Kapsam: commit 72887a1 (GELISTIRMELER 3.37–3.38). Önce ödeme: `revenuecat-webhook`, `_shared/revenuecat.ts`, 0021_billing.sql (üretimde henüz uygulanmadı). Sonra istemci satın alma akışı (`purchases.ts`, `StorePaywall`, `billing.ts`), Install Referrer (`store.ts`, `installReferrer.ts`), değerlendirme isteği (`reviewPolicy.ts`), F7 / 0020, F5 ilk açılış ve native yapılandırma. Commit, push, deploy ya da üretim SQL'i yapılmadı. Secret okunmadı.

### Kapılar

| Kapı | Sonuç |
|---|---|
| `npx tsc --noEmit` | 0 hata |
| `npx eslint src` | 0 hata |
| `npm run test:functions` | 208 geçti / 0 kaldı (yeni `revenuecat_adversarial.test.ts`: 11 test) |
| `deno check */index.ts` | temiz (`revenuecat-webhook` dahil) |
| PGlite `0017_growth_invites` | 78 OK / 0 FAIL |
| PGlite `0018_paid_switch` | 47 OK / 0 FAIL |
| PGlite `0019_runbook` | 44 OK / 0 FAIL |
| PGlite `chain_0001_0017` (0001→0021) | 142 OK / 0 FAIL |
| PGlite **yeni** `0021_billing_adv` | 17 OK / 0 FAIL |
| `npm run e2e` (:8084) | 19/19 betik geçti |
| `node e2e/narrow_ui.mjs` | geçti |
| `npx expo config --type introspect` | `blockedPermissions` uygulanıyor (READ/WRITE_EXTERNAL_STORAGE, SYSTEM_ALERT_WINDOW `tools:node=remove`). runtimeVersion `appVersion` (1.1.0) |
| `npx expo-doctor` | 19/20. 9 paket SDK 58 yama sürümünün gerisinde (bulgu 9) |

Not: Playwright tarayıcısı scratchpad temizliğinde silinmişti. Yeniden kuruldu (`chromium-headless-shell`), sonra e2e çalıştırıldı.

### Doğrulanan güvenlik özellikleri (bulgu değil)

- **Kimlik doğrulama:** `REVENUECAT_WEBHOOK_AUTH` tanımsız, boş ya da 16 karakterden kısa ise her istek 401 alır. Karşılaştırma bayt düzeyinde ve sabit zamanlıdır. Yalnız uzunluk farkı sızar. Önek, sonek, çift boşluk, küçük harf `bearer` ve 512 karakterden uzun başlık reddedilir.
- **Tekrar / idempotency:** olay kimliği birincil anahtardır. Tekrar gelen olay `duplicate` döner ve profile dokunmaz.
- **Sıra dışı olay:** `billing_event_at <= p_event_at` koşulu eski olayı uygulamaz. Aynı andaki olaylarda son gelen kazanır.
- **İstemci Pro açamaz:** `profiles` tablosunda yalnız SELECT politikası var. İstemcinin UPDATE'i 0 satır etkiler. `apply_billing_event` anon ve authenticated için kapalı. `billing_events` ve `admin_billing_summary` istemciye kapalı. `simulate_subscription` test hesabı olmayan kullanıcıda `not_allowed` döner (0012).
- **Kimlik sahteciliği:** yalnız UUID biçimindeki kimlikler kabul edilir. SQL benzeri, boşluklu, tiresiz ve `$RCAnonymousID` değerleri eylem üretmez. Var olmayan kullanıcı için profil açılmaz. Saldırgan kendi RevenueCat kimliğini kurbanın UUID'si yaparsa yalnız kurbana Pro satın almış olur. Kendisine Pro veremez.
- **Süresiz Pro yok:** bitiş tarihi olmayan, NaN, negatif ya da metin olan bitiş grant üretmez. SQL tarafında da `expires_at` boşsa sonuç `invalid` olur. Geçersiz tarihli olay kaydedilmez, bu yüzden RevenueCat yeniden deneyebilir.
- **İade:** `CANCELLATION` + `CUSTOMER_SUPPORT` Pro'yu hemen kapatır. Diğer iptaller dönem sonuna kadar Pro'yu korur. `BILLING_ISSUE` ödemesiz süre (grace) sonuna kadar Pro verir.
- **Pazarlama §4.3:** paywall fiyatı mağazadan alır. Deneme süresi, "deneme bitince … ücretlendirilir", otomatik yenileme ve iptal yolu satın almadan önce görünür. "Abonelikleri yönet" hem paywall'da hem Ayarlar'da var. Yasaklı ifade bulunamadı. `EXPO_PUBLIC_REVENUECAT_ANDROID_KEY` boşsa `PURCHASES_ENABLED=false` olur ve eski paywall gösterilir (e2e: "önizlemede satın alma kapalı"). Hesap silme metni Play aboneliğinin ayrıca iptal edilmesi gerektiğini söyler.
- **Install Referrer:** `parseReferrer` 1000 karakterden uzun girdiyi, bozuk `%` kodlamasını ve iki kez kodlanmış değeri güvenle işler. Kod davet desenine uymazsa atılır. Kod otomatik kaydedilmez, yalnız önerilir. Kendi kodu önerilmez. Play bağlantısı §9.1 biçimindedir (e2e OK).
- **Değerlendirme isteği:** önce soru sorulmaz, ödül yok, düğmeden çağrılmaz, 90 günde en çok bir kez istenir.
- **F7 / 0020:** kullanıcı başına 24 saatte 20 bildirim sınırı var. Danışma kilidi yarış durumunu önler. Tablo istemciye kapalı.

### Bulgular

| # | Önem | Yer | Senaryo | Düzeltme |
|---|---|---|---|---|
| 1 | **YÜKSEK** | `revenuecat-webhook/index.ts:16-19`, `:47-57`; `StorePaywall.tsx:50,70` | Kullanıcı hesabını siler ya da yeni cihazda yeni anonim hesapla "Satın alımları geri yükle"ye dokunur. RevenueCat bunun için `TRANSFER` olayı gönderir. `REVENUECAT_REST_KEY` "isteğe bağlı" ve tanımlı değilse alıcı eylemi düşer. Olay **boş eylemle 'ok' olarak kaydedilir**, bu yüzden RevenueCat yeniden denemez. Anahtar sonradan eklense de aynı olay `duplicate` olur (PGlite `0021_billing_adv` kanıtlıyor). Kullanıcı ödemiştir ama sonraki RENEWAL olayına kadar Pro'suz kalır (yıllık planda 1 yıla kadar). İstemci ise "Pro birkaç dakika içinde açılır" der. | `REVENUECAT_REST_KEY`'i zorunlu yap. Anahtar yoksa ya da REST hata verirse **500 dön, olayı kaydetme**, RevenueCat yeniden denesin. Deploy belgesine zorunlu secret olarak yaz. Geri yükleme sonrası sunucu hâlâ Pro değilse metin "destek" yolunu göstersin. |
| 2 | ORTA | `_shared/revenuecat.ts:109-110` | Grant olayında `entitlement_ids` null ya da `[]` ise yetki denetimi atlanır. `pro` yetkisine bağlı olmayan herhangi bir ürün (ileride eklenecek tek seferlik ürün, yanlış eşlenen ürün) Pro verir. Test: `BULGU (Döngü 10 #2)`. | Grant türlerinde yetki listesi zorunlu olsun (boşsa `ignored='no_entitlement'`). Ya da `REVENUECAT_PRODUCT_IDS` izin listesi ekle. |
| 3 | DÜŞÜK (karar) | `_shared/revenuecat.ts:88`, `:119` | `environment = SANDBOX` olayları üretimde de Pro verir. Play'de sandbox satın almayı yalnız lisans test kullanıcıları yapabilir, bu yüzden dışarıdan istismar yolu yok. Ama test kullanıcısı listesi genişlerse kalıcı "ücretsiz Pro" oluşur ve kayıt karışır. Test: `BULGU (Döngü 10 #3)`. | **Karar:** lansman için kabul edilebilir. Öneri: SANDBOX grant'ı yalnız `app_config.test_user_ids` içindekilere uygula ya da `REVENUECAT_ALLOW_SANDBOX` bayrağı ekle (üretimde varsayılan kapalı). |
| 4 | DÜŞÜK | `billing.ts:47-55`, `:88-95` | Play teklifinde ücretli giriş indirimi (ör. ilk ay düşük fiyat) varsa paywall yalnız tam fiyatı gösterir. İlk ücret yanlış anlatılmış olur (§4.3 ihlali riski). Ayrıca P1M ücretsiz deneme "30 gün" olarak yazılır, Play ise "1 ay" der. | İndirimli giriş fazını (`defaultOption.introPhase`) metne ekle ya da Play'de bu tür teklif açılmayacağını belgeye yaz. Ay/hafta birimini olduğu gibi göster. |
| 5 | DÜŞÜK | `usePremium.tsx:50-56`, `purchases.ts:40-44` | `identifyPurchases` yalnız açılışta ve `refresh` sırasında çağrılır. Açılışta çevrimdışıysa (`getAccountId` null) oturum boyunca satın alma kapalı kalır. Paywall erken açılırsa "Planlar şu an yüklenemedi" görünür ve "Tekrar dene" de işe yaramaz. | `loadStorePlans` içinde yapılandırılmamışsa önce `identifyPurchases(await getAccountId())` çağır. |
| 6 | DÜŞÜK | `installReferrer.ts:50-61` | `getInstallReferrerAsync` ilk açılışta geçici hata verirse (Play servisi hazır değil) `skor.referrer.checked=1` yine de yazılır. Davet kodu önerisi bir daha denenmez. | Bayrağı yalnız başarılı okumada yaz ya da en fazla 3 deneme yap. |
| 7 | DÜŞÜK | `reviewPolicy.ts:85`, `match/[id].tsx:100` | Tetik "tamamlanmış AI raporu görüldü" koşuluna bağlı. Ücretli mod açılınca bu koşulu fiilen yalnız Pro kullanıcılar sağlar. Bu Play politikasını doğrudan ihlal etmez, ama belgedeki "nötr" iddiasıyla çelişir ve yorum kitlesini daraltır. | Ücretsiz kullanıcının da görebildiği bir sinyal ekle (ör. bitmiş maç ekranı, maç önü). Ya da belgeyi düzelt. |
| 8 | DÜŞÜK | `0020_ai_reports.sql:89-92` | Sınır kullanıcı başınadır. Anonim hesap açmak ücretsizdir, bu yüzden betikle çok hesap açılıp tablo doldurulabilir. Supabase anonim oturum hız sınırı bunu yumuşatır. | `admin_ai_report_summary` üzerinde günlük eşik uyarısı ekle. Gerekirse genel günlük üst sınır koy. |
| 9 | DÜŞÜK | `package.json` | expo-doctor: expo 58.0.26 (beklenen ~58.1.2), react-native 0.88.1 (0.88.2), expo-router, expo-notifications, react-native-screens ve 4 paket daha yama sürümünün gerisinde. | Üretim build'inden önce `npx expo install --fix` çalıştır, sonra kapıları tekrar çalıştır. |
| 10 | DÜŞÜK | `onboarding.ts:21-26` | "Eski kurulum" yalnız `skor.activity.lastDay` ile anlaşılır. F4 RPC'si hiç başarılı olmamış mevcut kullanıcı (0017 öncesi, sürekli hata) ya da güncellemeyi aldığı gün ilk kez açan kullanıcı F5 ekranını görür. | Takip listesi ya da başka bir `skor.*` anahtarı varsa da eski kurulum say. |


Durum (Döngü 12 geliştirici, GELISTIRMELER 3.40; yeniden test bekliyor):

- **#1 Durum: DÜZELTİLDİ.** `REVENUECAT_REST_KEY` zorunlu. `_shared/revenuecat.ts` `resolveRefresh` anahtar yoksa, REST 2xx değilse, ağ hatasında ya da gövde bozuksa fırlatır. Webhook 500 döner ve RPC çağrılmaz, olay kaydedilmez, RevenueCat yeniden dener. 0021 ayrıca eylemsiz ve sebepsiz TRANSFER'i `invalid` sayar (kaydetmez). Geri yükleme sonrası Pro hâlâ kapalıysa paywall destek yolunu gösterir. Testler: Deno (anahtar yok / REST 401-500 / ağ / bozuk gövde / başarı), PGlite `0021_billing_adv` (eylemsiz TRANSFER kaydedilmez, ikinci deneme `ok`, B Pro).
- **#2 Durum: DÜZELTİLDİ.** Yetki listesi boş grant yalnız `REVENUECAT_PRO_PRODUCTS` (varsayılan `skor_pro_monthly,skor_pro_yearly`, `abonelik:plan` biçimi dahil) ürünlerinde Pro verir. Diğerleri `no_entitlement`.
- **#3 Durum: DÜZELTİLDİ.** SANDBOX grant yalnız `app_config.test_user_ids` hesaplarına uygulanır. `REVENUECAT_ALLOW_SANDBOX=1` → `p_allow_sandbox` süzgeci kaldırır (varsayılan kapalı). Atlanan olay `applied 0`, `ignored='sandbox_not_tester'`.
- **#4 Durum: DÜZELTİLDİ.** `introPhase` (ve iOS ücretli `introPrice`) planTerms'te ilk ücret olarak yazılır ("İlk 3 ay … / ay, sonra … / ay"). Deneme Play birimiyle gösterilir (P1M → "1 ay", P1W → "1 hafta").
- **#5 Durum: DÜZELTİLDİ.** `purchases.ts` `ensureIdentity`: plan yükleme, satın alma ve geri yüklemeden önce kimlik kurulmamışsa kurulur.
- **#6 Durum: DÜZELTİLDİ.** Geçici hata `checked` yazmaz. En çok 3 deneme yapılır (`store.ts` `referrerAttempt`).
- **#7 Durum: DÜZELTİLDİ.** Tetik "anlamlı içerik görüntüleme" oldu: istatistik / kadro / kutu skoru sekmesi ya da tamamlanmış AI raporu. Ücretsiz kullanıcı da uygun olur. Eski saklı alan taşınır.
- **#8 Durum: DÜZELTİLDİ.** Yeni `0023_ai_reports_cap.sql`: genel kayan 24 saatte en çok `app_config.ai_reports_daily_cap` (varsayılan 2000) bildirim. Ayrıca `admin_ai_report_cap` görünümü eklendi. PGlite chain 6k.
- **#9 Durum: DÜZELTİLDİ.** `npx expo install --fix` çalıştırıldı, `npx expo-doctor` 20/20. Not: native yama sürümleri değişti, 1.1.0'a OTA'dan önce yeni build alınmalı.
- **#10 Durum: DÜZELTİLDİ.** Eski kurulum sinyalleri: önceki aktif gün, değerlendirme durumundaki önceki gün, ilk açılışta yazılmayan `skor.*` anahtarı, hesapta takip (2,5 sn zaman aşımı).

Bilgi (bulgu değil): `event_timestamp_ms` eksikse olay zamanı alındığı an olur ve sıra koruması zayıflar. RevenueCat bu alanı her olayda gönderir. Ayrıca RevenueCat panelinde "Restore behavior" ayarı "Transfer to new App User ID" olarak doğrulanmalı. Bulgu 1'in senaryosu bu ayara bağlı.

### Eklenen testler

- `supabase/functions/tests/revenuecat_adversarial.test.ts` (11 test): kimlik doğrulama sınırları, UUID sahteciliği, alias, bitiş sınırları, iade, TRANSFER kenar durumları, REST yanıtı. Bulgu 2 ve 3 burada belgelendi.
- `supabase/sql-tests/0021_billing_adv.pglite.mjs` (17 kontrol): istemci UPDATE / simulate / RPC reddi, bulgu 1 kanıtı, aynı anlı olaylar, geçersiz tarih ve tür, hayalet kullanıcı, kimlik uzunluğu.

Not: denetim sırasında çalışma ağacında bu döngüye ait olmayan değişiklikler vardı (0022, `planGuard.test.ts`, `sync-matches` …). Bunlar başka bir ajandan geliyor. Bu döngüde incelenmediler.

### Karar

**Ödeme akışı canlıya hazır: HAYIR.** Tek engel bulgu 1. `REVENUECAT_REST_KEY` zorunlu yapılmalı, anahtar yoksa ya da REST hata verirse webhook 500 dönmeli (olay kaydedilmemeli). Bu düzeltilince ve bulgu 2 (yetki listesi zorunlu) kapatılınca karar EVET olur. 0021 ve webhook'un kendisi güvenli: istemci kendine Pro veremez.

> Durum (Döngü 12 geliştirici, GELISTIRMELER 3.40): bulgu 1 ve 2 düzeltildi (3–10 da). Engel kalmadı; yeniden testte beklenen karar: **Ödeme akışı canlıya hazır: EVET** (elle adımlar: 0021 → 0022 → 0023 SQL, `REVENUECAT_REST_KEY` secret'ı, webhook deploy).

KRİTİK/YÜKSEK/ORTA SAYISI: 2 (KRİTİK 0, YÜKSEK 1, ORTA 1)

### Döngü 10 — yeniden doğrulama

Yapan / zaman: test ajanı (kalite döngüsü 10, yeniden doğrulama), `date`: Wed Dec  9 19:55:02 TSS 2026. Commit f2c97aa (GELISTIRMELER 3.40). Uygulama kaynağına dokunulmadı, commit yapılmadı.

**Kapılar:** `tsc` 0 hata. `eslint src` 0 hata. `test:functions` 218 geçti / 0 kaldı. `revenuecat_adversarial` 15 geçti / 0 kaldı. `deno check */index.ts` temiz. PGlite sonuçları: `0021_billing_adv` 30/0, `chain` (0001→0023) 164/0, 0017 78/0, 0018 47/0, 0019 45/0, 0022 23/0. `npm run e2e` (:8084, `--clear` sonrası 200 beklendi) 19/19 betik geçti. `narrow_ui` geçti. `expo-doctor` 20/20.

**Üretim kontrolü (salt okuma):** `revenuecat-webhook` ACTIVE ve `verify_jwt=false`. Dağıtılan kaynak 3.40 sürümü: `resolveRefresh` anahtar yoksa fırlatıyor, `p_allow_sandbox` parametresi var. Kimliksiz POST, yanlış Bearer ve boş Authorization isteklerinin üçü de **401** döndü. 0021, 0022 ve 0023'ün uygulanmış olması koordinatör beyanına dayanıyor. Üretim SQL'i çalıştırılmadı.

| # | Durum | Kanıt |
|---|---|---|
| 1 TRANSFER | **Kapandı** | `resolveRefresh` REST anahtarı yoksa ya da boşsa, REST hata verirse ya da gövde bozuksa fırlatıyor. Webhook bu durumda 500 dönüyor ve RPC çağrılmıyor, yani olay kaydedilmiyor. SQL ek savunma da var: eylemsiz ve sebepsiz TRANSFER `invalid` döner ve kaydedilmez. Anahtarla yeniden denenince `ok` olur ve alıcı Pro alır (PGlite). |
| 2 Ürün izin listesi | **Kapandı** | Yetki listesi boşsa ya da yoksa grant yalnız `REVENUECAT_PRO_PRODUCTS` içindeki ürünlere verilir (varsayılan `skor_pro_monthly`, `skor_pro_yearly`). `abonelik:temel-plan` biçimi de eşleşir. Diğer ürünler `no_entitlement` alır. |
| 3 SANDBOX | **Kapandı** | SANDBOX grant'ı yalnız `test_user_ids` hesaplarına uygulanır. Ortam adı küçük harfle gelse de süzülür. Test hesabı olmayana gelen grant `applied 0` ve `ignored=sandbox_not_tester` olarak kaydedilir. `REVENUECAT_ALLOW_SANDBOX=1` bu süzgeci kaldırır. |
| 4 Giriş indirimi / deneme metni | Kapandı | `introPhase` metne eklendi. Deneme süresi Play'in birimiyle gösteriliyor ("1 ay"). `billing.test.ts` bunu kapsıyor. |
| 5 Geç kimlik | Kapandı | Plan yükleme, satın alma ve geri yükleme öncesinde `ensureIdentity()` çağrılıyor. Eşzamanlı çağrıda `configure` iki kez çalışmaz, çünkü kimlik ataması senkron. |
| 6 Referrer yeniden deneme | Kapandı | Okuma başarısız olursa en fazla 3 deneme yapılıyor (`referrerAttempt`, `store.test.ts`). |
| 7 Değerlendirme isteği | Kapandı | Tetik artık istatistik, kadro, box score ya da tamamlanmış AI içeriği görüntülemesi. Ücretsiz kullanıcı da bu koşulu sağlar. Canlı maç ekranında istenmez. |
| 8 F7 bildirim sınırı | Kapandı | 0023 genel günlük üst sınır ekliyor (chain PGlite). |
| 9 SDK yama sürümleri | Kapandı | expo 58.1.2, RN 0.88.2. expo-doctor 20/20. |
| 10 F5 mevcut kurulum | Kapandı | Mevcut kurulum şu sinyallerden biriyle anlaşılıyor: önceki etkinlik günü, değerlendirme günleri, `skor.*` anahtarları ya da sunucudaki takipler (2,5 sn zaman aşımı). |

**Kalan (engel değil):**
- DÜŞÜK, tasarım gereği: SANDBOX **revoke** test hesabı olmayan kullanıcılara da uygulanır (PGlite "SANDBOX revoke test olmayan hesaba uygulanır"). Sandbox olayını yalnız Play lisans test kullanıcısının satın alması üretebilir. Aynı Google hesabında aynı anda üretim aboneliği olamaz. Risk ihmal edilebilir.
- Operasyon: RevenueCat 500 alan olayı sınırlı sayıda yeniden dener. `REVENUECAT_REST_KEY`'in **v1 gizli anahtarı** olarak tanımlı olduğu dışarıdan doğrulanamadı (secret okunmadı). Lansmandan önce bir lisans test kullanıcısıyla sandbox satın al → hesabı sil → geri yükle akışı denenmeli. Webhook günlüğünde `TRANSFER … 500` görülmemeli. İlk haftalarda webhook 500 sayısı izlenmeli.
- Bilgi: RevenueCat panelinde "Restore behavior" ayarı "Transfer to new App User ID" olmalı.

**Ödeme akışı canlıya hazır: EVET** (koşul: yukarıdaki sandbox geri yükleme denemesi, REST anahtarının geçerli olduğunu gösterecek)

KRİTİK/YÜKSEK/ORTA SAYISI: 0

## Döngü 11

Yapan / zaman: test ajanı (kalite döngüsü 11, F10 puan durumu denetimi), `date`: 2026-12-09 23:30 TSS. Kapsam: GELISTIRMELER 3.41 (0024_standings.sql, `_shared/standings.ts`, sync-matches entegrasyonu, `src/lib/standings.ts`, `useStandings`, `StandingsSection`). Uygulama kaynağına dokunulmadı. Yalnız test eklendi: `supabase/functions/tests/standings_cycle11.test.ts` (8 test). Commit, deploy ve üretim SQL'i yapılmadı. 0024 üretimde uygulanmadı.

**Kapılar:** `tsc` 0 hata. `eslint src` 0 hata. `test:functions` 244 geçti / 0 kaldı (yeni 8 test dahil). `deno check */index.ts` 8/8 temiz. PGlite (`@electric-sql/pglite@0.2.17`): `chain` (0001→0024, tekrar 0015–0024) 184 OK / 0 FAIL, 0024 bölümü (6l) 20/20. 0017, 0018, 0019, 0021 ve 0022 testleri geçti. e2e (:8084 güncel, F10 sunuyor): `standings_ui`, `largefont_ui` ve `narrow_ui` geçti, hata yok.

**Denetim sonuçları (sorun yok):**
- **Ücretsiz plan 0 istek:** `syncStandings` `paid` false iken hiçbir bağımlılığı çağırmıyor (kota sorgusu, claim, fetch ve store dahil). `paid`, istek başındaki `checkPaidPlan` sonrası okunan `paidActive()` değeri. Plan düşmüşse (`planDegraded`) bu değer false oluyor. `/standings` isteği kod tabanında tek yerde var: sync-matches schedule modu. Canlı mod ve diğer Edge fonksiyonları bu ucu çağırmıyor. Testler statik kontrol ve patlayan bağımlılık simülasyonuyla doğruladı. İstemci `paid === false` iken DB'yi de okumuyor.
- **claim atomikliği:** `insert … on conflict do update … where fetched_at < now() − 6 sa returning` tek ifadeden oluşuyor. Eşzamanlı ikinci çağrı satır kilidini bekliyor, sonra WHERE koşulunu yeni değerle yeniden değerlendiriyor ve false dönüyor. Eşzamanlı iki senkron simülasyonunda her lig için 1 istek çıktı.
- **Hata halinde iade:** API hatası (`apiGet` `errors` gövdesinde fırlatıyor) ya da yazma hatası olunca hak geri veriliyor (`standings_fetches` satırı siliniyor). Boş yanıtta hak tutuluyor ve 6 saat bekleniyor.
- **Silme güvenliği:** Hata, boş yanıt, başka sezon/lig yanıtı ya da `standings` alanı olmayan yanıt mevcut tabloyu silmiyor (`rows.length` kapısı ve `mapStandings` süzgeci). Upsert tek ifade. Silme yalnız aynı lig+sezonda `updated_at < fetchedAt` olan satırları kapsıyor.
- **Sezon ve grup:** Sezon, fikstürün `league.season` değerinden alınıyor. Sezon geçişinde iki hedef oluşuyor. Grup adı PK'nın parçası. Elemeler ve Uluslar Ligi grupları tek çekimde geliyor. İstemci önce ortak grubu, sonra ev sahibinin, sonra deplasmanın grubunu seçiyor.
- **NO_STANDINGS_LEAGUES:** Beyaz listede tablosuz olan yalnız 10 (hazırlık) ve 531 (Süper Kupa). Listede yerel kupa yok.
- **0024 SQL:** RLS açık. anon ve authenticated yalnız SELECT yapabiliyor. INSERT, UPDATE, DELETE ve TRUNCATE yetkileri geri alınmış. `standings_fetches` istemciye tamamen kapalı. RPC `security definer` ve `search_path=''` ile tanımlı. EXECUTE yalnız service_role'de. İkinci kez çalıştırma temiz (idempotent).
- **İstemci:** Ücretsiz plan, tablosuz lig ve NBA durumları doğru. 360 pt ve x1.3 yazı boyutunda taşma yok. Metinlerde "yakında" ya da tarih vaadi yok. Vurgu takım kimliğiyle yapılıyor. 36 takımlık kısa görünüm en fazla 14 satır, 1000 hesaplama 500 ms altında.

| # | Önem | Bulgu | Kanıt / öneri |
|---|---|---|---|
| 1 | DÜŞÜK | Yapısal olarak kısmi bir `/standings` yanıtı eski tabloyu büyük ölçüde siliyor. Örnek: satırların çoğunda `team.id` null. `mapStandings` bu satırları atlıyor, `storeStandings` gelmeyen satırları siliyor. Hata ya da boş yanıt silmiyor. | Test "D11 BULGU … kısmi yanıt": 18 satır 3'e iniyor. Öneri: satır atlandıysa ya da satır sayısı mevcut sayının yarısının altına düştüyse silme adımı atlanmalı. |
| 2 | DÜŞÜK | 11–13 takımlı tabloda her gizli aralık tek satırsa `lines.length === rows.length` oluyor. Bu durumda `collapsible` false kalıyor ve "Tüm tablo" düğmesi görünmüyor. Gizli takım açılamıyor. Beyaz listedeki tablolar 4–6, 18–20 ya da 36 takımlı, bu yüzden pratikte görülmez. | Test "D11 BULGU … Tüm tablo". Öneri: `collapsible = lines.some(gap) \|\| expanded`, ya da tek satırlık aralık yerine satırın kendisi gösterilmeli. |
| 3 | DÜŞÜK | Plan bilinmiyorken (`useApiPaid` null) tablo boş gelirse "Puan durumu ücretli veri planıyla gelir" gösteriliyor. `useApiPaid` sözleşmesine göre null durumunda nötr metin gösterilmeli, ücretli metin gösterilmemeli. | `StandingsSection.tsx` 63–65: `empty && paid === true` dışındaki her durum ücretli plan metnine düşüyor. Öneri: `paid === null` için nötr metin ("Puan durumu şu an yok"). |
| 4 | DÜŞÜK | Önceki sezona ait bir maçta (sezon geçişi, Temmuz–Ağustos) ligin en yeni sezon tablosu gösteriliyor ve sezon etiketi yok. `matches` tablosunda sezon kolonu yok. | `pickStandingsTable` en büyük `season` değerini seçiyor. Öneri: başlığa sezonu eklemek (ör. "2026/27") ya da maç tarihi tablo sezonundan eskiyse uyarı göstermek. |
| 5 | BİLGİ | UEFA ön eleme döneminde (Temmuz–Ağustos) yeni sezonun tablosu boş geliyor. Bu dönemde 3 kupa × günde 2 çalıştırma ≈ günde 6 istek boşa gidiyor. 7500/gün kotada ihmal edilebilir. | Boş yanıtta hak tutuluyor, yani tekrar döngüsü oluşmuyor. |
| 6 | BİLGİ | "Tüm tablo / Kısa görünüm" düğmesinde `accessibilityState={{ expanded }}` yok. Metin değiştiği için ekran okuyucu yine de anlaşılır. | İsteğe bağlı. |

**Durum (Döngü 14, GELISTIRMELER 3.42):**
- Bulgu 1: DÜZELTİLDİ. Satır atlandıysa, satır sayısı mevcudun %50'sinin altındaysa ya da mevcut sayı okunamadıysa eski satır silme atlanıyor ve uyarı yazılıyor. Test "D11 düzeltildi … kısmi yanıt" (18 satır kalıyor) ve "D14 kısmi yanıt … %50".
- Bulgu 2: DÜZELTİLDİ. Tek satırlık aralık "…" yerine satırın kendisiyle gösteriliyor. `collapsible` ayrıca "…" varsa true. Test 11–40 takım taraması.
- Bulgu 3: DÜZELTİLDİ. `paid === null` ve veri yoksa "Puan durumu şu an gösterilemiyor". Ücretli plan metni yalnız `not_paid` durumunda.
- Bulgu 4: DÜZELTİLDİ. Başlıkta "Sezon 2026/27" (Dünya Kupası ve EURO tek yıl). Maç tablodan eski sezondaysa (Temmuz başlangıç sezgisi) "Güncel sezon tablosu" notu.
- Bulgu 5: DÜZELTİLDİ. Tabloda satır yoksa claim `p_min_minutes` 1440 (24 saat), varsa 360. SQL değişmedi. Test "D14 boş yanıt".
- Bulgu 6: DÜZELTİLDİ. `accessibilityState={{ expanded }}` ve web için `aria-expanded`. e2e standings_ui kontrol ediyor.

**0024 + deploy güvenli: EVET.** 0024'ün önce uygulanması gerekmiyor: sync-matches tablo ya da RPC yokken claim hatasında hiç istek atmadan çıkıyor, istemci de boş durum gösteriyor. Yine de önerilen sıra önce 0024, sonra Edge deploy.

KRİTİK/YÜKSEK/ORTA SAYISI: 0

## Döngü 12

Yapan / zaman: test ajanı (kalite döngüsü 12, F2 paywall güvenliği denetimi), `date`: 2026-12-10 01:22 TSS. Kapsam: GELISTIRMELER 3.43 (0025_ai_showcase.sql — üretimde UYGULANMADI; `src/lib/showcase.ts`, `ProWaitlist.tsx`, `useShowcase`, `useWaitlist`, ana ekran bandı, MatchRow rozeti, maç AI sekmesi, PaywallGate, paywall, ayarlar, yasal metin). Uygulama kaynağına dokunulmadı. Yeni test: `supabase/sql-tests/0025_showcase_adv.pglite.mjs`.

**Kapılar:** `tsc` 0 hata. `eslint src` 0 hata. `test:functions` 259 geçti / 0 kaldı. `deno check */index.ts` 8/8 temiz. PGlite (`@electric-sql/pglite@0.2.17`): `chain` (0001→0025) 238 OK / 0 FAIL. 0017, 0018, 0019, 0021 ve 0022 testleri geçti. Yeni `0025_showcase_adv`: 73 OK / 0 FAIL, 6 `BULGU` satırı (açık bulguların bugünkü davranışını doğruluyor; düzeltilince "DÜZELDİ?" yazar ve `expect`e çevrilmeli). e2e (:8084, 360 px + x1.3): `showcase_ui` 44/44, `narrow_ui` ve `largefont_ui` geçti, konsol hatası yok.

**Denetim sonuçları (sorun yok):**
- **match_analyses politikaları (0001 + 0025 birlikte):** Yalnız iki SELECT politikası var, ikisi de `to authenticated`. Yazma politikası yok. anon hiçbir satırı okumuyor, vitrin satırını da okumuyor. Pro olmayan kullanıcı ve süresi dolmuş Pro tüm tabloyu çekince yalnız etkin vitrin satırını görüyor. `or true`, `in (...)` ve `matches` join'i ek satır döndürmüyor. jwt `sub` boş authenticated 0 satır görüyor. Gizlenen vitrin ve 7 gün + 1 sn geçmiş vitrin yeniden yalnız Pro'ya açık.
- **Diğer AI tabloları ve RPC'ler:** Vitrin maçında bile `match_previews`, `match_halftime_reports` ve `match_alert_analyses` yalnız Pro'ya açık. `request_match_analysis` 'paywall_blocked' dönüyor ve üretim tetiklenmiyor. `request_match_preview` ve `request_halftime_report` sonuç döndürmüyor. `ask_assistant` 'paywall_blocked' dönüyor ve `match_chat` satırı açılmıyor. ask-assistant Edge Function dosyayı yalnız `x-internal-secret` ile veriyor. `match_analyses` Realtime yayınında değil.
- **Uygunluk:** Devre arasındaki maç (`match_analyses` satırı olsa bile) ve raporsuz maç (yalnız önizleme ya da devre arası raporu olan) vitrine alınamıyor; service_role doğrudan insert de reddediliyor. Gizli satır bitmemiş bir maça taşınabiliyor ama görünür yapılamıyor. Tek ifadede 2 satır insert sınırı aşamıyor. İstemci `ai_showcase` tablosuna yazamıyor, `ai_showcase_guard`, `set_ai_showcase` ve `pick_ai_showcase` fonksiyonlarını çağıramıyor.
- **Eşzamanlılık:** Tetikleyici `pg_advisory_xact_lock` alıyor. READ COMMITTED modunda volatile plpgsql sorgusu kilitten sonra yeni anlık görüntü aldığı için eşzamanlı iki seçim sınırı aşamıyor (kod incelemesi; PGlite tek bağlantılı). Bu güvence yalnız REPEATABLE READ / SERIALIZABLE oturumlarda zayıflıyor, ki bunlar yalnız service_role'de mümkün.
- **Otomatik seçim:** `ai_showcase_auto` varsayılan olarak false. Cron komutu bayrak false iken ya da bozuk değerdeyken (`"yes"`) hiçbir şey seçmiyor. Komut net, http ya da Edge çağrısı içermiyor, yani API kotası 0. Bayrak açıkken yalnız bitmiş ve raporlu maç seçiliyor. Daha çok takip edilen HT maçı ve raporsuz maç seçilmiyor. `p_max` -5 ya da null ile 0 seçiyor. `p_max` 100 ile yalnız boş hak kadar (2) seçiyor.
- **Bekleme listesi:** anon join, leave ve status çağrılarında permission denied alıyor. Tabloda e-posta, ad, telefon ya da cihaz kolonu yok. RPC imzası `user_id` almıyor, yani başkası adına kayıt mümkün değil. 100 kez yeniden katılma tek satır bırakıyor ve ilk kaynak korunuyor. SQL enjeksiyon denemesi 'invalid_source' ile reddediliyor. Kullanıcı başkasının satırını göremiyor ve silemiyor. `delete_my_account` kaydı cascade ile siliyor. Silinmiş hesabın jwt'siyle katılma FK hatası veriyor.
- **İstemci:** Vitrin etiketi `showcaseLabel(purchasesEnabled)` üzerinden tek yerde değişiyor: satış yokken "Pro (yakında) örneği", satış açıkken "Pro örneği". Bu, §8.1 geçişindeki mağaza fiyatı koşuluyla uyumlu. F2 yüzeylerinde fiyat, "abone ol", "satın al" ya da "ömür boyu" ifadesi yok (e2e taraması). Kapatılan bant yeniden açılışta kapalı kalıyor. Kapat düğmesi 44×44 ve "Bandı kapat" etiketli. 0025 yokken tüm F2 yüzeyleri gizli. 360 px ve x1.3 yazı boyutunda taşma yok.

| # | Önem | Bulgu | Kanıt / öneri |
|---|---|---|---|
| 1 | ORTA | Haftalık sınır service_role ya da SQL Editor ile aşılabiliyor. Bu, 0025 başlığındaki "SQL Editor / service_role da aşamaz" ve "satır silinmez" iddialarıyla çelişiyor. (a) `delete from ai_showcase` hakkı iade ediyor ve 4. rapor açılıyor. (b) Gizlenen satırın `showcased_at` değeri geriye alınınca hak iade ediliyor, yani "gizlenen vitrin hakkı geri vermez" kuralı deliniyor. DELETE için tetikleyici yok. Guard, `showcased_at` değerinin geriye gitmesini kontrol etmiyor. | Test `B1a`, `B1b`. Öneri: `before delete` tetikleyicisi (7 günden eski satırlar hariç `raise`). Guard'da INSERT ve yeniden vitrinde `new.showcased_at := now()`. UPDATE'te `new.showcased_at < old.showcased_at` reddedilmeli. |
| 2 | ORTA | Gelecek tarihli `showcased_at` kabul ediliyor. `is_ai_showcase` penceresinin üst sınırı yok. `now() + 365 days` ile eklenen vitrin raporu 7 gün değil, bir yıldan uzun süre Pro olmayan herkese açık kalıyor ve bu süre boyunca 1 hak kilitli. İstemci `isShowcaseActive` de gelecek tarihi açık sayıyor ("saat kayması"). Bunu yalnız ayrıcalıklı yazma tetikleyebiliyor, ama başlıktaki "7 gün açık" değişmezi veritabanında sağlanmıyor. | Test `B2a`–`B2c`. Öneri: guard `showcased_at` değerini `now()` ile sabitlemeli. `is_ai_showcase` içine `and s.showcased_at <= now() + interval '5 minutes'` eklenmeli. |
| 3 | DÜŞÜK | Test düzeneği açığı: `chain` STUB'ındaki `service_role` BYPASSRLS değil. Bu yüzden PGlite'ta service_role'ün doğrudan UPDATE/DELETE işlemleri sessizce 0 satır etkiliyor (insert ise RLS hatası veriyor). Mevcut "sınır veritabanında (service_role doğrudan insert)" testi yalnız tetikleyici daha önce `raise` ettiği için geçiyor. Bulgu 1 ve 2 bu düzenekle görünmüyordu. | Yeni testte `alter role service_role bypassrls` var. Öneri: aynı satır `chain_0001_0017` STUB'ına da eklenmeli (Supabase'teki gerçek rol davranışı). |
| 4 | DÜŞÜK | `join_pro_waitlist` çağrısında `p_founder` varsayılanı false. `on conflict` dalı `founder = excluded.founder` yazıyor. Bu yüzden Kurucu Destekçi ön kaydı olan kullanıcı founder parametresi vermeyen bir yoldan yeniden katılınca (vitrin CTA'sı ya da AI sekmesi "haber ver"; ikinci cihaz ya da bayat önbellek) işareti sessizce siliniyor. | Test `B6`. Öneri: parametre varsayılanı `null` olmalı ve `founder = coalesce(p_founder, pro_waitlist.founder)` yazılmalı. Yanıtta da saklanan değer dönmeli. |
| 5 | DÜŞÜK | Gizlilik metni (legal.ts) bekleme listesi için "katıldığınız ekran, spor ve seçim" diyor. Ama `showcase_fixture_id` (hangi vitrin maçından katıldığı) ve zaman damgaları (`created_at`, `updated_at`) da saklanıyor ve metinde yazmıyor. | Metne "katıldığınız vitrin maçı ve kayıt zamanı" eklenmeli (⚠ hukukçu kontrolü zaten not edilmiş). |
| 6 | DÜŞÜK | `useWaitlist`: İlk okumada ağ hatası ya da oturum yoksa `status = null` oluyor, yani "0025 yok" sayılıyor ve oturum boyunca yeniden denenmiyor (`load` yalnız `status === undefined` iken çalışıyor). Bu durumda bekleme listesi CTA'ları, ayarlar kartı ve paywall seçimi uygulama yeniden başlayana kadar gizli kalıyor. | `useWaitlist.ts` `load()`. Öneri: yalnız `isMissingRpc` durumunda null olmalı. Ağ hatasında `undefined` bırakılmalı ve odaklanınca ya da paywall açılınca yeniden denenmeli. |
| 7 | DÜŞÜK | `WaitlistSettingsCard` yalnız `purchasesEnabled` değerine bakıyor. Bu yüzden test hesabına da "Listede değilsin · Katıl" gösteriliyor. "Katıl" test hesabında paywall'un simülasyon düğmelerine gidiyor ve orada bekleme listesi yok, yani çıkmaz yol. | `ProWaitlist.tsx` `WaitlistSettingsCard`. Öneri: `proCta(...) === 'waitlist'` koşulu kullanılmalı (diğer yüzeylerle aynı). |
| 8 | DÜŞÜK | `bannedClaims` listesi §8.1 geçiş kapısına bağlı ifadeleri kapsamıyor: "Pro'ya geç", "ücretsiz dene", "deneme". Satış öncesi yüzeylerde bu dil Deno ve e2e taramalarından geçebilir. Bugün F2 yüzeylerinde test hesabı dışında görünmüyor (PaywallGate'te "Pro’ya Geçerek…" yalnız test hesabında ya da satış açıkken çıkıyor). | `src/lib/showcase.ts` `BANNED`. Öneri: satış yokken kullanılan ek liste: `/pro['’]?ya geç/i`, `/ücretsiz dene/i`, `/deneme/i`. |
| 9 | BİLGİ | `ai_showcase` SELECT politikası `using (true)`. anon tüm geçmişi görebiliyor: gizlenen ve süresi dolan vitrinler, `hidden_at`, `picked_by`. Gizli veri değil ama "vitrinden alındı" bilgisini ve seçim yöntemini açığa çıkarıyor. | Öneri: politika `hidden_at is null and showcased_at > now() - interval '7 days'` olmalı (istemci zaten bu süzgeçle okuyor). |

**0025 güvenli (Pro analizleri sızmıyor): EVET.** Pro olmayan, anon ya da süresi dolmuş Pro kullanıcı hiçbir yoldan (PostgREST, join, RPC'ler, asistan, önizleme, devre arası, alarm analizi) vitrin dışı rapor okuyamıyor. Gizlenen ve süresi dolan vitrin kapanıyor. Bulgu 1 ve 2 yalnız service_role / SQL Editor yetkisiyle tetiklenebiliyor ve operatör hatasıyla fazladan ya da uzun süreli açılım riski taşıyor. Uygulamadan önce düzeltilmeleri önerilir.

KRİTİK/YÜKSEK/ORTA SAYISI: 2

**Durum (Döngü 16, GELISTIRMELER 3.44; 0025 yerinde düzenlendi, prod'a uygulanmadı):**
- Bulgu 1: DÜZELTİLDİ. Tetikleyici DELETE'i de kapsıyor: 30 günden yeni satır silinemez ('delete_forbidden'; maçın kendisi silinirse cascade serbest). INSERT'te `showcased_at := now()`, UPDATE'te geriye tarih 'backdate', ileri tarih now(). TRUNCATE deyim tetikleyicisiyle reddediliyor. Test `B1a`–`B1i` (expect).
- Bulgu 2: DÜZELTİLDİ. Gelecek tarih yazılamıyor; `is_ai_showcase` ve yeni `ai_showcase` politikası `showcased_at <= now() + 5 dk` üst sınırlı; istemci `isShowcaseActive` 5 dk'dan ileri damgayı reddediyor. Test `B2a`–`B2c` + Deno.
- Bulgu 3: DÜZELTİLDİ. chain STUB'ında `service_role ... bypassrls`; chain'e geriye tarih / silme / TRUNCATE ve founder koruma kontrolleri eklendi (242 OK / 0 FAIL). `0025_showcase_adv` "BULGU / DÜZELDİ?" satırları `expect`e çevrildi (97 OK / 0 FAIL). 2n, 4h, 4i FAIL'leri TEST hatasıydı (SQL değil): 2n'de kurulum `analysis_status = 'completed'` yapılmadan `ask_assistant` paywall'dan önce 'not_ready' dönüyordu; 4h/4i'de service_role BYPASSRLS olmadığı için 4g taşıması sessizce 0 satır etkiliyordu. İkisi de geri alınarak doğrulandı.
- Bulgu 4: DÜZELTİLDİ. `p_founder` varsayılanı null, `founder = coalesce(p_founder, mevcut)`, yanıt saklanan değeri dönüyor; istemci founder vermezse null gönderiyor. Test `B6`–`B6c`.
- Bulgu 5: DÜZELTİLDİ. Gizlilik ve KVKK metnine "katıldığınız vitrin maçı ve kayıt / güncelleme zamanı" eklendi (⚠ hukukçu kontrolü).
- Bulgu 6: DÜZELTİLDİ. Ağ hatası / oturum yok artık null değil; durum undefined kalıyor, sonraki mount'ta ve öne gelince yeniden okunuyor. e2e `showcase_ui` 6b (`?mockFail=waitlistRead` + visibilitychange).
- Bulgu 7: DÜZELTİLDİ. `WaitlistSettingsCard` yalnız `proCta(...) === 'waitlist'`. e2e 6c (test hesabında kart yok).
- Bulgu 8: DÜZELTİLDİ. `bannedClaims(text, { purchasesEnabled })`: satış kapalıyken "Pro'ya geç", "ücretsiz dene", "deneme" de yasak (Türkçe büyük harf dahil). e2e taramasına "Pro'ya geç" / "ücretsiz dene" eklendi.
- Bulgu 9: DÜZELTİLDİ. Politika "ai_showcase: herkes etkin vitrini okur" (yalnız görünür, ≤ 7 gün); anon/authenticated yalnız `fixture_id, sport_type, showcased_at, hidden_at` kolonlarını okuyabiliyor (`picked_by` ve geçmiş gizli). İstemci sorgusu değişmedi. Test `B9a`–`B9e`.

KRİTİK/YÜKSEK/ORTA SAYISI (Döngü 16 sonrası açık): 0

## Döngü 13

Yapan / zaman: test ajanı (kalite döngüsü 13, F12b NBA akıllı zamanlayıcı denetimi), `date`: Thu Dec 10 04:45 TSS 2026. Kapsam: GELISTIRMELER 3.45 (commitlenmemiş Döngü 17 işi: `_shared/scheduler.ts`, `_shared/syncState.ts`, `_shared/nbaApi.ts` `seedNbaQuota`, `sync-nba` `mode=tick`, `0026_smart_scheduler.sql`, `tests/scheduler.test.ts`, chain bölüm 6n) ve tasarım tur 5 P1 bulguları (T5-1, T5-2). Uygulama kaynağına dokunulmadı. Yeni test: `supabase/functions/tests/scheduler_d13.test.ts` (6 geçen + 2 `ignore` bulgu testi). Commit, deploy, üretim SQL'i ve OTA yapılmadı.

**Kontroller:** `npx tsc --noEmit` 0 hata · `npx eslint src` 0 · `npm run test:functions` 297 geçti / 0 başarısız / 2 ignored · `deno check */index.ts` temiz · PGlite 0.2.17: 7 dosyanın 7'si geçti (chain 6n dahil: yalnız NBA cron'u değişiyor, futbol işleri birebir aynı, RLS/grant, security definer + boş search_path, claim yarışı, GERİ DÖNÜŞ 0004 `nba-sync-live` ile birebir).

| # | Önem | Bulgu | Yer / öneri |
|---|---|---|---|
| 1 | P1 (işletim) | Deploy sırası korumasız. 0026, eski `sync-nba` üzerinde çalışırsa `{"mode":"tick"}` `live` sayılıyor. Bu durumda 5 dk'da bir API çağrılıyor (~288/gün) ve ücretsiz 100 kota birkaç saatte bitiyor. Uyarı yalnız başlık yorumunda var. | `sync-nba/index.ts` mode dalı, 0026 satır 8–11. Öneri: önce `deploy:functions`, sonra elle `mode=tick` çağrısı. Logda `tick` anahtarı (`no_state`) görülmeden 0026 çalıştırılmamalı. Bu adım runbook'a madde olarak eklenmeli. |
| 2 | P1 (tasarım) | T5-1 doğrulandı. Ücretsiz futbol planında başlık "Puan durumu ücretli veri planıyla gelir" oluyor (ödeme iması). | `src/components/match/StandingsSection.tsx:76` (ve yorum :24, `useStandings.ts:19`). Öneri: `not_paid` durumunda `return null`. OTA ile gider. |
| 3 | P1 (tasarım) | T5-2 doğrulandı ve genişledi. 360 px önizlemede ×1.3 yazıda tarih "10 / Aralı…" diye kırpılıyor (ÖNİZLEME rozeti sıkıştırıyor). Mağaza/üretim modunda ×1.3 temiz. ×2 yazıda ise (Android 14'te mümkün) marka "Sko / r+" diye kelime ortasından bölünüyor ve tarih kırpılıyor. | `src/app/index.tsx:97` (marka `Text`'inde `numberOfLines` / `maxFontSizeMultiplier` yok), `:102–103`, stil `:377`. Öneri: tur 5 iki satırlı başlık. Ek olarak markaya `numberOfLines={1}` + `maxFontSizeMultiplier={1.3}`. Önizleme tarih biçimi "10 Aralık Per" yerine "Per 10 Ara" olmalı. |
| 4 | P2 | 5 dk cron + claim gecikmesi (last_poll_at = claim anındaki DB now(), tick'in `nowMs`'inden ~1 sn sonra). `elapsed` hep aralıktan biraz kısa kalıyor. Bu yüzden fiili aralık bir üst 5 dk katına yuvarlanıyor. `maxGap` 30, 35 dk oluyor: kalan kota bilinmiyorsa ya da düşük bütçede takipsiz maçta 0004'ün 30 dk ritminden seyrek. Bütçe gereğinden az harcanıyor. | `scheduler.ts:311,332`. Öneri: `elapsed + 0.5 >= gap` toleransı ya da claim'e tick'in `now` değerini geçmek. Test `d13 6` / `BULGU B`. |
| 5 | P2 | `parseMilestones`: boş parça `Number('') = 0` geçerli sayılıyor. `"5,75,"` → `[0,5,75]` (başlamada fazladan yoklama), `" , "` → `[0]` (tüm olay anları sessizce kayboluyor). | `scheduler.ts:110–111`. Öneri: boş parçayı reddet ya da fallback'e düş. Test `d13 5` / `BULGU A`. |
| 6 | P2 | 0026'dan sonra 0003/0004 yeniden çalıştırılırsa `nba-sync-live` geri geliyor ve `nba-sync-tick` ile birlikte iki NBA canlı işi çalışıyor (kota iki kat). Chain tekrarı yalnız 0015–0026'yı kapsıyor. | 0003:39–41, 0004:11,20. Öneri: 0003/0004 başlığına "0026 sonrası çalıştırmayın" notu, ya da 0004'te `nba-sync-tick` varsa `nba-sync-live` atlanmalı. |
| 7 | P2 | Gün sınırı: adaylar `nextUtcMidnight`'a kadar yükleniyor. 00:00–00:04 UTC başlayan maçın 23:55'teki ön penceresi kaçıyor (ilk yoklama 00:02 tick'i, +5 olayı yine yakalanıyor). Gece yarısından sonraki ilk maç için `no_window.next` null kalıyor (F12c "Sonraki güncelleme" boş). | `sync-nba/index.ts` `loadCandidates('nba', nextUtcMidnight(now))`. Öneri: `until = max(midnight, now + preKickoff + 5 dk)`. |
| 8 | P2 | Ücretli yol (`API_NBA_PAID=1`) pencere yokken de her tick'te yokluyor (dakikalık cron'da 1440/gün). Ücretsiz planda yanlışlıkla açılırsa yalnız kota bekçisi koruyor. | `scheduler.ts:291`. Öneri: paid'de de `no_window` kontrolü, ya da runbook'ta açık uyarı. |
| 9 | BİLGİ | Sağlam bulunanlar: rezerv 11 → kalan 12'de `budget_exhausted` (olay anı dahil). 0026 yoksa `no_state` dönüyor, API çağrılmıyor. Çakışan claim'de tek kazanan var. UTC sıfırlama varsayımı iyimser (dünkü değer → 100): sıfırlama farklıysa ilk yanıt başlığı düzeltiyor (⚠ API panosunda doğrula). `sync_poll_log` yalnız yoklamada yazılıyor (ücretsizde ≤ ~100/gün) ve 14 gün temizleniyor. Futbol cron'larına dokunulmuyor. | — |

**0026 + sync-nba deploy güvenli: EVET.** Tek koşul var: önce Edge deploy (`sync-nba`), sonra `mode=tick` doğrulaması, en son 0026 (bulgu 1). P0 yok. Bulgu 4–8 kotayı aşmıyor ya da yalnız operatör hatasıyla tetikleniyor.

KRİTİK/YÜKSEK/ORTA SAYISI: 3 (P1: 1, 2, 3)

## Döngü 14

Yapan / zaman: test ajanı (kalite döngüsü 14), `date`: Thu Dec 10 05:13 TSS 2026. Kapsam: commit `7d327a4` (GELISTIRMELER 3.46, Döngü 18): `src/app/index.tsx` iki satırlı başlık, `StandingsSection` `not_paid → null`, `ReportAi.tsx`, `welcome.tsx`, `settings.tsx`, `_shared/scheduler.ts` (tolerans, `parseMilestones`, `candidateHorizon`), `sync-nba` tick; tasarım tur 6 T6-1; `docs/inovasyon-onerileri.md` §0.9 F1 spec ön incelemesi.

**Kontroller:** `npx tsc --noEmit` 0 · `npx eslint src` 0 · `npm run test:functions` 300 geçti / 0 başarısız · yeni `tests/scheduler_d14.test.ts` 2 geçti + 1 ignored (bulgu 1) · `deno check */index.ts` temiz · PGlite 0.2.17: 7/7 dosya, 0 FAIL · e2e (8084 önizleme): `header_ui`, `standings_ui`, `onboarding_ui`, `ai_report_ui` hepsi geçti, hata yok.

**Döngü 13 bulguları:** 2, 3, 4, 5, 7 kapandı (d13 + d14 testleri; 23:57 tick'i 00:02 maçını görüyor; 5 dk cron + 1,5 sn claim gecikmesinde gece simülasyonu ardışık yoklamaları ≥ 4 dk ve rezervi ≥ 11 tutuyor, tolerans çift yoklama üretmiyor). 6 yarım: uyarı yalnız 0004'te, `0003:39-41` de `nba-sync-live` kuruyor, uyarı yok. 8 açık: `scheduler.ts:304` paid yolu pencere yokken de yokluyor (bilinçli, runbook'ta).

| # | Önem | Bulgu | Yer / öneri |
|---|---|---|---|
| 1 | P2 | Bulgu 4'ün toleransı `shouldEnrichOnly`'ye uygulanmadı. `claim_sync_enrich` `last_enrich_at`'i DB now() ile yazıyor (tick'in `nowMs`'inden sonra). 6 tick sonra fark 30 dk − gecikme, `>= 30 dk` sağlanmıyor. Yalnız-zenginleştirme fiilen 35 dk'da bir çalışıyor (DB claim 29,5 dk'ya izin veriyor, TS kapısı engelliyor). | `scheduler.ts:370`. Öneri: `+ ELAPSED_TOLERANCE_MIN * MIN_MS`. Test `d14 3` (ignored; düzeltilince açılır). |
| 2 | P2 | T6-1 açık: Hata bildir "Gönder" seçim yokken hâlâ `primary` + `opacity 0.4` (T5-5 pasif stili yok). | `ReportAi.tsx:210`. Öneri: `!reason && styles.primaryOff` / `primaryTextOff` (welcome.tsx:272-276 ile aynı). |
| 3 | P2 | `formatToParts` yalnız `PREVIEW_MODE && !STORE_MODE` yolunda (`index.tsx:45`); üretim `toLocaleDateString` kullanıyor, Hermes riski yok. Hermes Intl `formatToParts`'ı destekliyor; ama `PREVIEW_MODE` env eksikliğinde de true (`supabase.ts:13`) ve try/catch yok. | Öneri: `try { … } catch { return d.toLocaleDateString(...) }`. Başlık `headerDate()` gece yarısı yeniden çizilmeden güncellenmez (bilgi). |
| 4 | P2 (a11y) | Puan durumu kısaltma satırı: görünen "… N takım daha", etiket "N takım gizli" (WCAG 2.5.3 etiket-ad uyumsuzluğu; sesli komut). | `StandingsSection.tsx:136`. Öneri: etiket "N takım daha, gizli". |

**F1 spec (§0.9, 0027 taslağı) riskleri:**
- R-a (P1, veri): `set_notification_prefs` 6. parametre `default true` ve `on conflict` `nba_digest = excluded.nba_digest`. OTA almamış istemci (5 adla) her kayıtta kullanıcının `nba_digest=false` seçimini `true`'ya çeviriyor; geri dönüşte/çok cihazda da aynı. Öneri: `p_nba_digest boolean default null`; insert'te `coalesce(p_nba_digest, true)`, update'te `coalesce(excluded…, notification_prefs.nba_digest)` (yalnız p_nba_digest null ise eskisi). PGlite'a "5 adlı çağrı mevcut false'u korur" vakası.
- R-b (P2): PostgREST 5 adlı çağrıyı varsayılanlı 6 parametreli tek fonksiyonla eşleştirir (aşırı yükleme yok, 4 parametreli 0007 sürümü 0010:95'te düşürülmüş). `drop` + `create` SQL Editor'de tek işlemde; ayrı çalıştırılırsa arada PGRST202 penceresi. R6 prod doğrulaması yine gerekli.
- R-c (P2): Sahiplenme tercih filtresinden önce (adım 9-10): `nba_digest=false` kullanıcılar `nba_digest_log`'a yazılıyor. KPI "açılma oranı" (`count(*)` payda) şişer. Öneri: tercih/token filtresini sahiplenmeden önce uygula ya da logda `sent boolean`.
- R-d (P2): Sayı bekçisi Türkçe sayı sözcüklerini ("üç sayılık", "iki uzatma") ve atıf hatasını (doğru sayı yanlış oyuncu) yakalamaz; "112-105" ayrıştırmasında eksi işareti, "%52"/"52,4" ondalık ve ilk yarı toplamı (girdide yok → gereksiz şablona düşüş) tanımlı değil. Öneri: regex `\d+` (işaretsiz), FG% ve devre toplamlarını `allowedNumbers`'a ekle, test 17-18'e bu vakalar.
- R-e (P2): `digestWindow` "bugün 09:00 UTC" hangi güne göre (UTC mi TSİ mi) belirsiz; 21:00-24:00 UTC elle çalıştırmada pencere 24 sa kayar. Test 2 yalnız `dayKey`'i denetliyor; `from/to`'yu da denetlesin.
- R-f (BİLGİ): RLS/grant/search_path doğru: tüm RPC'ler `security definer set search_path = ''` + nitelikli adlar; `nba_digest_log` politika yok + anon/authenticated revoke; `nba_game_recaps` yalnız authenticated select; `claim_nba_digest` yalnız service_role. Cron adları `skor-nba-digest(-cleanup)` `skor-sync-%`'e takılmıyor, `57 4` boş. Yeni tercih varsayılan açık: tüm bildirimleri kapatmış kullanıcı da alır (ürün kararı). §0.9 önkoşul notu "tick duraklatılmış" artık güncel değil.

**F1 uygulamaya başlanabilir: EVET** (R-a 0027 yazılırken düzeltilmeli; P0 yok).

## Döngü 15

Yapan / zaman: test ajanı (kalite döngüsü 15, F1 sabah NBA özeti), `date`: Thu Dec 10 15:36 TSS 2026. Kapsam: commit `92b5e8b` (GELISTIRMELER 3.47-3.48, Döngü 19): `0027_nba_digest.sql` (prod'da, `nba_digest_enabled=false`), `send-nba-digest`, `_shared/nbaDigest.ts`, `_shared/pushUsers.ts` (notify.ts'ten taşındı), `scheduler.ts` enrich toleransı + ücretli `no_window`, istemci ayar anahtarı, 42703/PGRST202 yedekleri, `?tab=box` + `mark_nba_digest_opened`.

**Kontroller:** `tsc` 0 · `eslint src` 0 · `test:functions` 331 geçti / 0 başarısız · yeni `tests/nbaDigest_d15.test.ts` 6 geçti + 2 ignored (bulgu 3, 4) · `deno check */index.ts` temiz · PGlite 7/7, 0 FAIL (chain 438 OK; 0027 bölümü: R-a "5 adlı çağrı mevcut false'u korur", tek 6 parametreli tanım, grant/RLS, geri dönüş) · e2e `digest_ui`, `settings_error_ui`, `alerts_ui` geçti.

**Döngü 14 kapanışı:** R-a (null varsayılan + coalesce, PGlite), R-b (dosya tek `begin…commit`), R-c (tercih + token filtresi claim'den önce, `send-nba-digest/index.ts:223-244`), R-e (TSİ dayKey; 20:59Z/21:00Z sınırı ve 06:05/06:35 aynı gün `d15 1`), bulgu 1 (enrich toleransı) ve Döngü 13 bulgu 8 (ücretli + pencere yok → yoklama yok, `d15 8`), bulgu 3 (formatToParts try/catch), T6-1 kapandı. R-d kısmen (bkz. bulgu 3). `pushUsers.ts` davranışı notify.ts ile aynı (tercih parçası okunamazsa düşür, tablo/kolon yoksa açık, token parça hatası atlanır, geçersiz token silinir); `report_ai_output` 0023 ile birebir, tek fark yüzey listesi.

**İlk sabah senaryosu:** çift gönderim yok (claim `(user_id, digest_date)`, iki geçiş aynı dayKey, eşzamanlı çalıştırma ikinci boş alır); boş gövde yok (skorlu FT yoksa `buildDigest` null); kapalı/token'sız kullanıcı loga yazılmıyor; geçiş 1'de canlı maç varsa beklet, geçiş 2 yalnız FT.

| # | Önem | Bulgu | Yer / öneri |
|---|---|---|---|
| 1 | P1 (açma koşulu) | Ayar anahtarı yalnız yeni istemcide (OTA). OTA yayınlanmadan `nba_digest_enabled=true` yapılırsa NBA takımı takip eden kullanıcı her sabah bildirim alır ve uygulama içinden kapatamaz (yalnız sistem bildirim ayarı). Varsayılan açık (`nba_digest default true`). | Sıra: OTA yayında + mağaza/APK kanalı doğrulandı → sonra `true`. |
| 2 | P2 | Gemini özetleri üretiliyor ama istemcide gösterilmiyor (`NbaRecapCard` / `useNbaRecaps` / ana ekran kartı yok; GELISTIRMELER 3.48). Günde ≤ 20 Gemini çağrısı boşa gider. Ayrıca çağrılar push'tan ÖNCE sırayla yapılıyor (`index.ts:183`; pg_net zaman aşımı 60 sn, `0002:53`; sync-nba'daki `waitUntil` deseni yok). Yoğun gecede (10-15 maç) yavaş Gemini push'u geciktirir ya da istek kesilirse geçiş 1 kaybolur (geçiş 2 kurtarır; çift gönderim yok). | Arayüz gelene kadar `nba_recap_daily_cap = 0` (yalnız şablon, anında). Kalıcı: push'tan sonra özet ya da `EdgeRuntime.waitUntil` + 202. |
| 3 | P2 | Sayı bekçisi takım adındaki sayıyı tanımıyor: "76ers" → 76 izinli değil → Sixers maçlarında Gemini özeti hep reddedilir (şablona düşer, çağrı harcanır). | `nbaDigest.ts:223` `allowedNumbers`'a `home_team`/`away_team` içindeki sayılar. Test `d15 5`. |
| 4 | P2 | `periodOf` (`nbaDigest.ts:306-313`) `period_scores` uzunluğunu `status_detail` "(UZ)"'dan önce kullanıyor. API linescore'u uzatmayı ayrı eleman olarak vermezse (4 eleman), uzatmalı maç "(UZ)" eksiz gider ve özet/bekçi uzatmayı bilmez. ⚠ API-NBA linescore biçimi doğrulanmadı. | `Math.max(n, status_detail (UZ) ? 5 : 0)`. Test `d15 6`. |
| 5 | P2 (kenar) | Tek maçta satır 178'i aşarsa gövde "…" + " +0 maç" ile biter (`nbaDigest.ts:172`). Gerçek takım adlarıyla olası değil. | `lines.length === 1` ise " +0 maç" ekleme. |

**nba_digest_enabled=true güvenli: EVET, KOŞULLU.** Önce OTA yayında olmalı (bulgu 1). Önerilen: `nba_recap_daily_cap=0` ile aç (bulgu 2), önce elle `{"pass":2}` uçtan uca test. P0 yok.

## Döngü 16

Yapan / zaman: test ajanı (kalite döngüsü 16), `date`: Thu Dec 10 15:56 TSS 2026. Kapsam: commitlenmemiş Döngü 20 işi (GELISTIRMELER 3.49): `nbaDigest.ts` (76ers, `periodOf` büyük olan, " +0 maç"), `send-nba-digest` (push özetten önce; `waitUntil` / yedek yol), yeni `src/hooks/useNbaRecaps.ts` + `src/components/nba/NbaRecapCard.tsx` (`NightRecapCard`), `index.tsx` `ListHeaderComponent`, `e2e/lib/fontScale.mjs`, `e2e/night_recap_ui.mjs`.

**Kontroller:** `tsc` 0 · `eslint src` 0 · `test:functions` 340 geçti / 0 başarısız (Döngü 15 `d15 5`/`d15 6` açıldı, geçiyor) · `deno check */index.ts` temiz · PGlite 7/7, 0 FAIL · e2e `night_recap_ui`, `digest_ui`, `largefont_ui`, `standings_ui`, `showcase_ui`, `daystrip_ui`, `growth_largefont_ui`, `ai_report_ui` geçti.

**Doğrulananlar:** Döngü 15 bulgu 2-5 kapandı. Push artık özetten bağımsız: `deliver` (`send-nba-digest/index.ts:261`) özetten önce. Özet `waitUntil` varsa arka planda, yoksa push'tan sonra sıralı çalışıyor; hatası `.catch` ile yutuluyor. Çift özet satırı yok (`upsert ignoreDuplicates`). `?digest=1` hem `PREVIEW_MODE` kapısında (`useNbaRecaps.ts:22`) hem yalnız `mockSource`'ta; prod'a sızmıyor. `nba_game_recaps` `authenticated` okur, istemci `ensureSession` sonrası okuyor; tablo yoksa boş. `report_ai_output` listesinde `nba_digest` var (0027:138). Kartın `hidden` / `loading` / `error` (Yeniden dene) / `ready` durumları e2e'de. `?tab=box` yalnız NBA'da (`match/[id].tsx`). `fontScale.mjs` `data-maxfontscale` sınırını okuyor (`ui.tsx:14`). İç içe span'ler iki kez büyüyebilir; bu test daha sıkı çalışır, gerçek kırpılmayı gizlemez.

| # | Önem | Bulgu | Yer / öneri |
|---|---|---|---|
| 1 | P1 (OTA) | `72887a1` (1.1.0 build) sonrası native yama sürümleri değişti: react-native 0.88.1→0.88.2, react-native-screens 4.30→4.31, expo-notifications, expo-updates, expo 58.1. app.json'a `expo-status-bar` eklentisi geldi. `runtimeVersion` politikası `appVersion` (1.1.0) olduğu için OTA eski native ikiliye gider. GELISTIRMELER #9 da aynı uyarıyı veriyor. | 1.1.0 kanalına bu ağaçtan OTA YOK. Önce `version` 1.1.1 + yeni AAB, OTA sonra. Ya da OTA'yı `f2c97aa` öncesi bağımlılıklarla ayrı dalda paketle (önerilmez). |
| 2 | P2 | Kart saati cihazın yerel saatine göre (`useNbaRecaps.ts:27-33` `setHours`, `getHours`). Spec ve sunucu TSİ kullanıyor; veri katmanı (`istanbulDayStartMs`) da TSİ. Yurt dışındaki kullanıcıda pencere ve öğlen gizleme kayar. | `Europe/Istanbul` saatine göre hesapla (sunucudaki `tsiDay` gibi). |
| 3 | P2 | `useNightRecap` ayrı bir `listMatches('nba')` sorgusu atıyor. Ana liste NBA'dayken çift sorgu oluyor. Aşağı çekip yenileme ve odak kartı tazelemiyor. Sabah takipçisi her açılışta iskelet görüyor, sonra kart kayboluyor (maç yoksa düzen kayar). | Yenilemeye `retry` bağla. `loading` ilk çizimde `hidden` kalabilir. |
| 4 | P2 (a11y) | AI hapı `View`'inde `accessibilityLabel` var ama `accessible` yok (`NbaRecapCard.tsx:96`). Native'de etiket okunmaz. | `accessible` ekle. |
| 5 | P2 | Kartta 2 AI özeti varken "Hata bildir" yalnız ilk maç için (`NbaRecapCard.tsx:146`). İkinci özet bildirilemiyor. | Satır başına buton ya da maç seçimi. |
| 6 | P2 | `ListHeaderComponent` her render'da yeni JSX (`index.tsx:263`). Canlı güncellemede kart da yeniden çiziliyor. Maliyet düşük. | `useMemo` ya da `React.memo(NightRecapCard)`. |
| 7 | P2 | Özet hata yollarında hiç üretilmiyor: `team_follows` ya da `nba_digest_log` okunamazsa 500 erken dönüşü özetten önce. Eşzamanlı iki çalıştırma aynı maç için iki Gemini çağrısı yapabilir; satır tek kalır. | Özet görevini erken dönüşlerden önce başlat. Gemini'den önce satırı "pending" olarak sahiplen. |

**send-nba-digest deploy güvenli: EVET.** `nba_digest_enabled=false` iken `disabled` döner. Push özete bağlı değil.
**1.1.0 istemciye OTA: HAYIR.** Bulgu 1: native yama sürümleri ve eklenti değişti. Önce yeni build (1.1.1) gerekli.

## Döngü 17

Yapan / zaman: test ajanı (kalite döngüsü 17), `date`: Thu Dec 10 16:15 TSS 2026. Kapsam: commit `67d6d77` (GELISTIRMELER 3.50, Döngü 21): sürüm 1.1.1, `src/lib/nightRecap.ts`, `useNbaRecaps` / `listNightNba`, `_shared/nbaRecaps.ts` (sahiplenme), `send-nba-digest` okuma hatası yolu, `ReportAi` `subject`.

**Kontroller:** `tsc` 0 · `eslint src` 0 · `test:functions` 348 geçti / 0 başarısız · yeni `tests/nbaDigest_d17.test.ts` 3 geçti + 1 ignored (bulgu 1) · `deno check */index.ts` temiz · PGlite 7/7, 0 FAIL · `expo-doctor` 20/20 · e2e `night_recap_ui`, `digest_ui`, `ai_report_ui`, `largefont_ui`, `settings_error_ui`, `account_ui` geçti.

**Doğrulananlar:**
- Sürüm: app.json `version` 1.1.1, `runtimeVersion` `appVersion` (OTA'lar 1.1.0 ikilisine gitmez), eas.json `appVersionSource: remote` + preview/production `autoIncrement`. Ayarlardaki sürüm satırı `Constants.expoConfig.version` okuyor → 1.1.1.
- TSİ: `nightWindow` sunucudaki `digestWindow` ile 6 anda birebir; AB yaz saati geçişleri (28 Mar / 31 Eki) etkilemiyor, çünkü `istanbulDayStartMs` sabit +3. Kart 08:59:59.999Z'de görünür, 09:00Z'de gizli (`d17 1-2`).
- NBA sekmesinde ek sorgu yok: `useMatches.all` kullanılıyor; `screenIds` dizgesi canlı yoklamada değişmediği için yeniden okuma da yok. Futbol sekmesinde dar `listNightNba` sorgusu atılıyor: FT + pencere + `or(home/away in)`, en çok 20 satır, kimlikler `Number.isFinite` süzgeçli. `matches` herkese okunur (listMatches ile aynı). Yenileme ve odak `nightRefresh` ile kartı tazeliyor.
- Sahiplenme: `upsert ignoreDuplicates` + `select` yalnız ekleyene satır döndürüyor. Eşzamanlı iki çalıştırma aynı maç için tek Gemini çağrısı yapıyor (`d16 6`).
- Okuma hatasında 500: pg_cron/pg_net yeniden denemez. Sonraki geçiş (06:35) ya da elle çağrı `claim_nba_digest` sayesinde çift push yapmaz.
- `subject`: her AI özetinde ayrı "Hata bildir"; etiket "Rockets–Lakers özeti: Hata bildir" biçiminde.

| # | Önem | Bulgu | Yer / öneri |
|---|---|---|---|
| 1 | P2 | Sahip Gemini'de hata alırsa ya da Edge `waitUntil` sırasında ölürse satır `template`'te kalıyor. Satır var sayıldığı için sonraki geçişte yeniden denenmiyor; o maç kalıcı olarak AI özetsiz kalır. Şablon doğru metin olduğu için yalnız kalite kaybı. | `nbaRecaps.ts:59-68`. Öneri: `source='template' and model is null and created_at > now()-6h` satırlarını bir kez daha dene. Dene işareti için `model='attempt'` gibi bir alan kullan, böylece bekçi reddi tekrar denenmez. Test `d17 4` (ignored). |
| 2 | P2 | Günlük sınır yalnız DB'deki `gemini` satırlarını sayıyor. Eşzamanlı iki çalıştırma aynı sayımı okuyup sınırı en çok 2 katına çıkarabilir. Bekçi reddi ve hatalı çağrılar sayılmıyor, ama maç başına en çok 1 deneme olduğu için toplam ≤ maç sayısı. | Kabul edilebilir (yalnız elle çalıştırma çakışmasında). İstenirse sayımı `model is not null` ile yap. |
| 3 | P2 | `pushDigests` içinde `deliver` (Expo ağı) fırlatırsa yakalanmıyor: 500 döner, özet görevi hiç başlamaz. Sahiplenilmiş kullanıcılar o gün bildirimsiz kalır (çift gönderim yok). | `send-nba-digest/index.ts:195` çağrısını try/catch'e al; özeti `finally`'de başlat. |

**1.1.1 AAB build'ine hazır: EVET.** Kapılar ve `expo-doctor` temiz, `runtimeVersion` 1.1.1'e geçti, versionCode EAS'ta otomatik artıyor. Bulgular yalnız sunucu (Edge) tarafında ve build'i engellemiyor.

## 1.1.1 cihaz test listesi

Yapan / zaman: test ajanı, `date`: Thu Dec 10 16:31 TSS 2026. Derleme: 1.1.1 AAB (versionCode 3, commit `67d6d77`), EAS `production` ortamı. Ortamda yalnız `EXPO_PUBLIC_SUPABASE_URL` ve `EXPO_PUBLIC_SUPABASE_ANON_KEY` var. RevenueCat, `PLAY_URL` ve `DOWNLOAD_URL` yok. Cihaz: Android (Play iç test ya da AAB'den `bundletool` APK). Hesap kimliği Ayarlar'da görünür. Test hesabı = `app_config.test_user_ids` listesindeki kimlik.

**Ortam değişkeni yokluğu: kod kontrolü**

| Değişken | Kod | Sonuç |
|---|---|---|
| `DOWNLOAD_URL` / `PLAY_URL` yok | `src/lib/growth.ts:23-31` `getDownloadUrl()` → `null` (önizleme değil) | "Paylaş" düğmesi ve davet kartı çizilmez. Davet kodu girme ve Install Referrer önerisi URL'den bağımsız çalışır. |
| `REVENUECAT_ANDROID_KEY` yok | `purchases.ts:18`, `usePremium.tsx` `purchasesEnabled=false`, `paywall.tsx:34-37` | Normal kullanıcı `ComingSoonPaywall` görür; hap "✦ Pro · yakında" der. Simülasyon yalnız test hesabında açılır. `simulate_subscription` sunucuda `is_test_user()` ile korunuyor (0012). |
| Supabase değişkenleri | `supabase.ts:13` | Biri eksikse uygulama sessizce ÖNİZLEME moduna (örnek veri) düşer. Madde 1.3 bunu yakalar. |
| `PREVIEW_MODE` | yok → kapalı | `?digest=1`, `mockFail` vb. kapılar yalnız önizlemede (`useNbaRecaps.ts`, `mockSource.ts`). |

**Riskler (P sırasıyla):**
- **P2: test hesabında satın alma görünümü.** Test hesabında hap "Pro'ya geç" der ve paywall fiyatlı simülasyon planları gösterir (T6-2). Play incelemecisinin hesabı `test_user_ids`'e eklenmemeli.
- **P2: OTA ortamı.** Bu derlemeye OTA yalnız `npm run update:prod` ile gider (`--channel production --environment production`, aynı değişken kümesi). `update:apk` preview kanalına gider, bu derlemeye ulaşmaz.

| # | Adım | Beklenen | PASS/FAIL |
|---|---|---|---|
| 1.1 | Temiz kurulum, ilk açılış | Çökme yok. Splash ekranı, ardından "Takım seç" (F5) ekranı | |
| 1.2 | Takım seçimini "Atla" ile geç | Ana ekran açılır; ikinci açılışta F5 yeniden çıkmaz | |
| 1.3 | Ana ekran başlığı | "Skor+" ve uzun tarih ("10 Aralık Perşembe"). **ÖNİZLEME rozeti YOK** (rozet varsa Supabase değişkenleri gömülmemiş demektir: FAIL) | |
| 1.4 | Ayarlar → sürüm satırı | "Sürüm 1.1.1" | |
| 2.1 | İlk takip / zil (Android 13+) | Sistem bildirim izni istenir | |
| 2.2 | İzni reddet, sonra Ayarlar'a gir | Uygulama çökmez. İzin uyarısı ya da yönlendirme görünür; anahtarlar okunur | |
| 2.3 | Sistem ayarından izni ver, uygulamaya dön | Push token kaydı (Supabase `push_tokens` satırı) | |
| 3.1 | Futbol ve NBA takımı takip et (maç ekranı ya da F5) | "★ Takip" filtresinde maçlar görünür. Ayarlar'daki takım listesinde görünür | |
| 3.2 | Takibi bırak | Listeden ve filtreden düşer | |
| 4.1 | Takipli futbol maçında başlama ya da devre arası (ya da elle `notify` tetikleyicisi) | Tek bildirim. Dokununca ilgili maç ekranı açılır | |
| 4.2 | Uygulama kapalıyken (öldürülmüş) bildirime dokun | Uygulama açılır, doğru maç gelir | |
| 5.1 | Test hesabıyla NBA takımı takip et (gece maçı olan) | `team_follows` satırı | |
| 5.2 | **Elle aç (yalnız test):** SQL Editor'de `update public.app_config set value='true'::jsonb where key='nba_digest_enabled';` ardından HEMEN `select public.call_edge_function('send-nba-digest','{"pass":2}'::jsonb);` ve sonra **kapat**: `update public.app_config set value='false'::jsonb where key='nba_digest_enabled';` (açık kalırsa 06:05/06:35 UTC cron'u tüm takipçilere gönderir) | Fonksiyon logunda `pass=2 … claimed=1 sent=1`. Telefonda "Gece ne oldu?" bildirimi; gövde ≤ 178 karakter, "canlı/anlık" yok | |
| 5.3 | Bildirime dokun | NBA maçı **Box Score** sekmesinde açılır. `nba_digest_log.opened_at` dolu | |
| 5.4 | 5.2'deki çağrıyı tekrarla (yine aç → çağır → kapat) | İkinci bildirim YOK (`claimed=0`) | |
| 5.5 | Ayarlar → "🌅 Sabah NBA Özeti" kapat, test satırını sil (`delete from public.nba_digest_log where user_id='<uuid>' and digest_date=current_date;`), 5.2'yi tekrarla | Bildirim yok. `pref_off=1`, log satırı yazılmaz | |
| 5.6 | Test sonu | `nba_digest_enabled` = `false` (kontrol: `select value from app_config where key='nba_digest_enabled'`) | |
| 6.1 | TSİ 12:00'den önce, takipli NBA takımı gece oynamışsa ana ekran | Listenin üstünde "🌙 Gece ne oldu?" kartı: skor satırı, varsa özet. AI özetinde "AI" hapı ve satır başına "Hata bildir" | |
| 6.2 | Satıra dokun / "Tüm NBA maçları" | Maç ekranı açılır / NBA sekmesine geçer | |
| 6.3 | Aşağı çekip yenile; uygulamadan çıkıp dön | Kart tazelenir, çift kart yok | |
| 6.4 | TSİ 12:00 sonrası ya da NBA takibi yokken | Kart yok, boşluk yok | |
| 7.1 | Ayarlar: tüm bildirim anahtarlarını değiştir, uygulamayı kapatıp aç | Değerler korunur (sunucu) | |
| 7.2 | Hesap kimliği, gizlilik/KVKK, hesap silme girişleri | Açılır. Silme onay ister (gerçek hesapta denemeyin) | |
| 8.1 | AI içeriğinde (maç analizi ya da gece özeti) "Hata bildir" | Sayfa açılır. Seçim yokken "Gönder" pasif (gri). Seç → Gönder → "Hata bildirildi" | |
| 8.2 | Aynı içerikte tekrar bildir | Tekrar kayıt yok (`ok`). Arayüz "bildirildi" kalır | |
| 9.1 | Normal hesapla Pro hapına dokun | "✦ Pro · yakında" ekranı. Fiyat ya da satın alma düğmesi YOK | |
| 9.2 | Test hesabıyla Pro hapı | Simülasyon paywall'u. Abone ol → Pro içerik açılır (yalnız test) | |
| 9.3 | Maç ekranı / ayarlar | "Paylaş" düğmesi ve davet kartı GÖRÜNMEZ (`DOWNLOAD_URL` yok) | |
| 10.1 | Android yazı boyutu en büyük / ekran boyutu varsayılan, 360 dp cihaz | Başlık iki satır, marka bölünmez. Tarih kırpılmaz. Gece kartı, puan durumu, hata bildir sayfası taşmaz | |
| 10.2 | ×1.3 ile Ayarlar ve maç sekmeleri | Metin kırpılmaz, düğmeler ≥ 48 dp | |
| 11.1 | Uçak modunda soğuk açılış | Hata durumu ve "Yeniden dene". Çökme yok | |
| 11.2 | Açıkken ağ kesilir, sonra gelir | Yenileme hatası bandı; ağ gelince yenile çalışır | |
| 11.3 | Çevrimdışı ayar değiştir | Hata mesajı. Değer geri alınır ya da uyarılır (sessiz kayıp yok) | |
| 12.1 | `npx eas-cli@latest update:list` (ya da EAS panosu) | Kanal `production`, runtime `1.1.1`. Derlemenin `expo-updates` kanalı production | |
| 12.2 | (İsteğe bağlı, zararsız bir metin değişikliğiyle) `npm run update:prod` → uygulamayı iki kez soğuk aç | Yeni JS iner, ikinci açılışta görünür. 1.1.0 cihazlar bu OTA'yı ALMAZ | |
| 12.3 | 1.1.0'dan Play üzerinden 1.1.1'e güncelle | Takipler, ayarlar ve oturum korunur (aynı anonim hesap) | |

## Döngü 18

Yapan / zaman: test ajanı (kalite döngüsü 18), `date`: Thu Dec 10 20:44 TSS 2026. Kapsam: commit `f130485` (GELISTIRMELER 3.51-3.52, Döngü 22-23): tek anahtarlı ücretli mod (`paidMode.ts`, `apiFootball.refreshPaidConfig`, 0028 `football_paid_config`), [K-API] bayrakları, `footballBudget.ts`, `scripts/verify-paid-api.mjs`, `nbaRecaps` yeniden deneme, T8-1 / T9-1..4. Prod: Edge deploy edildi, 0028 UYGULANMADI. Prod'da yalnız SELECT çalıştırıldı (`net._http_response`, `cron.job`, `app_config`, `matches`, `sync_state`) ve Edge log sorgusu yapıldı. Kota harcayan çağrı yok.

**Kontroller:** `tsc` 0 · `eslint src` 0 · `test:functions` 366 geçti / 0 başarısız · `deno check */index.ts` temiz · PGlite 7/7, 0 FAIL (0028: anon yok, degraded → active false, bozuk features → açık, cron'a dokunmaz, idempotent) · `expo-doctor` 20/20 · e2e `night_recap_ui`, `standings_ui`, `ht_ui`, `alerts_ui`, `settings_error_ui`, `lineup_ui` geçti.

**Doğrulananlar:**
- **0028 yokken davranış değişmiyor:**
  - Edge: `football_paid_config` hatasında `api_paid_for('football')` okunuyor, özellikler açık sayılıyor.
  - İstemci: `isMissingRpc` PGRST202, PGRST205 ve 42883'ü tanıyor; `footballPaidConfig` → `isApiPaid` (prod `api_paid=false`).
  - `usePaidFeature('standings')` false döndüğü için puan durumu gizli kalıyor.
- **Anahtar güvenliği:** `verify-paid-api.mjs` anahtarı yalnız env'den okuyor; ekrana, dosyaya ya da hata metnine yazmıyor.
- **Bütçe tahmini:** `footballBudget` hesabı tutarlı. 9-24 UTC dakikalık liste + canlı detay ⌈n/20⌉ + fikstür + puan durumu + HT + önizleme; ×1,5 + 500 ≤ 7.500.
- **Prod durumu:** `skor-sync-live` yanıtları 202 `{"accepted":true,"mode":"live"}`. `budget` alanı bu yanıtta HİÇ gelmez: iş `waitUntil` ile yürüyor, `budget` yalnız `schedule` sonucunda ve yalnız ücretli modda log'a yazılıyor. Soruldukta 18:00 UTC cron'u henüz çalışmamıştı (DB saati 17:40Z).
- **Tasarım:** T8-1 ve T9-1..4 tasarım tur 9'da ONAY; e2e geçiyor.

| # | Önem | Bulgu | Yer / öneri |
|---|---|---|---|
| 1 | **P0 (operasyon)** | API-Sports hesabı **askıya alınmış**. Tüm `sync-matches` ve `sync-nba` çağrıları `{"access":"Your account is suspended, check on https://dashboard.api-football.com."}` alıyor. Log penceresinin tamamında (≥ 24 sa) hiç başarılı çağrı yok: 36+ hata, 09:00Z schedule `scheduled:0`. `matches` son güncelleme: futbol `2026-11-24 09:00Z`, NBA `2026-11-24 06:00Z`; bugün 0 maç. NBA tick'i bu yüzden hep `no_window`. Uygulama 16 gündür bayat veri gösteriyor. Sabah özeti, gece kartı ve 1.1.1 cihaz testi (canlı veri) bu durumda çalışamaz. | Kod dışı. Panoda askıya alma nedenini çöz (ödeme / ToS / çoklu hesap). Ücretli geçiş (B adımları) ve `nba_digest_enabled=true` bu çözülene kadar bekletilmeli. Uygulamada "veri güncellenemiyor" bandı var mı, kontrol edilmeli (Son güncelleme etiketi eski tarihi gösterir). |
| 2 | P2 | Ücretsiz modda devre arası otomatik kuyruğu kapandı (`halftime_auto`). Ama Ayarlar'daki "⏸ Devre Arası AI Raporu" satırı `paidOnly` değil ve hâlâ "İlk yarı bitince … özeti" vaat ediyor (`settings.tsx:28`). Daha önce ücretsizde takipçilere giden HT push'u artık yalnız bir Pro kullanıcı istek atarsa gidiyor (Pro satışta değil → fiilen hiç). FollowBar metni doğru güncellenmiş. Pazarlama metni HT'yi zaten [K-API] sayıyor; çelişki yalnız Ayarlar'da. | Satırı `usePaidFeature('halftime_auto')`'a bağla, kapalıyken SOON metnini göster (pressure/red_card gibi). |
| 3 | P2 | `nbaRecaps` yeniden deneme yarışı: ilk sahip Gemini'yi beklerken (satır `template`, `model=null`) eşzamanlı ikinci çalıştırma (elle çağrı ya da yavaş arka plan + geçiş 2) satırı "başarısız" sanıp `retry` ile sahipleniyor. Aynı maça ikinci Gemini çağrısı yapılıyor. Satır tek kalıyor (ilk yazan kazanır), yalnız çağrı israfı. | Yeniden denemeyi yaş koşuluna bağla: `created_at < now() - 10 min`. |
| 4 | P2 | 0028 uygulanıp `api_paid=true` yapıldığında, `plan_state` yokken istemci `active=true` görüyor ve ücretli metinleri gösteriyor. Edge ise `/status` doğrulanana kadar ücretsiz yolda kalıyor (≤ 1 dk; `/status` erişilemezse süresiz). Askıya alınmış hesapta `/status` hata verir → istemci Pro özelliği vaat eder, Edge üretmez. | Runbook: `api_paid=true`'dan ÖNCE `verify:api` + `football_plan_state='paid'` kaydı. Ya da `active`'i `plan_state='paid'` şartına bağla. |
| 5 | P2 | `verify-paid-api.mjs` hata ipucu yalnız "token"u anlatıyor. "access … suspended" yanıtı genel HTTP hatası gibi görünür. | `access` anahtarı için "hesap askıda: panoyu kontrol edin" mesajı. |

**OTA kararı (production kanalı, runtime 1.1.1): EVET, güvenli.** `67d6d77..f130485` arasında native fark yok: package.json'da yalnız `verify:api` betik satırı var; app.json ve eas.json değişmedi; `expo-doctor` 20/20. OTA yalnız 1.1.1 kurulumlarına gider. Not: bulgu 1 çözülmeden OTA kullanıcıya görünür fayda getirmez.
**0028 prod'a uygulama güvenli: EVET.** Prod'da `api_paid=false` ve `football_plan_state` yok; 0028 sonrası `active=false` olur ve davranış değişmez. Cron'a dokunmuyor, tek işlem, geri dönüşü var. `api_paid=true` adımı bulgu 1 ve 4 çözülene kadar YAPILMAMALI.

## Döngü 19

Yapan / zaman: test ajanı (kalite döngüsü 19), `date`: Thu Dec 10 21:00 TSS 2026. Kapsam: commitlenmemiş Döngü 24 ağacı (GELISTIRMELER 3.53):
- 0028 `plan_verified`
- askı tanıma (`quota.ts` `suspendedReason` / `createSuspendWarner`, `apiFootball`, `nbaApi`, `verify:api` çıkış 3)
- Ayarlar `halftime_auto`
- `nbaRecaps` 10 dk kuralı ve 2 cümle sınırı
- kart `numberOfLines 5`

**Kontroller:**
- `tsc` 0 · `eslint src` 0 · `deno check */index.ts` temiz · `expo-doctor` 20/20
- `test:functions` 374 geçti / 0 başarısız
- Yeni `tests/nbaDigest_d19.test.ts`: 2 geçti + 1 ignored (bulgu 1)
- PGlite 7/7, 0 FAIL. 0028 D24 vakaları geçti: kayıt yok → false, api_paid'den eski kayıt → false, yeni kayıt → true, degraded → false.
- e2e `alerts_ui`, `night_recap_ui`, `settings_error_ui`, `standings_ui` geçti.

**Doğrulananlar:**
- **0028 `plan_verified` mantığı:**
  - `active` için üç şart: `api_paid`, `plan_state='paid'` ve `plan_at >= paid_at`.
  - Eşit zaman damgası (aynı işlem) doğrulanmış sayılır. Bu güvenli, çünkü kaydı yalnız Edge `/status` sonrası `record_football_plan` yazar.
  - `record_football_plan` her `/status` kontrolünde `updated_at`'i yeniler (≤ 10 dk). Kapat/aç sonrası eski kayıt geçersiz kalır, ilk yeni kontrolde yeniden geçerli olur. Runbook'un açma satırında (`ucretli-gecis.md:135`) `updated_at = now()` var.
- **Askı tanıma:**
  - Yalnız `access` / `errors.access` / `errors[]` içinde "suspend" geçerse askı sayılıyor. "not subscribed", token, plan hataları ve yanıt verisindeki "Match Suspended" askı sayılmıyor (`d19 3`); yanlış pozitif yok.
  - 10 dk sınırlayıcı instance başına çalışıyor. Edge instance'ları her çağrıda yeniden başladığı için pratikte cron çağrısı başına 1 satır basılıyor (24 saatte ~36 satırdan daha az gürültü değil, ama tek ve tanınır satır).
  - `verify:api`: `/status` ya da örnek istek askıdaysa çıkış kodu 3; anahtar hiçbir yere yazılmıyor.
- **Ayarlar `halftime_auto`:** Satır `paidOnly` + `usePaidFeature('halftime_auto')`. Kapalıyken anahtar `false` görünür ve SOON metni çıkar. Kayıtlı eski `true` tercihi sunucuda korunur ve kaydetmede ezilmez (`value={soon ? false : …}` yalnız gösterim). Özellik açılınca tercih aynen geçerli olur.
- **Özet yeniden deneme:** 10 dk kuralı hem okumada (yaş) hem CAS'ta (`created_at < now-10dk`) var. `created_at` ayrıştırılamazsa yeniden denenmez (güvenli taraf). Pratikte 06:05 satırı 06:35 geçişinde yeniden denenir; 06:35'te yazılan satır o gün denenmez.
- **Kart:** `numberOfLines 5` e2e x1.3'te taşmıyor.

| # | Önem | Bulgu | Yer / öneri |
|---|---|---|---|
| 1 | P2 (yüksek) | `recapSentences` Türkçe sıra sayılarını cümle sonu sayıyor. "4. çeyrekte", "2. uzatmada", "A.J. Green" fazladan cümle sayılıyor: "Rockets 4. çeyrekte farkı açtı. J. Smith 31 sayı attı." → 3 → reddedilir → şablon. Prompt "çeyrek" ve "uzatma" dilini istediği için sık görülecek; geçerli AI özetleri boşa gider. "Dr." gibi çok harfli kısaltmalar da sayılıyor (seyrek). Mock örneği ("3. çeyrekteki", tek cümle) şans eseri 2 sayılıp geçiyor. | `nbaDigest.ts` `recapSentences`: noktadan önce rakam varsa (`(?<!\d)`) ve `X.Y.` baş harf zincirinde sayma. Test `d19 2` (ignored). |
| 2 | P2 | `plan_verified` `app_config.updated_at`'e dayanıyor ama bu alanı güncelleyen tetikleyici yok. `api_paid` `updated_at` verilmeden açılırsa (elle ya da eski runbook satırı; `ucretli-gecis.md:228` kapatma satırında da yok) eski bir `paid` kaydı yeniden geçerli sayılır. İstemci Edge doğrulamasından önce ücretli arayüz gösterir. | 0028'e `before update` tetikleyicisi: `value` değişince `new.updated_at = now()`. Ya da `:228`'e `updated_at = now()` ekle ve runbook kuralı yap. |
| 3 | P3 | `nbaApi` askı hatasında `live=all → tarih sorgusu` yedeği ikinci kez istek atıyor (askıda kota yok; yalnız log). | Askı hatasında yedeğe geçme. |

**5 Edge fonksiyonunu deploy etmek güvenli: EVET.** Askı yalnız daha net loglanıyor; davranış değişmiyor. Bulgu 1 AI özetlerini daha sık şablona düşürür (zarar yok, kalite kaybı); deploy'dan önce düzeltilmesi önerilir.
**1.1.1 OTA güvenli: EVET.** `f130485`'e göre package.json, app.json ve eas.json değişmedi; `expo-doctor` 20/20. İstemci farkı yalnız `settings.tsx` ve `NbaRecapCard.tsx` (JS).

## Döngü 20

Yapan / zaman: test ajanı (kalite döngüsü 20), `date`: Thu Dec 10 21:50 TSS 2026. Kapsam: commit `c752596` (GELISTIRMELER 3.53-3.56, Döngü 24-27): N1 tazelik şeridi (`lib/freshness.ts`, `useFreshness`, `FreshnessBanner`, maç ekranı "(gecikmiş)"), futbolda askıda erken durma, `store_shots` `ONLY=`. Prod: yalnız log okuma (`query_logs`, `list_edge_functions`) ve SELECT; kota harcayan çağrı yok.

**Kontroller:** `tsc` 0 · `eslint src` 0 · `test:functions` 394 geçti / 0 başarısız · `deno check */index.ts` temiz · PGlite 7/7, 0 FAIL · e2e `stale_banner_ui` (alert rolü, kapatma, x1.3), `refresh_error_ui`, `home_error_ui`, `largefont_ui`, `night_recap_ui`, `lineup_ui` geçti.

**N1 doğrulama:**
- **Sağlıklı canlı maç:** `updated_at` her tikte yazılıyor. Eşikler: ücretli 10 dk / 1 dk cron; ücretsiz 45 dk / 30 dk cron. HT canlı sayılıyor.
- **Sezon arası:** Liste boşsa son 5 geçmiş satır okunuyor; bunlar FT ise alarm yok.
- **TBD:** Yedek sorguda sayılmıyor. Listede TBD, NS gibi 45/20 dk kuralına bağlı.
- **Ücretsiz 12-22 UTC (15:00-01:30 TSİ) penceresi:**
  - Pencere öncesi başlayan maç (ör. Süper Lig 13:30 TSİ = 10:30Z) 11:15-12:00Z arasında şeridi açar. Bu yanlış alarm DEĞİL: liste maçı gerçekten NS gösteriyor, skor gerçekten gecikmiş.
  - 23:15Z `skor-sync-cleanup` (mode live) son canlıları kapatıyor. İzlenen ligler (Avrupa + TR) bu pencereye sığıyor.
- **Yedek sorgu:** `select fixture_id, status_short, kickoff_at, updated_at … lt(kickoff_at, now) order desc limit 5`. Yalnız liste boşken ve `all` değişince çalışıyor. `matches` herkese okunur (listMatches ile aynı RLS). Maliyet ihmal edilebilir.
- **"Liste yenilenemedi" ile çakışma:** Tek şerit kuralı var: `refreshError` öncelikli, `loading` iken gizli (`index.tsx`).
- **Erişilebilirlik:** `accessibilityRole="alert"`, kapatma düğmesi ayrı. x1.3 / 360 px'te taşma yok (e2e).

**Prod askı:**
- `sync-matches` v24 (18:30Z): tek tanınır satır (`[api-sports] HESAP ASKIDA (API-Football) …`) ve tek `live HATA API-Football: HESAP ASKIDA (access suspended)`. v23 (18:00Z) eski uzun JSON hatasını basıyordu.
- `c752596` = `sync-matches` v25, 18:45Z'de deploy edildi. Rapor anında (18:49Z) v25 henüz çalışmamıştı.
- Canlı modda zaten tek istek atılıyor (`live=all` ilk istekte düşer). Erken durmanın asıl etkisi `schedule` (09:00Z) ve puan durumu döngüsünde: kod incelemesinde `syncSchedule` gün döngüsü, `getFixturesByIds` ve `syncStandings` (`isFatal` → `reason:'suspended'`, kalan ligler `skipped`) ilk askı hatasında duruyor; Deno testleri geçiyor. Prod'da ilk gözlem yarın 09:00Z.
- `matches`: 18 futbol satırı geçmiş kickoff'la NS'te takılı (son kickoff 2026-11-25 20:00Z, askı öncesi/sırası).

**store_shots `ONLY=`:** `shots[i]` indeksle atanıyor; `want(i)` dışındaki kareler çekilmiyor ve yazılmıyor. Öne çıkan grafik yalnız 01 seçiliyse üretiliyor (`featureCrop` yalnız orada dolar). PNG doğrulaması da yalnız seçilen dosyalara yapılıyor. `alt-metinler.txt` her zaman tüm kareler için yeniden yazılıyor (metin FRAMES'ten; görüntü dosyasına dokunmaz). Diğer kareler kırılmıyor. (Repo dosyalarını değiştireceği için betik çalıştırılmadı.)

| # | Önem | Bulgu | Yer / öneri |
|---|---|---|---|
| 1 | P2 | Askı kalktıktan sonra 18 eski futbol satırı (24-25 Kas) NS'te takılı kalacak. Fikstür döngüsü yalnız −1…+1 günü yeniden yazar. Liste o gün boşsa (milli ara) yedek sorgu son 5 geçmiş satıra bakar; bunlar takılı NS ise şerit kalıcı "Skorlar gecikmiş" der. NBA'de de ertelenen maç `normalizeStatus` gereği NS kalır (All-Star arası gibi boş günlerde aynı risk). | Askı kalkınca bu fikstürleri bir kez `ids=` ile tazele ya da PST/CANC yap. Ya da `assessFallback`'te 48 saatten eski NS'i sayma. |
| 2 | P3 | Şerit gövdesi saati cihaz saat diliminde (`freshnessLabel`, `toLocaleTimeString`); uygulamanın geri kalanı TSİ. Yurt dışında "en son 19:42" farklı saat gösterir. | Maç ekranındaki `clockTime` ile aynı kural; tutarlı, bilgi. |

P0/P1 yok. Not: Döngü 18 P0'ı (API-Sports hesabı askıda) sürüyor; N1 şeridi bu durumu kullanıcıya dürüstçe gösteriyor.

## Döngü 21

Yapan / zaman: test ajanı · Fri Dec 11 02:41 TSS 2026 · kapsam: Döngü 28 (GELISTIRMELER 3.57, commit edilmemiş ağaç)

**Kapılar:** tsc 0 · eslint src 0 · test:functions 410 geçti / 0 kaldı / 1 yok sayıldı (yeni `tests/stuck_cache_d21.test.ts`) · deno check */index.ts 0 · PGlite 7/7 · expo-doctor 20/20 · e2e: cache_ui, stale_banner_ui, refresh_error_ui, home_error_ui, skeleton_ui, largefont_ui, preview_ui, nba_ui, daystrip_ui, night_recap_ui hepsi geçti. Native fark yok (app.json/eas.json değişmedi; package.json yalnız e2e satırı).

**stuckFixtures:** pencere 3 sa – 30 gün doğru. Döngü yok: mapCore ve NBA upsert `updated_at=now` verir, yanıtta olmayan id damgalanır, iki durumda da upd > ko. Ertelenip yeni tarih alan maç, fikstür döngüsü yeni kickoff yazınca yeni başlamadan 3 sa sonra bir kez daha aday olur (test). Kota bekçisi her istekten önce çalışır (`hasQuotaForOptional` / `hasNbaQuota`). Kısmi kotada yalnız istenen id damgalanır. NBA ücretsiz +3 istek/gün (100'de). Futbol ücretsiz 6/gün, prod 18 aday 3 günde biter. Askıda çalışmaz: tarih döngüsü askıda throw eder, stuck fetch de `isFatal` ile yeniden fırlatır.

**Prod (yalnız SELECT):** futbol 18 aday, Dün–Yarın penceresi 0 satır, son yazım 2026-11-24 09:00Z. NBA 0 aday.

**Bulgular**
1. **P1 — 48 sa kuralı prod'da tek uyarıyı kaldırıyor.** Liste boş, askı 17 gün. Yedekteki 5 satırın hepsi 24–25 Kasım NS ve hepsi süzülüyor. OTA sonrası kullanıcı yalnız "Bugün için bu filtrede maç yok." görecek; şerit yok. Bugünkü sürümde şerit görünüyor. Öneri: boş listede yedek kararını başlama saatine değil son veri yazımına (max `updated_at`, ör. > 26 sa) bağla. Askıda bu değer ilerlemez; düzelince stuck/schedule damgasıyla kendiliğinden kalkar. Kanıt: `stuck_cache_d21` BULGU 1 (ignore).
2. P2 — Askı 30 günü aşarsa (24 Kasım satırları için 25 Aralık) takılı satırlar pencereden çıkar ve kalıcı NS kalır. İstemcide 48 sa kuralı gizler. Veri yanlış kalır ama zararsız.
3. P3 — `refreshStuckFootball.write` upsert hatasını fırlatır. Bu durumda schedule 500 döner ve standings atlanır. Fikstürler önceden yazıldığı için etkisi az.
4. P3 — Önbellekteki CANLI satırlar (≤ 48 sa) ağ yanıtına kadar "canlı" rozeti ve liveCount gösterir. Etiket var, kısa süreli.
5. N3 temiz: AsyncStorage hataları yutuluyor, 400 satır tavanı var, spor anahtarı ayrı. 48 sa / ileri tarih / bozuk JSON / boş liste reddediliyor. Önbellek gösterilirken N1 şeridi gizli, refreshError şeridi önbellekli listenin üstünde. Aynı bağlamda yeniden yüklemede etiket parlaması görülmedi (store_shots için sızıntı yok). Testler her e2e'de yeni bağlam kullanıyor.

**Karar:** sync-matches ve sync-nba deploy güvenli (askıda kod yolu çalışmaz, kota sınırlı). OTA teknik olarak güvenli, ama hesap askıdayken önerilmez: bulgu 1 kullanıcıya görünen tek gecikme uyarısını kaldırır. Bulgu 1 düzeltilsin ya da hesap açılsın, sonra OTA.

## Döngü 22

Yapan / zaman: test ajanı · Fri Dec 11 02:57 TSS 2026 · kapsam: Döngü 29 (GELISTIRMELER 3.58, commit edilmemiş ağaç)

**Kapılar:** tsc 0 · eslint src 0 · test:functions 413 geçti / 0 kaldı / 1 yok sayıldı (d21 BULGU 1 artık geçiyor; yeni d22 BULGU 1 yok sayıldı) · deno check 0 · e2e cache_ui, stale_banner_ui, refresh_error_ui, home_error_ui, skeleton_ui, largefont_ui, nba_ui, preview_ui hepsi geçti.

**1. Boş liste kuralı (prod, yalnız SELECT, istemci sorgusunun eşleniği):**
- Futbol: son yazım 2026-11-24 09:00Z. Son 5 geçmiş satır 25 Kasım 20:00Z NS, hepsi son yazımdan sonra başlıyor. Şerit bugün görünür.
- NBA: son yazım 2026-11-24 06:00Z. Son yazımdan sonra başlayan satır 0 (en büyük kickoff 24 Kasım 03:00Z, hepsi FT). Şerit görünmez. Bkz. bulgu 1.
- Yanlış alarm: sağlıklı senkronda sezon arası, All-Star ve milli arada pencere boştur. "Son yazımdan sonra NS" satırı oluşmaz, alarm yok. Ertelenen NBA maçı her gün yeniden damgalanır, alarm yok.
- Saat dilimi: kıyaslar epoch ms ile yapılıyor (ISO `+00`), cihaz saat diliminden bağımsız. Yalnız etiket cihaz saatini kullanır (bilinen P3).
- Maliyet: yeni `order updated_at desc limit 1` sorgusunun indeksi yok, sıralı tarama yapar. Tablo 168 satır, ihmal edilir. Sorgu yalnız liste boşken çalışır. RLS mevcut `matches` okuma politikası, yeni yetki yok.

**2. 30 gün sınırı kalktı:** çalıştırma başına tavan (ücretsiz futbol 6, NBA 3, ücretli 40 id / 2 istek) ve kota bekçisi, satır sayısından bağımsız. Toplam maliyet satır başına bir kez. Sıralama `kickoff_at desc`, en yeni önce. Doğru.

**3. Hata yutma:** yazım hatasında damga atılmaz, satırlar sonraki schedule'da yine aday olur. Maliyet çalıştırma başına tavanla sınırlı: ücretsiz futbol ≤ 6/gün, NBA ≤ 3/gün. Sonsuz döngü yok, ama kalıcı bir yazım hatası bu tavanı her gün yakar. Aynı en yeni id'ler tekrar seçildiği için eskiler aç kalır. P3.

**4. Önbellekteki canlı satır:** rozet ve dakika yerine "önbellek" yazıyor. Erişilebilirlik etiketi "önbellekteki son durum, güncel durum yükleniyor" (4 satır doğrulandı). Canlı sayısı gizli. Canlı filtresi önbellekte boş döner.

**Bulgular**
1. P2 — Prod NBA sekmesinde 17 günlük askıya rağmen şerit yok. Askı başladığında ileri tarihli satır yoktu. Bu, belgelenmiş "bilinen sınır" ve bugün gerçekleşiyor. Gerileme değil: önceki sürümde de NBA'de şerit yoktu. Kalıcı çözüm sunucu nabzı (ör. `app_config` sport_last_ok_at, boş pencerede de başarılı senkronla damgalanır) + 26 sa eşiği. Kanıt: `stuck_cache_d21` d22 BULGU 1 (ignore).
2. P3 — Damgalanmış NS satırları silinmiyor ve 30 gün sınırı da yok. Yükleme `limit 200` en yeni NS satırları getirir; damga süzgeci istemcide uygulanır. Damgalı satır 200'ü aşarsa eski adaylar hiç seçilmez. Yakın vadede gerçekçi değil. Öneri: `updated_at < kickoff_at` süzgecini SQL'e (rpc/view) taşı.
3. P3 — Önbellek gösterilirken Canlı filtresi "maç yok" boş durumu gösterir (ağ yanıtına kadar).

**Karar:** sync-matches ve sync-nba deploy güvenli. OTA artık güvenli: futbolda askı uyarısı geri geldi, NBA'de gerileme yok.

## Döngü 23

Yapan / zaman: test ajanı · Fri Dec 11 03:16 TSS 2026 · kapsam: Döngü 30 + 0029_sync_heartbeat.sql (GELISTIRMELER 3.59, commit edilmemiş ağaç)

**Kapılar:** tsc 0 · eslint src 0 · test:functions 419 geçti / 0 kaldı · deno check 0 · PGlite 7/7 (zincirde 0029: tekrar uygulama, 17→16, zincir-28/29, geri dönüş ve geri dönüşten sonra yeniden uygulama hepsi OK) · e2e cache_ui, stale_banner_ui, refresh_error_ui, home_error_ui, skeleton_ui, nba_ui geçti.

**1. 0029:**
- Yetkiler: `sync_heartbeat()` public ve anon'dan geri alınmış, authenticated ve service_role'e verilmiş. `stuck_fixture_candidates` yalnız service_role'de, authenticated reddediliyor (PGlite).
- İkisi de security definer ve `search_path=''`.
- Tekrar uygulanabilir: `create or replace` ve tohumda `on conflict do nothing`. Edge'in yazdığı nabız ezilmiyor.
- Geri dönüş: tek işlem, sınandı.
- Tohum: sporun son `matches.updated_at` değeri. Bugün uygulanırsa futbol 2026-11-24 09:00Z, NBA 2026-11-24 06:00Z olur. İkisi de 26 saatten eski, yani iki sekmede de şerit çıkar. d22 bulgu 1 (NBA) kapanıyor.
- Prod app_config (yalnız SELECT): 9 anahtar var, `sync_heartbeat_*` yok, çakışma yok.
- Prod'da 0028 de uygulanmamış (`football_paid_config` yok). 0029 0028'e bağlı değil.

**2. Nabız yazımı:**
- Yalnız çalışma başarıyla biterse yazılıyor. Schedule için ek koşul: en az bir tarih yanıtı (`apiOk: datesOk > 0`). NBA tick için koşul: `syncLive` başarılı.
- Askıda yazılmıyor. `apiGet` ve `nbaGet` hata gövdesinde (`errors`) fırlatıyor, `syncLive` ilk istekte fırlatıyor, `.then` atlanıyor.
- Kısmi başarı:
  - Tarihlerin bir kısmı askı dışı hatayla düşerse nabız yine yazılır (doğru).
  - Puan durumu askıda fırlatırsa çalışmanın tamamı hata sayılır ve nabız yazılmaz (temkinli, kabul).
  - Kota bitince API `errors` döner ve fırlatılır, nabız yazılmaz.
- NBA tick yolunda boşta (`idle`) dönen tick nabız yazmaz. Bu sorun değil: schedule (20:00Z) maçsız günde de en az bir tarih yanıtıyla damgalar.

**3. İstemci:**
- Nabız varsa karar yalnız ona bağlı: 26 saatten eskiyse şerit. Etiketteki saat nabız saati.
- Nabız yoksa ya da RPC hatası, null veya oturum yoksa Döngü 29 kuralı geçerli (stale_banner 6b).
- Önbellekte Canlı filtresi "Güncel durum yükleniyor" gösteriyor, "maç yok" demiyor (cache_ui).

**4. Döngüsel başlangıç:** başlangıç = (UTC gün × limit) mod n. Kayan pencere tüm adayları kapsar, yani adil. İki küçük yan etki var (P3):
- Aday sayısı limiti aşınca "en yeni önce" sırası bozulur.
- Ücretli schedule günde 2 kez çalıştığı için aynı gün aynı pencere seçilir. Kalıcı yazım hatasında ikinci çalıştırma boşa gider.

**Bulgu:** P0/P1 yok. Yalnız yukarıdaki P3'ler var.

**Karar:**
- 0029 prod'a: güvenli.
- sync-matches ve sync-nba deploy: güvenli. 0029 olmadan da çalışır: RPC hatasında eski aday sorgusu kullanılır, nabız yazımı migration istemez.
- OTA: güvenli. 0029 yoksa istemci eski kurala döner.
- Önerilen sıra: 0029, sonra iki Edge deploy, en son OTA. OTA en sona, istemci nabzı ilk açılışta bulsun diye.

## Döngü 24

Yapan / zaman: test ajanı · Fri Dec 11 04:10 TSS 2026 · kapsam: Döngü 31 + 0030_quiet_hours.sql (GELISTIRMELER 3.60, commit edilmemiş ağaç)

**Kapılar:** tsc 0 · eslint src 0 · test:functions 430 geçti / 0 kaldı · deno check 0 · PGlite 7/7 (0030 için 21 OK) · e2e quiet_hours_ui (20 OK), stale_banner_ui, cache_ui, refresh_error_ui, home_error_ui, settings_error_ui, largefont_ui, growth_largefont_ui, alerts_ui, digest_ui geçti.

**1. 0030 ve eski istemci uyumu:**
- Prod'da (yalnız SELECT) tek tanım var: `set_notification_prefs` 6 parametre, 1 varsayılan. 5 parametreli artık sürüm yok, yani 9 parametreli tanımla PGRST203 belirsizliği oluşmaz.
- `notification_prefs` kolonlarında `quiet_*` yok, çakışma yok.
- PostgREST RPC'yi adlı argümanla (`p_x := …`) çağırır, çözümü Postgres yapar. 5 ya da 6 adlı çağrı 9 parametreli tanıma varsayılanlarla bağlanır (PGlite: 5 ve 6 adlı çağrı sessiz saati ezmiyor).
- drop ve create tek işlemde, aradaki pencere dışarıdan görünmez.
- Şema önbelleği: prod'da `pgrst_ddl_watch` ve `pgrst_drop_watch` olay tetikleyicileri var. NOTIFY otomatik gider, elle `NOTIFY pgrst` gerekmez.
- Önbellek yenilenene kadar (≤ ~1 sn) eski istemciler etkilenmez: önbellekteki 6 adlı imza ad kümesi olarak eşleşir, Postgres yeni tanıma bağlar.
- Bu kısa sürede yalnız 9 adlı yeni istemci PGRST202 alabilir. OTA 0030'dan sonra çıkacağı için pratikte yok; istemci yine de PGRST202'de 6 adla yeniden dener.

**2. Sessiz saat süzgeci:**
- Tüm push yolları `filterByPref` → `filterQuiet` üzerinden geçiyor: maç başladı (`teamEvents` → `notifyFollowers`), alarmlar ve kırmızı kart (`process-alert`), devre arası (`generate-halftime`), sabah özeti (`send-nba-digest`). `pushToUsers` da aynı süzgeçten geçiyor. Süzgeci atlayan `deliver` çağrısı yok.
- "Şüphede gönderme": okuma hatasında bir kez yeniden deneniyor, yine olmazsa yalnız o parçanın (≤ IN_CHUNK) kullanıcıları düşüyor, push'un tamamı kesilmiyor. Tür süzgeciyle tutarlı. Sessizlik tercihi açıkken yanlışlıkla gece bildirim gitmesinden iyidir.
- 42703 (0030 yok) gelirse süzgeç atlanıyor.
- Gece yarısını geçen aralık doğru: `[start, end)`, `start>end` sarıyor, `start=end` kapalı (testlerde ve e2e'de).
- TSİ: `Intl` + `Europe/Istanbul`, `h23` ve `%24` koruması var.
- Sabah özeti (cron 06:05/06:35Z = 09:05/09:35 TSİ) varsayılan 23–08 aralığından etkilenmez.

**3. pickStuck:** en yeni ⌊limit/2⌋ aday her çalıştırmada başta, kalan yuvalar geri kalanlarda dönüyor. Seçim yeniden eskiye sıralı.
- `rotateMs` ücretli futbolda 12 sa: 03Z ve 15Z ardışık indeks alır, aynı pencere seçilmez. Ücretsiz futbol ve NBA 24 sa.
- P3: Kalıcı yazım hatası alan en yeni id'ler baş yuvaları kalıcı olarak tutar (yarım tavan boşa gider). Kabul edilebilir.

**4. T12-1/2:** `tone="info"` yalnız FreshnessBanner'da kullanılıyor. Varsayılan uyarı (InviteCard, ProWaitlist, settings, index refreshError) ve `pro` stilleri değişmedi. Simge 🕒, nötr kenar.

**5. Ayarlar:**
- 0030 yokken (`?quiet=0`, 42703 → `quiet_enabled` null) satır gizli ve diğer tercihler kaydediliyor.
- x1.3 ölçekte 390 ve 320 px'de taşma yok (ölçüm 0, ekran görüntüsü `e2e/shots/d24_quiet_x13_320_row.png`).

**Bulgu:** P0/P1/P2 yok. Yalnız 3'teki P3 var.

**Karar ve sıra:**
1. 0029 (önceden onaylandı, prod'da hâlâ yok).
2. Edge deploy: pushUsers/notify'ı içe aktaran tüm fonksiyonlar birlikte gitmeli: sync-matches, sync-nba, process-alert, generate-halftime, send-nba-digest. Yalnız sync-* deploy edilirse alarm, devre arası ve özet yollarında sessiz saat çalışmaz. Deploy 0030'suz güvenli (42703 → süzgeç atlanır).
3. 0030: güvenli (eski 5 ve 6 adlı istemciler çalışır).
4. OTA: güvenli, en son.

## Döngü 25

Yapan / zaman: test ajanı · Fri Dec 11 05:30 TSS 2026 · kapsam: Döngü 32 (GELISTIRMELER 3.61; F8 Takvime ekle, T13-1/2; yalnız istemci)

**Kapılar:** tsc 0 · eslint src 0 · test:functions 439 geçti / 0 kaldı (yeni `tests/calendar_d25.test.ts` +4) · deno check 0 · expo-doctor 20/20 · e2e calendar_ui, quiet_hours_ui, ht_ui, lineup_ui, nba_ui, largefont_ui, share_ui, settings_error_ui geçti.

**1. calendar.ts / CalendarButton:**
- Saat: `dates` UTC `Z` biçiminde, Google kullanıcının saat dilimine çevirir. Açıklamadaki etiket sabit +3 TSİ.
- Gece yarısı, yıl sonu ve ay sonu doğru: 31 Ara 21:30Z → "1 Ocak 00:30", 28 Şub 22:00Z → "1 Mart 01:00". NBA bitişi ertesi güne geçiyor (d25 testleri).
- Kodlama: `encodeURIComponent` kullanılıyor. & # + ? / % Türkçe ve emoji içeren adlarda 4 parametre bozulmadan çözülüyor, ham `#` yok.
- URL uzunluğu: en kötü örnekte 2000 karakterin çok altında.
- Android: `canOpenURL` kullanılmıyor. RN `openURL`, `resolveActivity` null dönse de `startActivity` ile açar ve https için her zaman bir tarayıcı vardır. Android 11+ paket görünürlüğü tuzağı yok.
- Hata yolu: istisna olursa "Takvim açılamadı. Tekrar dene." gösteriliyor.
- Cihazda bakılacak: Google Takvim uygulaması bağlantıyı yakalıyor mu, yoksa tarayıcıda mı açılıyor? İkisi de kabul.
- Başlayınca kalkma:
  - `useNow` odaktayken 60 sn'de bir, ön plana dönüşte hemen tetikleniyor. Düğme başlama saatinden en geç ~60 sn sonra kalkıyor.
  - Status değişimi (Realtime) yeniden çizimi hemen tetikliyor.
  - Basış anında URL yeniden üretiliyor; maç artık uygun değilse işlem yapılmıyor.
  - Sınır: başlama anı = şimdi → düğme yok.

**2. T13-1/2:** özet satırı `text` renginde, üstünde `space(1)` boşluk. İkinci cümle "Kaçan bildirim sonra gelmez." quiet_hours_ui geçti.

**3. Native fark:** yok. package.json'da yalnız e2e betiği değişti, app.json ve eas.json değişmedi, yeni paket yok (yalnız RN `Linking`). Migration ve deploy yok.

**Bulgu:** P0/P1/P2 yok. P3: başlama saati sonradan değişirse takvim kaydı eski kalır (bilinen sınır, spec'te belirtilmiş).

**Karar:** OTA güvenli. Önceki sıranın sonuna eklenir (0029, Edge 5 fonksiyon, 0030, OTA). Bu değişiklik 0029/0030'a bağlı değil, tek başına da OTA ile gidebilir.

## Döngü 26

Yapan / zaman: test ajanı · Fri Dec 11 16:25 TSS 2026 · kapsam: F14 taşıma kodu + 0031_follow_transfer.sql (Döngü 33, GELISTIRMELER 3.62; prod'a uygulanmadı)

**Kapılar:** tsc 0 · eslint src 0 · test:functions 445 geçti / 0 kaldı · deno check 0 · PGlite 7/7 (6s bölümü: 0031 için 25 OK; zincir, tekrar, 17→16, zincir-28…31, geri dönüş ve yeniden uygulama) · e2e transfer_ui (27 OK), settings_error_ui, quiet_hours_ui, account_ui, referrer_ui, largefont_ui, growth_largefont_ui geçti.

**Doğrulananlar:**
- Grant'ler: `create` ve `redeem` public ve anon'dan geri alınmış, yalnız authenticated çağırabiliyor. `random_code` ve `hash` yardımcıları public, anon ve authenticated'a kapalı. Tablo anon ve authenticated'a `revoke all`, RLS açık, politika yok.
- Fonksiyonların hepsinde `search_path=''`. Çağrılar `pg_catalog`'dan: `sha256`, `gen_random_uuid`, `hashtextextended`.
- Kod saklama: sha256 hex birincil anahtar, düz metin yok. Rastgelelik `gen_random_uuid`'den, karakter başına 16 bit, mod 31 sapması 2/65536.
- Süre ve kullanım: 24 sa süre, tek kullanım, yeni kod öncekini iptal ediyor. Üretim 5/24 sa ve advisory kilitle sıralı.
- Hata sınırı: 10 hata/24 sa. Sınır dolunca doğru kod da reddediliyor. Kendi kodu, süresi dolmuş ve kullanılmış kod deneme saymıyor.
- 30 gün temizliği her çağrıda çalışıyor. Self-redeem → `self`.
- Yarış durumu: kod satırı `FOR UPDATE` ile kilitleniyor. READ COMMITTED'da ikinci işlem kilidi bekliyor, güncel satırı yeniden okuyup `used` alıyor; çift kopya yok. PGlite tek bağlantı olduğu için bu kod incelemesiyle doğrulandı.
- Davet ilişkisi: eski hesabın davet edeni yeni hesaba taşınıyor, eskide siliniyor (`invited_at` kalıyor). Eski hesabın davet kodu ve davetlileri taşınıyor. Yeni hesap eski hesabın koduyla girmişse davet siliniyor. Çift sayım yok. Ödül otomatik değil, lider tablosu elle (0018), yani çift ödül yok.
- Pro, push token, bekleme listesi ve AI hakları taşınmıyor; istemci metni de bunu söylüyor.
- 0001–0030 üstüne idempotent ve geri dönüş bloğu doğru (PGlite).
- İstemci: alfabe dışı veya eksik kodda "Taşı" kapalı, yani biçim hatası deneme hakkı yakmıyor. Hata metinleri 7 durumu ayrı ayrı karşılıyor. Başarıda takipler, ayarlar ve davet önbelleği yenileniyor, push kaydı yapılıyor.

**Bulgular**
1. **P2 — Kaba kuvvetle davet ilişkisi kaçırma.** Hata sınırı hesap başına. Anonim hesap açmak serbest (Supabase anonim oturum IP başına ~30/sa), saldırgan her yeni hesapla 10 deneme daha alır. Alan 31^8 ≈ 8,5·10^11. N geçerli kod ve G denemede başarı olasılığı ≈ N·G/8,5·10^11: 1.000 kod ve 10^6 denemede ~%0,1. Etkisi küçük değil: kurbanın takipleri kopyalanır ve **davet kodu ile davetlileri saldırgana taşınır** (kurban fark etmez). Öneriler (biri yeter):
   - Davet ilişkisini taşımak için eski telefonda ek onay iste.
   - Genel (hesaptan bağımsız) saatlik `invalid` sınırı koy.
   - Kodu 10 karaktere çıkar.
   - Anonim oturuma captcha ekle.
2. **P2 — 0031'siz sunucuda kart görünür.** Kart gizlenmesi ancak ilk dokunuşta (`unavailable`) oluyor; kullanıcı kartın kaybolduğunu görür, açıklama yok (e2e `?transfer=0` dokunduktan sonra ölçüyor). Sıra şart: önce 0031, sonra OTA. Ya da açılışta hafif bir varlık yoklaması.
3. **P3 — Kilit sırası.** redeem önce kendi profilini, sonra çift kilidini ve karşı profili alıyor. A↔B eşzamanlı çapraz taşıma (ya da taşıma + davet) kilitlenmeye girebilir. Postgres bunu yakalar ve bir işlem hata alır, veri bozulmaz.
4. **P3 — Davet döngüsü.** Eski hesabın davet edeni X, yeni hesabın davet koduyla girmişse taşıma sonrası X↔B karşılıklı davet oluşur. 0017'deki karşılıklı davet kontrolü atlanıyor. Çok nadir.
5. **P3** — Yeni hesabın kendi davet edeni (Y) varsa, eski hesabın davet edeniyle sessizce eziliyor.
6. **P3** — Eski telefon takipleri tutmaya devam ediyor, push iki cihaza da gider. Beklenen davranış; metinde "taşı" dense de eski telefon sessizleşmiyor.

**Karar:** 0031 prod'a güvenli (P0/P1 yok). P2-1 hukuk ve ürün kararı. Sıra: 0031, sonra OTA. Deploy yok.

## Döngü 27

Yapan / zaman: test ajanı · Fri Dec 11 16:50 TSS 2026 · kapsam: 0031 son hali (Döngü 34, GELISTIRMELER 3.63) + TransferCard

**Kapılar:** tsc 0 · eslint 0 · test:functions 445 geçti / 0 kaldı · PGlite 7/7 (zincir 650 OK; 0031 için 38 OK, yeni genel sayaç ve davet testleri dahil) · e2e transfer_ui (34 OK), settings_error_ui, referrer_ui, account_ui, growth_largefont_ui geçti. Native fark yok (expo-clipboard eklenmedi; package.json yalnız e2e satırı).

**Doğrulananlar:**
- Kod 10 karakter, 31^10 ≈ 8,2·10^14. Rastgelelik sha256(iki uuid) = 32 bayt, karakter başına 2 bayt (20 bayt kullanılıyor), mod 31 sapması ihmal edilebilir.
- `follow_transfer_fails`: RLS açık, politika yok, anon ve authenticated'a `revoke all`. İstemci okuyamıyor ve yazamıyor (PGlite). Yalnız security definer RPC yazıyor.
- Genel sınır: son 60 dk'da 100 hata → herkes için `busy`, doğru kod da. `busy`'de hesap sayacı artmıyor. 60 dk sonra açılıyor. 1 günden eski kovalar siliniyor.
- Kaba kuvvet bütçesi: saatte en çok 100, yılda ~10^-6 isabet. P2-1 (davet kaçırma) kapandı.
- Davet kuralları:
  - Yeni hesabın mevcut davet edeni korunuyor; eskininki her durumda siliniyor, yani tek sayım.
  - Karşılıklı davet aktarılmıyor (aday kontrolü + 3. adım bekçisi).
  - Yeni hesap eski hesabın koduyla girmişse davet siliniyor.
  - Çift sayım yok, iki kişilik döngü yok (PGlite P3 testleri). 3'lü halka 0017'deki gibi kabul edilen risk.
- Geri dönüş `follow_transfer_fails`'ı kaldırıyor. 0001–0030 üstüne tekrar ve zincir uygulaması ile geri dönüş sonrası yeniden uygulama OK.
- TransferCard:
  - Web'de `navigator.clipboard`, "Kopyalandı ✓" 2,5 sn görünüyor. Native'de `Share.share`; Android ve iOS sayfasında "Kopyala" var.
  - Kod metni `selectable`. Kopyala düğmesi 44 px.
  - Busy metni: "Taşıma şu an geçici olarak kapalı. Biraz sonra tekrar dene."
  - Pasif "Taşı": surfaceAlt zemin + textDim metin, opaklık 1, `accessibilityState.disabled`.

**Bulgular**
1. **P2 — Genel sınır ucuz bir hizmet engelleme (DoS) yüzeyi.** "Saldırgan en çok 1 saat kilitler" yalnız tek seferlik saldırı için doğru. Busy açılınca saldırgan saatte 100 hatalı deneme daha gönderir (~10 anonim hesap/sa, IP başına anonim oturum sınırının altında) ve özelliği süresiz kapalı tutar. Takip ya da davet sızmaz, yalnız taşıma girişi kapanır. Kabul edilebilir, ama izlenmeli: `follow_transfer_fails` için günlük kontrol ya da uyarı (ör. günde > 3 busy saati).
2. P3 — Native'de düğme "Kopyala" diyor ama paylaşım sayfası açılıyor. Metin "Kopyala / Paylaş" olabilir. Web'de güvensiz bağlamda (http) `clipboard` yok → `Share` dener; hata olursa geri bildirim yok (kod seçilebilir, kabul).
3. P3 — 60 dk penceresi 10 dk kovalarla ölçülüyor, etkin pencere 50–60 dk. Önemsiz.

**Karar:** 0031 prod'a uygulanmaya hazır: **evet**. P0/P1 yok. Sıra değişmedi: 0031, sonra OTA (0031 yokken kart ilk dokunuşa kadar görünür).

## Döngü 28

Yapan / zaman: test ajanı · Fri Dec 11 21:40 TSİ 2026 (18:38Z) · kapsam: Döngü 35 (GELISTIRMELER 3.64)

**Kapılar:** tsc 0 · eslint 0 · test:functions 459 geçti / 0 kaldı · deno check 0 · PGlite 7/7 · e2e transfer_ui, stale_banner_ui geçti · calendar_ui 1 FAIL ("başlangıç ≈ şimdi + 3 sa"; bulgu 4, test saatine bağlı, ürün hatası değil).

**1. transferWatch:**
- Kural, kova bazında 0031 ile aynı: kova S için S−50…S toplamı ≥ 100, yani S süresince `bucket > t−60dk` kümesinin aynısı.
- Fark (P3): busy açıkken RPC hata saymadığı için sonraki kovalar boş ve haritada yok. Kilidin taştığı bir sonraki UTC saati sayılmıyor, yani `busyHours` bir alt sınır. Tekrarlanan saldırıda her tetik bir kova ürettiği için uyarı yine çalışır.
- `try/catch` içinde, hiçbir yolda fırlatmıyor. Tablo yoksa (42P01/PGRST205) sessiz.
- Yalnız `schedule` modunda çalışıyor. Atlanan çalışmada `await` ediliyor, normal yolda `Promise.all([task, watch])` ile `waitUntil`'e veriliyor; `task`'ın kendi `.catch`'i var. Senkronu bozmuyor.
- 24 sa okuma ~150 satır.

**2. stuckFixtures demotion:**
- `app_config` `stuck_failed_{spor}` = {id: ms}. Kayıtlar 3 gün sonra düşüyor, en çok 200 tutuluyor (en yeni hatalar).
- Okuma hatasında demotion yok ve kayıt yazılmıyor (`failsOk=false`), eski davranış sürüyor. Yazma hatası yalnız uyarı.
- Kayıt yarışı: aynı sporun iki eşzamanlı schedule'ında son yazan kazanır. En kötü durumda bir hata kaydı kaybolur, zararsız. Sporların anahtarları ayrı.
- Seçim çıktısı her durumda yeniden eskiye. Hatalı id'ler kuyruğun sonuna itiliyor, rotasyonda yine deneniyor.
- sync-matches ve sync-nba ikisi de `loadFails`/`saveFails` ile bağlı.
- P3: iki dosyadaki `touch` kendi hatasını yutuyor, bu yüzden `touchedOk` hep true. Damgalanamayan id'ler de "bitti" sayılıp kayıttan siliniyor. Etkisi yok: bunlar zaten demotion listesinde değil.

**3. Takvim kaydı:**
- AsyncStorage `skor.calendarAdded.v1`, bozuk JSON → {}. Okuma ve yazma hataları yutuluyor.
- Karşılaştırma an üzerinden (`Date.parse`): "+00:00" ile "Z" eşit.
- 100 sınırı başlama saati en yakın olanları tutuyor; 1 günden eski kayıt düşüyor.
- P3: 100 ileri tarihli kayıt doluyken daha uzak bir maç eklenirse yeni kayıt hemen düşer ve "eklendi ✓" görünmez. Pratikte zor.
- P3: maç ertelenir (PST) ya da saati TBD olursa düğme gizleniyor (`canAddToCalendar` yalnız NS). "Saat değişti" uyarısı tam da bu durumda görünmüyor.
- Not: `numberOfLines` kaldırıldı (tasarım tur 15).

**4. ucretli-gecis.md:**
- A4/B9/B11 cron tablosu prod ile birebir: 14 satır, `nba-sync-tick 2-59/5`, eski `nba-sync-live` yok, schedule'lar aynı (cron.job SELECT).
- D4 SQL'i kodla uyumlu: 3 sa, NS/TBD, `updated_at < kickoff_at`. D5 sorgusu 0031 penceresiyle aynı.
- **P1 (doküman/operasyon):** "Durum (Döngü 35): üretimde 0001–0031 uygulandı; … A3b (0028) yapıldı" **yanlış**. Prod'da `football_paid_config()` yok, `app_config_touch_updated_at` fonksiyonu ve tetikleyicisi yok. 0029, 0030 ve 0031 var. Ödeme günü bu cümleye güvenilirse A3b atlanır ve [K-API] özellik bayrakları ile plan doğrulaması çalışmaz. Düzelt: "0028 HENÜZ UYGULANMADI; A3b ödeme gününden önce şart".

**5. teamWeek.ts:** saf iskelet, hiçbir yerden içe aktarılmıyor, çalışma zamanı etkisi yok. Deno testi var.

**Diğer:** P3: calendar_ui "başlangıç ≈ şimdi + 3 sa" kontrolü saat ~20:50 TSİ'den sonra kırılıyor. Mock `clampToToday` saati 23:55 TSİ'ye sıkıştırıyor (20:55Z); test saatine bağlı kararsız test. Testte tolerans ya da clamp'e göre beklenti gerekli.

**Karar:** sync-matches ve sync-nba deploy güvenli: **evet** (P0 yok; P1 yalnız doküman ve operasyon).

## Döngü 29

Yapan / zaman: test ajanı · Sun Dec 13 04:50 TSİ 2026 · kapsam: Döngü 36 (GELISTIRMELER 3.65; F15 Takımının haftası kartı, takvim kayıt biçimi ve PST/TBD/CANC notu)

**Kapılar:** tsc 0 · eslint 0 · test:functions 464 geçti / 0 kaldı (+ yeni `tests/teamWeek_d29.test.ts` 4 geçti) · deno check 0 · PGlite 7/7 · e2e team_week_ui (24 OK), calendar_ui (33 sn, gece yarısı beklemesi tetiklenmedi), night_recap_ui, stale_banner_ui, cache_ui, home_error_ui, skeleton_ui, largefont_ui, nba_ui, teams_ui geçti.

**listTeamWeek (prod, yalnız SELECT):**
- `matches` RLS: "herkes okur", SELECT, anon ve authenticated, `true`. İkisi de okuyabiliyor.
- `home_team_id` ve `away_team_id` LIST_COLUMNS'ta var. `(sport_type, home_team_id)` ve `(sport_type, away_team_id)` indeksleri var, `or(...in...)` sorgusu indeksli.
- `sport_type` eşitliği futbolu ve NBA'i ayırıyor. Sorgu en çok 20 kimlik alıyor, ±7 gün, `order kickoff_at`, `limit 40`.
- Prod: futbolda kimliği eksik satır 0/93, NBA'de 3/75. `team_follows` şu an boş. Askı sürdüğü için ±7 günde satır yok, kart gizli (doğru).

**G/B/M:** deplasmanda gf/ga yönü doğru (d29 testi + e2e "@ … 0-0"). AET skoru uzatmayı içeriyor. NBA'de beraberlik yok; NBA özeti B'yi göstermiyor.

**Bayat tespiti:** pencerede ≥ 3 sa geçmiş NS/TBD ya da skoru eksik biten maç varsa nötr not çıkıyor; yarım özet gösterilmiyor. Not soluk renkte (e2e).

**Hata yolları:** sorgu hatasında kart sessizce gizli, liste duruyor. Takip yoksa, NBA sekmesinde futbol takımı için ya da Yarın şeridinde kart yok. Spor değişiminde eski kart görünmüyor (`tag`).

**Takvim:**
- Döngü 35 biçimi (`{id: iso}`) okunuyor ve `{k, a: 0}` olarak çevriliyor. Yeni biçim `{k, a}`.
- 100 sınırı aşılınca en eski eklenen düşüyor; yeni kayıt her durumda kalıyor. Döngü 28'deki P3 kapandı.
- PST/TBD/CANC'te düğme yerine not çıkıyor ("Takvimdeki kaydı sil.").
- calendar_ui beklentisi `clampToToday` kuralıyla hesaplanıyor. Yalnız 23:50–24:00 TSİ arasında gece yarısına kadar (en çok ~10 dk) bekleniyor; diğer saatlerde süre değişmiyor (bu çalıştırmada 33 sn). Döngü 28'deki kararsız test kapandı.

**Bulgular (P0/P1/P2 yok)**
1. P3 — PEN: API skoru penaltıları içermiyor. Penaltılarla tur atlayan takım "B" görünüyor (kupa maçları). `period_scores`/penaltı alanı varsa G/M'ye çevrilebilir, ya da "B (pen.)" etiketi kullanılabilir. Davranış testi: d29.
2. P3 — 40 satır sınırı: çok takım izleyen kullanıcıda (20 takım × ±7 gün) en eski satırlar önce gelir, en yeni geçmiş maçlar ve sıradaki maçlar kesilebilir. Haftalık sonuç bu durumda eksik sayılır ve kesildiği bilinmez. Takım başına sorgu ya da daha yüksek sınır önerilir.
3. P3 — Satırda yalnız bir taraf kimliksizse (prod NBA 3 satır) ve izlenen takım o tarafsa ad yedeğine düşülmüyor, maç sayılmıyor (d29 testi).
4. P3 — NBA ertelemesi `normalizeStatus` ile NS kalıyor. Takvim PST notu NBA'de hiç çıkmaz, eski saat "eklendi ✓" görünür. Futbolda ABD/AWD/WO da not dışında.
5. P3 — `nightHeader` memo'su artık `nowMs`'e bağlı, liste başlığı dakikada bir yeniden çiziliyor. Performans etkisi küçük.

**Karar:** OTA için hazır: **evet**. Migration ve deploy gerekmiyor (kart mevcut `matches` okuma politikasını kullanıyor). Native fark yok.

## Döngü 30

Yapan / zaman: test ajanı · Tue Dec 15 17:25 TSİ 2026 · kapsam: Döngü 37 (GELISTIRMELER 3.66; N4 arama, F15 daraltma/PEN/satır sınırı, takvim notları)

**Kapılar:** tsc 0 · eslint 0 · test:functions 475 geçti / 0 kaldı · deno check 0 · e2e search_ui, team_week_ui, calendar_ui, stale_banner_ui, cache_ui, home_error_ui, largefont_ui, night_recap_ui geçti. Native fark yok (package.json yalnız e2e satırı). Supabase MCP bağlanamadı (503); bu turda prod sorgusu gerekmedi.

**d29 test değişikliği doğru:** `sideOf` artık taraf başına karar veriyor. Taraf kimliği varsa kimlikle, yoksa adla eşleşiyor. "Tek taraf kimliksiz → ok, deplasman G" beklentisi düzeltilmiş davranışla uyumlu. Döngü 29 P3-3 kapandı.

**search.ts:**
- ı/İ/i̇ (i + U+0307) → i, ş ğ ç ö ü katlanıyor, aksanlar NFD ile atılıyor (probe: "İSTANBUL", "i̇stanbul" → istanbul; "Atlético" → atletico).
- Boşlukla bölünen her parça şart (AND). Boş ya da yalnız boşluklu sorgu süzmüyor, aynı dizi dönüyor.
- Arama yalnız seçili gün + filtre + spor listesinde (`groups`) çalışıyor; boş durum metni bunu söylüyor. Kapatınca sorgu sıfırlanıyor. En çok 40 karakter.
- Performans: 400 maçta tuş başına ~1,4 ms (masaüstü Deno). Zayıf telefonda ~10 kat olsa bile ~15 ms, sorun değil.

**TeamWeekCard:**
- Daraltma durumu modül değişkeninde (`expandedThisSession`): oturum boyunca korunuyor, uygulama yeniden yüklenince kapalıya dönüyor.
- Hook sırası doğru (`useState` erken dönüşlerden önce).
- `useNow` gövde bileşenine taşındı, liste başlığı memo'su artık `nowMs`'e bağlı değil. Döngü 29 P3-5 kapandı.

**PEN:** veride penaltı skoru yok; sonuç B, etiket "B (pen.)". Paylaşım metni ve satır aynı etiketi (`teamWeekResultLabel`) kullanıyor.

**Satır sınırı:** takım başına 12, en az 40, en çok 240 (20 takım tavanında 240). Dönen satır sayısı sınıra eşitse `partial` → "Liste eksik olabilir" ve a11y eki.

**Takvim:**
- ABD, AWD ve WO notları eklendi.
- NS ve başlama saatinden ≥ 3 sa geçmişse "ertelenmiş olabilir / kontrol et" (kesin dil yok). Döngü 29 P3-4 (NBA ertelemesi) kapandı.
- `nowMs` `CalendarButton`'dan geçiriliyor.

**Bulgular (P0/P1/P2 yok)**
1. P3 — Ad yedeğinde yanlış eşleşme: satır, öteki tarafın kimliği eşleştiği için gelir. İzlenen başka bir takımla aynı adı taşıyan kimliksiz taraf (ör. kadın ya da altyapı takımı aynı adla) o takıma sayılabilir. Çok nadir; adın yanında lig ya da ülke eşitliği istenebilir.
2. P3 — `foldSearch` "ß" harfini atıyor ("Straße" → "stra e"); "strasse" araması bulmuyor. Önemsiz.
3. P3 — Takvim: NS maç başlama saatini 0–3 sa geçmişse ne düğme ne not var (bilinçli ara bölge).

**Karar:** OTA için hazır: **evet**. Migration ve deploy yok.

## Döngü 31

Yapan / zaman: test ajanı · Tue Dec 15 18:20 TSİ 2026 · kapsam: Döngü 38 (GELISTIRMELER 3.67; N5 Skor gizle, başlık 🔍, arama katlama, takım haftası kimlik eşleşmesi)

**Kapılar:** tsc 0 · eslint 0 · test:functions 480 geçti / 0 kaldı · deno check 0 · e2e spoiler_ui, search_ui, settings_error_ui, team_week_ui, largefont_ui, narrow_ui, nba_ui geçti. `header_ui` (zincirde değil) 1 FAIL: "10 Aralık Perşembe" sabit tarih beklentisi, eski test, ürünle ilgisiz. Native fark yok.

**Skor gösterimi taraması (grep: home_score / away_score / period_scores / teaser / gf-ga / score):**
- MatchRow, maç ekranı ScoreHeader, TeamWeekCard ve NbaRecapCard kapılı (skor, kazanan vurgusu, a11y etiketi, AI özeti).
- Kalanlar (Timeline, HalftimeCards, PaywallGate, BoxScoreTab, QuarterTable, NbaAnalysisCards, NbaStatsBars, AlertsFeed, StandingsSection, AssistantChat) yalnız maç ekranı sekmelerinde ve sekmeler gizliyken hiç çizilmiyor. Paylaş düğmesi gizli. Sayfa başlığı yalnız lig adı.
- Başka rota yok (`src/app`: index, match, settings, paywall, welcome, legal).
- İlk kare: ayar okunana dek gizli sayılıyor, sızıntı yok.
- Oturum içi "göster" yalnız o fixture_id için; ayar değişince sıfırlanıyor; uygulama yeniden açılınca yine gizli.
- AsyncStorage okuma hatası → `enabled=false` (fail-open, skor görünür). Kayıt hatası yutuluyor.

**Ön plan bildirimi:** mod açıkken banner, liste ve ses kapalı. `data.fixture_id` bu oturumda açılmış maçsa gösteriliyor. `fixture_id` olmayan bildirim (sabah özeti gibi) de gizleniyor; doğru, çünkü özet skor içerir. Okuma hatasında gösteriyor (fail-open).

**Başlık 🔍:** 320/360 × x1/x1.3'te başlık taşmıyor (probe). İki basamaklı canlı sayısı ("Canlı · 12"): 360 x1.3'te tek satır, 320 x1.3'te filtre satırı 2 satıra kırılıyor (52 → 98 px; wrap yedeği çalışıyor, kırpılma yok).

**Arama:** ß/ẞ → ss, æ → ae, ø → o, œ, đ, ł katlanıyor.

**Takım haftası:** kimliği olan takip yalnız kimlikle eşleşiyor. Aynı adlı başka takım riski (Döngü 30 P3-1) kapandı. Bedeli: tek tarafı kimliksiz satır yine sayılmıyor (Döngü 29 P3-3 geri geldi; bilinçli takas, testler buna göre güncel).

**settings_error_ui değişikliği doğru:** yalnız `spoiler-settings` altındaki yerel anahtar sayım dışı; sunucu anahtarları için "yükleme hatasında anahtar yok" denetimi korunuyor.

**Bulgular (P0/P1 yok)**
1. **P2 — Skor gizlede dolaylı sonuç sızıntısı.**
   - Canlı dakika rozeti uzatmada "95'…120'" gösteriyor: maçın 90 dakikada berabere bittiği anlaşılıyor (kupa ve eleme maçları).
   - NBA'de satır etiketi `statusSpeech` → "uzatma", maç ekranı `status_detail` ve gece özeti "Final/UZ" gösteriyor: maçın başa baş bittiği anlaşılıyor.
   - Öneri: gizliyken canlı rozet yalnız "Canlı", NBA meta yalnız "Final".
2. P3 — Mod kapalı kullanıcıda her açılışta ilk karede "Skoru göster" yer tutucuları kısa süre görünüyor (okuma ms'ler sürer, titreme).
3. P3 — AsyncStorage okuma hatasında mod kapalı sayılıyor (fail-open): bu mod için "şüphede gizle" daha tutarlı olur.
4. P3 — `header_ui.mjs` sabit tarih beklentisiyle kırık (zincir dışı); güncellenmeli ya da silinmeli.

**Karar:** OTA için hazır: **evet**. Mod isteğe bağlı ve varsayılan kapalı; P2 düzeltmesi sonraki OTA'ya kalabilir.

## Döngü 32

Yapan / zaman: test ajanı · Tue Dec 15 18:45 TSİ 2026 · kapsam: Döngü 39 (GELISTIRMELER 3.68; tur 31 bulguları + tasarım T18)

**Kapılar:** tsc 0 · eslint 0 · test:functions 484 geçti / 0 kaldı · deno check 0 · e2e spoiler_ui, header_ui (artık zincirde, geçti), search_ui, team_week_ui, night_recap_ui, nba_ui, largefont_ui, narrow_ui, settings_error_ui, home_error_ui, cache_ui, stale_banner_ui geçti. Native fark yok.

**Tur 31 bulguları:**
- **P2 dolaylı sızıntı:**
  - Futbol tamamen kapandı. 2H, ET, P ve BT hepsi "Canlı"; HT "İY"; bitiş "Bitti" (AET/PEN yok). a11y "canlı" / "maç sonu" (probe).
  - Gece özetinde "Final/UZ" yok. NBA listesinde "UZ" ve a11y "uzatma" yok (e2e).
  - **NBA'de kısmen açık:** normal süredeki maç gizliyken de "Q4 00:30" gösteriyor, uzatmadaki maç "Canlı" gösteriyor. Etiket farkının kendisi uzatmayı ele veriyor (probe: `Q4 00:30` ve `UZ1 → Canlı`). Aynısı a11y'de: "4. çeyrek" ile "canlı".
- **P3 titreme:** kapandı. 'pending' durumunda düğme ya da skor çizilmiyor; mod kapalıyken yükleme boyunca "Skoru göster" hiç çizilmedi (MutationObserver e2e).
- **P3 okuma hatası:** kapandı. `catch` → enabled=true, satırlar gizli. Bildirim işleyicisi de aynı değeri kullanıyor.
- **P3 header_ui:** kapandı. Gün adı ve ay kuralı, zincirde geçiyor.

**Tutarlılık:** liste satırı, maç başlığı ("• : •", düğme yalnız perdede), gece özeti, a11y ve TeamWeekCard ("Tümünü göster" = `revealMany`, başlıkta 🙈) aynı `spoilerState` / `spoilerLiveLabel` yardımcılarını kullanıyor.

**Mod kapalı:** davranış değişmedi. NBA "UZ1" görünüyor, futbol dakika rozeti görünüyor, "Skoru göster" yok (probe + e2e "kapalı: skorlar görünür").

**T18:** gerileme yok. ✕ kontrastı 13.9:1 (search_ui), 👁️ düğmesi 44×44 ve sütun hizası, "Tümünü göster" x1.3'te ≥ 44, ayar metni (e2e).

**Bulgular (P0/P1 yok)**
1. **P2 (artık, NBA) — uzatma etiket farkından anlaşılıyor.** Öneri: gizliyken NBA canlı rozeti de her durumda "Canlı" (ya da çeyrek 4'te sabitlensin). a11y aynı kuralla.
2. P3 — Mod kapalı kullanıcıda 'pending' karesinde biten maç durumu "Bitti" yazıp hemen "MS"e dönüyor (durum metni kısa titremesi). Skor ya da düğme titremesi yok.
3. P3 (geliştirici notu) — 320–360 px x1.3'te zilli satırda uzun takım adı gizli modda bir harf erken kısalıyor (44 px düğme).

**Karar:** OTA için hazır: **evet**. Mod isteğe bağlı ve varsayılan kapalı; NBA artığı sonraki OTA'ya kalabilir.
