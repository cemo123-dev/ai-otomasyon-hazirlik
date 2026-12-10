# Skor+ — Google Play Lansman Pazarlama Stratejisi (Türkiye)

> Sürüm 3.4 — 10 Aralık 2026 (Sürüm 3.3, 3.2 ve 3.1: 10 Aralık 2026; Sürüm 3: 18 Kasım 2026). Bütçe: sıfır / düşük (Play geliştirici hesabı 25 $ hariç). Ekip: tek geliştirici. Dağıtım: **Google Play** (APK dağıtımı sona eriyor). Pro: Play Billing (RevenueCat planlı).
> **İşaret kuralı:** "⚠ doğrulanmalı" yazan her madde, platform kuralı / tarih / ücret gibi güncel bilgi içerir; uygulamadan önce resmî kaynaktan kontrol edilir. Uydurma istatistik yoktur. Hedef rakamlar hedeftir, tahmin değildir.

## Değişiklik notu

**Sürüm 3.4 (10 Aralık 2026):**
- Yapan / zaman: pazarlama ajanı, 10.12.2026 15:33. Kaynak: `rakip-arastirmasi.md` §14 (ASO), `reklam-fikirleri.md` §10.3 (kare 5).
- §3.1 başlık A/B'ye ayrıldı: A `Skor+: Canlı Skor, Futbol, NBA` (30), B `Skor+ Canlı Skor ve AI Analiz` (29). §3.2 kısa açıklama: A (78) ve B (77) "canlı skor" içerir; A'da "maç sonuçları".
- §3.3 tam açıklama A/B: "canlı skor, maç sonuçları" ve "basketbol" eklendi; karakter sayıları yenilendi.
- §3.5.1: kare 5 ücretsiz altyazısı "Maç başlayınca bildirim" (23) olarak düzeltildi. §8.1 A→B listesine başlık eklendi.

**Sürüm 3.3 (10 Aralık 2026):**
- Yapan / zaman: pazarlama ajanı, 10.12.2026 04:56.
- §3.2 ve §3.3 iki hazır sürüme ayrıldı: **A** "Pro yakında" (satış kapalı; ödeme, abonelik ve iptal dili yok, "yakında" tek yerde) ve **B** satış açık (Sürüm 3.2 metni, düzeltilmiş). Karakter sayıları yazıldı. §3.5.1 ek notundaki tutarsızlık kapandı.
- Koşullu satır işaretleri: `[K-API]` (puan durumu F10, Akıllı Alarm, devre arası, kırmızı kart: yalnız ücretli API canlıda) ve `[K-VİTRİN]` (F2 vitrin açıkken).
- §8.1 "satış açıldığı gün" listesine mağaza metni A→B değişimi eklendi.
- F1 sabah NBA özeti saati (inovasyon §0.9: 09:05 + 09:35 TSİ geçişleri) kontrol edildi (pazarlama ajanı, 10.12.2026 05:02): bu belgede ve `reklam-fikirleri.md`'de "09:45" geçmiyor, değişiklik gerekmedi. Kural: F1 pazarlanırsa saat sözü verilmez, "sabah" denir (en fazla "sabah 09:30 civarı").

**Sürüm 3.2 (10 Aralık 2026):**
- Yeni §3.5.1: tasarım incelemesi tur 5 §C ekran görüntüsü değişikliklerinin pazarlama onayı (kare 1 onay, kare 5 ve 7 altyazı düzeltmesi). §8.1 geçiş listesine mağaza ekran görüntüleri eklendi.

**Sürüm 3.1 (10 Aralık 2026):**
- Ürün durumu güncellendi (GELISTIRMELER 3.37–3.42): Play Billing akışı yapıldı ve test edildi ("Ödeme akışı canlıya hazır: EVET"), fiyat koddan değil mağazadan gelir. RevenueCat anahtarlar girilene kadar kapalı. F7 "Hata bildir" ve F5 ilk açılış takım seçimi tamam. F10 futbol puan durumu Pro veri planıyla gelir. API-Football Pro önümüzdeki hafta başlıyor; plan bitiş emniyeti kurulu. **1.1.0 sürümü henüz build edilmedi**; istemci tarafındaki yeniliklerin hepsi o build'i bekliyor. F2 AI Vitrini yapımda.
- §0.3 kritik yol, durum sütunlu bir **lansman kontrol listesine** dönüştü (yapıldı / kullanıcıda / geliştiricide).
- §6 zaman çizelgesi: Play hesabı ertelendi; çizelge "şimdi" evresi (Pro veri haftaları) + H0'a göreli evreler olarak yeniden yazıldı.
- Yeni §8.1: "Pro · yakında" → "Pro" geçiş kapısı (ödeme canlıda ve doğrulanmış olmalı).
- §7: tazelik aşamalarının tarihleri ve **plan düşerse geri çekme** kuralı.
- Yeni §7.1: puan durumu mesajı (izinli / yasak).
- Yeni §10.3: ücretli verinin ilk 30 günü için KPI hedefleri.
- §3.3 açıklamaya puan durumu satırı, §11 yasaklı listesine puan durumu ve plan düşüşü ifadeleri eklendi.

**Sürüm 3 (18 Kasım 2026) — Play Store'a geçiş (büyük değişiklik):**
- APK güven stratejisi kaldırıldı: indirme sayfası, SHA-256 / VirusTotal, "bilinmeyen kaynak" SSS'i, APK paylaşım bağlantıları. Eski indirme sayfası küçük bir **destek sitesine** dönüşür: gizlilik politikası, KVKK, hesap silme, iletişim, Play bağlantısı.
- **Kapalı test şartı doğrulandı** (Google Play Console Yardım): 13 Kasım 2023'ten sonra açılan kişisel hesaplar, üretime çıkmadan önce **en az 12 test kullanıcısıyla, kesintisiz 14 gün** kapalı test yapmalı; sonra üretim erişimi başvurusu incelenir (genellikle ≤ 7 gün). Ön kayıt (pre-registration) bu şart karşılanana kadar kapalıdır. Sonuç: hesap alındıktan sonra **halka açık lansman en erken ~3-4 hafta sonra.** "2-3 hafta içinde lansman" hedefi, hesap bugün alınmazsa tutmaz (bkz. §0.3).
- Yeni bölümler: ASO (§3), Play politika korkulukları ve Data Safety (§4), kapalı test ve ön kayıt (§5), −2…+4 haftalık zaman çizelgesi (§6), Pro fiyatı ve deneme (§8).
- Tazelik mesajı spora göre ayrıldı: futbol API-Football Pro planına (7.500 istek/gün, dakikalık senkron) geçiyor; NBA ücretsiz planda (100/gün) kalıyor (§7).
- Paylaşım ve davet artık Play Store bağlantısına ve **Play install referrer UTM**'ine gidiyor (§9).
- Futbolda Akıllı Alarm (baskı alarmı, kırmızı kart) ücretli planla açılır; mesajları ve yasaklı ifadeler güncellendi (§11).
- KPI'lar Play Console metriklerine göre yenilendi (§10).
- İnovasyon belgesindeki yapım sırası korunur, ancak iki madde **lansman şartına** dönüşür: F7 "Hata bildir" (Play AI içerik politikası) ve hesap silme web bağlantısı (§4).

**Sürüm 2.2 ve öncesi:** APK dağıtımı varsayımıyla yazıldı. Geçerliliğini koruyan kısımlar bu sürüme taşındı: konumlandırma, segmentler, yasaklı ifadeler, F12 tazelik aşamaları (NBA için), F2/F3 ifade kuralları.

---

## 0. Durum özeti ve kritik yol

### 0.1 Lansmanda ürün (gerçekler)
- **Ücretsiz:** futbol ve NBA skorları, Türkçe takım adları, logolar, Dün/Bugün/Yarın şeridi, filtreler, futbolda Kadro (diziliş, yedekler, oyuncu puanları), NBA'de çeyrek tablosu ve Box Score (biten maçlarda), takım ve maç takibi, "maç başladı" bildirimi. Reklam yok (kodda reklam SDK'sı yok).
- **Ücretli plana bağlı (futbol, API-Football Pro önümüzdeki hafta başlıyor):** dakikalık canlı senkron, canlı istatistik, Akıllı Alarm (baskı alarmı; kırmızı kart analizi Pro), otomatik devre arası raporu, **puan durumu** (maç ekranında, günde iki kez güncellenir; §7.1). ⚠ Geliştirici `API_FOOTBALL_PAID=1`, `app_config.api_paid=true` ve cron değişikliklerini yaptıktan ve 1 maç günü doğruladıktan sonra pazarlamada kullanılır. Plan bitiş emniyeti: abonelik biterse sunucu kendiliğinden ücretsiz moda düşer (§7 geri çekme kuralı).
- **Lansman öğeleri (yapıldı, 1.1.0 build'ini bekliyor):** F7 "Hata bildir" (her AI çıktısında), F5 ilk açılış takım seçimi, Play Billing paywall (fiyat mağazadan, deneme ve yenileme metni), install referrer, uygulama içi değerlendirme isteği (nötr, ödülsüz), puan durumu ekranı. Bunlar 1.0.0 APK kullanıcılarına OTA ile **gitmez**.
- **NBA ücretsiz planda kalır:** ~30 dk aralık (F12b yayındaysa maç saatlerinde daha sık), box score yalnız biten maçta, NBA seri alarmı kapalı.
- **Pro (Play Billing):** futbolda maç sonu taktik rapor (xG denetimi, momentum, teknik direktör etkisi), maç önü eşleşme, devre arası "Soyunma Odası Reçetesi", kırmızı kart analizi; NBA'de TS%, kırılma periyodu, bench ve +/- etkisi; Taktik Asistan (maç başına 3 soru).

### 0.2 Konum değişmedi
"Skoru herkes görür, nedenini sen gör." Fark hız değil, **Türkçe AI analiz**. Box score temel özelliktir, farklılaştırıcı değildir (rakip araştırması §5).

### 0.3 Lansman kontrol listesi (10 Aralık 2026 durumu)
Durum: ✅ yapıldı · 🟡 geliştiricide / devam ediyor · 🔴 kullanıcıda, lansmanı engelliyor · ⏸ ertelendi.

| # | Madde | Durum | Not |
|---|---|---|---|
| 1 | Play Billing akışı (paywall, satın alma, geri yükleme, webhook, SANDBOX süzgeci) | ✅ | Test raporu: "Ödeme akışı canlıya hazır: EVET". 0021 ve 0023 üretimde uygulandı. |
| 2 | F7 Hata bildir (Play AI içerik politikası) | ✅ | ⚠ 0020 SQL'in üretimde uygulandığı doğrulanmalı (yoksa bildirim "şu an alınamıyor" der). |
| 3 | F5 ilk açılış takım seçimi | ✅ | 1.1.0 build'iyle gider. |
| 4 | F10 puan durumu | ✅ kod / 🟡 kurulum | 0024 SQL + sync-matches deploy bekliyor; istemci 1.1.x build'iyle. |
| 5 | API-Football Pro planı | 🟡 önümüzdeki hafta | Bitiş emniyeti kurulu (0022). Pano aboneliği **otomatik yenilenmez**: bitiş tarihi takvime yazılmalı. |
| 6 | F2 AI Vitrini | 🟡 yapımda | Lansman şartı değil; lansmandan sonra da açılabilir. |
| 7 | **1.1.0 AAB build'i** | 🟡 alınmadı | Kapalı test bu build olmadan başlayamaz. Native yama sürümleri değişti: bu ağaçtan OTA yayınlamadan önce build alınmalı. |
| 8 | **Play geliştirici hesabı** | 🔴 ⏸ ertelendi | Lansman tarihinin çapası (H0). Hesap alınmadan kapalı testin 14 günü başlamaz. |
| 9 | **RevenueCat kurulumu** | 🔴 | Hesap, Play ürünleri (`skor_pro_monthly`, `skor_pro_yearly`, 7 gün deneme), yetki `pro`, EAS ortam değişkenleri (`EXPO_PUBLIC_REVENUECAT_ANDROID_KEY`), webhook secret'ları (`REVENUECAT_WEBHOOK_AUTH`, `REVENUECAT_REST_KEY` zorunlu), "Restore behavior = Transfer". Play hesabı olmadan Play ürünleri tanımlanamaz. |
| 10 | **İmza anahtarı kararı** | 🔴 | Play App Signing'de mevcut EAS anahtarı kullanılmazsa APK kullanıcıları Play sürümüne güncelleyemez ve takiplerini kaybeder (§12). Karar ilk AAB yüklemesinden önce verilmeli; sonradan değiştirilemez ⚠. |
| 11 | **Gizlilik politikası URL'si** | 🔴 | src/lib/legal.ts yer tutucuları ([VERİ SORUMLUSU ADI], [İLETİŞİM E-POSTASI], [ADRES], [YAYIN TARİHİ]) doldurulmalı, metin herkese açık bir sayfada yayımlanmalı. Yeni eklenenler (AI hata bildirimleri, Google Play, RevenueCat, install referrer) hukukçu kontrolü ⚠. Web silme talebi sayfası da aynı sitede. |
| 12 | **Kapalı test ekibi (20-25 kişi)** | 🔴 | Google hesabı olan gönüllüler. Liste şimdi toplanır; test hesap + build hazır olunca başlar. |
| 13 | Vergi (20/B, ayrı banka hesabı) | 🔴 ilk ödemeden önce | Mali müşavir ⚠. Lansmanı engellemez, ilk ödemeyi engeller. |
| 14 | Mağaza varlıkları (simge A, öne çıkan grafik, 8 ekran görüntüsü) | ✅ / 🟡 | Simge onaylı; öne çıkan grafikte "PRO" rozeti ve okunur "AI tarafından üretildi · Temsilî örnek" düzeltmesi (store/icon/README.md). |

**Kısa yol:** Play hesabı alındığı gün (H0) 9, 10 ve 11 aynı hafta bitirilebilir; 7 (build) H0'dan önce hazır tutulmalı. Halka açık lansman en erken H0 + ~3-4 hafta (§5.1).

---

## 1. Hedef kitle segmentleri (öncelik sırasıyla)

### S1 — Türk NBA takipçisi
- Gece maçlarını sabah kontrol eder. Mesaj: "Gece maçının box score'u ve Türkçe AI yorumu: maç hangi çeyrekte koptu, bench fark yarattı mı."
- Dikkat: NBA box score yalnız biten maçta; NBA tazeliği ücretsiz planda (§7).

### S2 — Taktik/veri meraklısı futbol takipçisi
- Mesaj: "Maç sonu xG denetimi, momentum kırılma anları ve teknik direktör hamleleri — Türkçe." Pro'nun ana alıcısı.

### S3 — Bildirim yorgunu, tek takım taraftarı
- Mesaj: "Takımını seç; maç başlayınca ve maçta veriyle anlamlı bir an olduğunda haber ver. Reklam yok."
- Akıllı Alarm yalnız takip edilen maçlara ve açık bırakılan türlere gider; bu "gürültüsüz" iddiasının dayanağıdır.

### S4 — Avrupa gecesi ve milli maç izleyicisi (geniş, düşük öncelik)
### S5 — İçerik üreticileri ve topluluk yöneticileri (çarpan)

---

## 2. Genel kurallar (tüm kanallar)
- Önce katkı, sonra tanıtım. Geliştirici kendini her tanıtımda açıkça belirtir.
- Yasak: sahte hesap, bot, satın alınmış etkileşim, **sahte veya teşvikli Play yorumu**, izinsiz grup paylaşımı, toplu DM, telifli maç görüntüsü.
- Kulüp, lig ve NBA logoları pazarlama görsellerinde ve mağaza grafiklerinde öne çıkarılmaz.
- Bahis çağrışımı yok (§11).
- **Play yorumu karşılığında hiçbir ödül verilmez** (Pro süresi dahil). Yorum istemek serbesttir; ödüllendirmek politika ihlalidir ⚠ (Play "Ratings, Reviews and Installs" politikası).

---

## 3. ASO (Play Store sayfası)

### 3.1 Başlık (≤ 30 karakter)
Karar (Sürüm 3.4, kaynak `rakip-arastirmasi.md` §14.4): pazarlama ajanı, 10.12.2026 15:33.
- **Sürüm A (Pro satışta değil):** `Skor+: Canlı Skor, Futbol, NBA` (30). "AI Analiz" A döneminde başlığa girmez: AI raporu yalnız vitrin maçlarında görünür; kısa açıklamadaki "AI genellenmez" kuralı başlık için de geçerlidir.
- **Sürüm B (§8.1 kapısı geçildi):** `Skor+ Canlı Skor ve AI Analiz` (29).
- Başlık değişikliği Play incelemesine girer: A→B başlık, kısa ve tam açıklama **tek mağaza güncellemesinde** yapılır (§8.1).
- Eski yedek `Skor+: Futbol, NBA, AI Analiz` kaldırıldı (A'da AI, B'de "canlı skor" eksik).
- Kurallar: "en iyi", "1 numara", "ücretsiz", emoji, büyük harf yığını, rakip adı yok (Play meta veri politikası ⚠). "Canlı skor" kategori tanımıdır; hız iddiası değildir.

### 3.2 Kısa açıklama (≤ 80 karakter)
Yapan / zaman: pazarlama ajanı, 10.12.2026 15:33 (Sürüm 3.4; kaynak `rakip-arastirmasi.md` §14.5).
- **Sürüm A (Pro satışta değil):** `Futbol ve NBA için canlı skor, maç sonuçları, kadro ve takımına özel bildirim.` (78). AI geçmez: satış yokken AI raporu yalnız vitrin maçlarında görünür; kısa açıklama bunu "AI maç analizi" diye genelleyemez. "Box score" çıktı (Türkçe araması az; tam açıklamada kalır).
- **Sürüm B (Pro satışta, §8.1 kapısı geçildi):** `Futbol ve NBA için canlı skor, Türkçe AI maç analizi, takımına özel bildirim.` (77).
- Araştırmanın önerileri ("Futbol ve NBA canlı skor, …" 76 ve "… canlı skorları, …" 79) "için" ile düzeltildi: dil daha doğal, B sınırdan uzak. "Canlı skor" başlıkta ve kısa açıklamada birer kez; "maç sonuçları" A'da.
- İkisinde de fiyat, "ücretsiz", "yakında", "Pro", hız sözü ("anlık" vb.) yok. "Canlı skor" kategori tanımıdır (§3.1).

### 3.3 Tam açıklama (≤ 4.000 karakter)
Yapan / zaman: pazarlama ajanı, 10.12.2026 04:56 (Sürüm 3.3). §3.5.1 ek notundaki tutarsızlığı kapatır: mağaza açıklaması ile ekran görüntüleri her an aynı satış durumunu anlatır.

**Koşullu satır işaretleri** (Play'e yapıştırmadan önce işaret silinir; koşul sağlanmıyorsa satırın tamamı silinir):
- `[K-API]`: ücretli futbol API'si canlıda ve doğrulanmış (§0.1: `API_FOOTBALL_PAID=1`, `app_config.api_paid=true`, cron, 1 maç günü doğrulama), `football_plan_state` = paid ve satırdaki ekran 1.1.x build'inde üretimde. Puan durumu (F10) **yalnız bu durumda** iddia edilir (§7.1). Plan `degraded` olduğu gün `[K-API]` satırları açıklamadan çıkarılır (§7 geri çekme kuralı).
- `[K-VİTRİN]`: F2 AI vitrini üretim build'inde açık (0025 uygulandı) ve son 7 günde en az bir vitrin raporu görünür. A'da boş `[K-VİTRİN]` satırı yalnız paragraf boşluğudur; koşul yoksa o da silinir.

#### Sürüm A: "Pro yakında" (satış kapalı)
Kullanım: §8.1 koşullarından biri eksikken (lansman günü dahil). Kurallar: ödeme, deneme, abonelik, iptal yolu, "Pro ile …" ve "Pro'ya geç" yok (satışta olmayan şey satılıyor gibi gösterilmez). "Yakında" yalnız bir kez, başlıkta geçer; tarih vaadi yok. Pro özellikleri madde madde listelenmez, tek cümlede "hazırlanıyor" diye anılır.

```
Skoru herkes görür, nedenini sen gör.

Skor+, futbol ve NBA maçlarını Türkçe takip etmen için yapıldı. Canlı skor, maç sonuçları, kadro ve istatistikleri tek ekranda görürsün.

ÜCRETSİZ
• Futbol ve NBA basketbol skorları: dün, bugün, yarın
• Türkçe takım adları, sade arayüz, reklam yok
• Futbolda kadro, diziliş, yedekler ve maç sonu oyuncu puanları
[K-API] • Futbolda maç ekranında puan durumu: iki takımın ligdeki yeri (günde iki kez güncellenir)
• NBA'de çeyrek tablosu ve biten maçların tam box score'u (FG%, 3P%, FT%, ribaund, asist, +/-)
• Takımını takip et: maç başlayınca bildirim
[K-API] • Akıllı Alarm (futbol): yalnız takip ettiğin maçlarda, veriyle anlamlı anlarda bildirim. Her korner ve faulde değil.
• Her maçta son güncelleme saati
[K-VİTRİN] • Seçili maçlarda Türkçe AI maç raporu: herkes okuyabilir (her maçta yoktur)

SKOR+ PRO (YAKINDA)
Maç sonu taktik rapor, NBA analizi ve maça özel Taktik Asistan içeren ücretli plan hazırlanıyor. Pro şu an satışta değildir.
[K-VİTRİN] 
[K-VİTRİN] AI HAKKINDA
[K-VİTRİN] Analizler maç verisinden yapay zekâ ile üretilir ve "AI tarafından üretildi" etiketi taşır. Yorumdur, kesin bilgi veya tahmin değildir. Hatalı bulduğun analizi uygulama içinden bildirebilirsin.

Skor+ bağımsız bir geliştirici projesidir. Hiçbir lig, kulüp veya NBA ile resmî bağlantısı yoktur. Bahis veya tahmin hizmeti sunmaz.
```
Karakter (Sürüm 3.4): tüm koşullu satırlarla **1.296**; `[K-API]` yok, vitrin var **1.087**; hiçbir koşullu satır yok **803** (≤ 4.000).

#### Sürüm B: satış açık (mevcut metin, düzeltilmiş)
Kullanım: §8.1 kapısının altı koşulu sağlandığı gün A'nın yerine geçer. Sürüm 3.2 metnine göre düzeltmeler: (1) devre arası raporu ve kırmızı kart analizi `[K-API]` (§8.1 koşul 6); (2) puan durumu ve Akıllı Alarm `[K-API]`; (3) vitrin satırı eklendi (`[K-VİTRİN]`, fiyatsız, eylem çağrısı değil); (4) son satırdaki menü yolu "Play Store > Abonelikler" yerine "Google Play'deki Abonelikler bölümü" (menü adı değişince açıklama eskimesin ⚠).

```
Skoru herkes görür, nedenini sen gör.

Skor+, futbol ve NBA maçlarını Türkçe takip etmen için yapıldı. Canlı skor, maç sonuçları, kadro ve istatistikleri tek ekranda görürsün. Pro ile maçın neden öyle bittiğini Türkçe AI analiziyle okursun.

ÜCRETSİZ
• Futbol ve NBA basketbol skorları: dün, bugün, yarın
• Türkçe takım adları, sade arayüz, reklam yok
• Futbolda kadro, diziliş, yedekler ve maç sonu oyuncu puanları
[K-API] • Futbolda maç ekranında puan durumu: iki takımın ligdeki yeri (günde iki kez güncellenir)
• NBA'de çeyrek tablosu ve biten maçların tam box score'u (FG%, 3P%, FT%, ribaund, asist, +/-)
• Takımını takip et: maç başlayınca bildirim
[K-API] • Akıllı Alarm (futbol): yalnız takip ettiğin maçlarda, veriyle anlamlı anlarda bildirim. Her korner ve faulde değil.
• Her maçta son güncelleme saati

SKOR+ PRO
• Maç sonu taktik rapor: xG ve şut kalitesi denetimi, momentum kırılma anları, teknik direktör hamlelerinin etkisi
• NBA analizi: şut verimliliği (TS%), maçın koptuğu periyot, bench katkısı, oyuncu etkisi
• Maç önü taktik eşleşme
[K-API] • Devre arası raporu: "Soyunma Odası Reçetesi"
[K-API] • Kırmızı kart sonrası kısa taktik analiz
• Taktik Asistan: maça özel, her maçta 3 soru
[K-VİTRİN] • Seçili maçlarda Pro raporunun örneğini abone olmadan okuyabilirsin

AI HAKKINDA
Analizler maç verisinden yapay zekâ ile üretilir ve "AI tarafından üretildi" etiketi taşır. Yorumdur, kesin bilgi veya tahmin değildir. Hatalı bulduğun analizi uygulama içinden bildirebilirsin.

Skor+ bağımsız bir geliştirici projesidir. Hiçbir lig, kulüp veya NBA ile resmî bağlantısı yoktur. Bahis veya tahmin hizmeti sunmaz.

Pro aboneliği Google Play üzerinden yönetilir; dilediğin zaman Google Play'deki Abonelikler bölümünden iptal edebilirsin.
```
Karakter (Sürüm 3.4): tüm koşullu satırlarla **1.706**; `[K-API]` yok, vitrin var **1.408**; hiçbir koşullu satır yok **1.339** (≤ 4.000).

- Sürüm 3.4 ASO düzeltmesi (A ve B): ilk paragrafa "canlı skor, maç sonuçları", ilk maddeye "basketbol" (her biri bir kez; kısa açıklamayı birebir tekrar etmez; `rakip-arastirmasi.md` §14.5). "Fikstür" eklenmedi (7 günlük fikstür doğrulanmadı).
- Fiyat ve deneme metni iki sürümde de açıklamaya yazılmaz (Play kendisi gösterir; değişince açıklama eskimesin).
- Sayım: Python `len()`, satır sonları dahil (LF), işaretler silinmiş hâlde. Play Console sayacıyla yapıştırırken bir kez daha kontrol edilir ⚠.
- A ve B arasında başka bir ara sürüm yok. B'den A'ya dönülmez (§8.1 son cümlesi): satış koşulu sonradan bozulursa B kalır, yalnız yeni tanıtım durur.

### 3.4 Anahtar kelimeler (Play'de alan yok; başlık, kısa ve tam açıklamada doğal kullanım)
- Birincil: canlı skor, maç sonuçları, futbol, NBA, maç analizi, taktik analiz, box score.
- İkincil: xG, maç istatistikleri, kadro, diziliş, takım takibi, basketbol skorları, Türkçe.
- Kullanılmaz: iddaa, bahis, tahmin, kupon, oran; rakip uygulama adları; kulüp adlarıyla anahtar kelime doldurma ⚠ (lig adları yalnız tanımlayıcı olarak, bir iki kez).

### 3.5 Ekran görüntüsü senaryosu (8 kare, dikey, gerçek arayüz)
Her karede üstte kısa başlık; arayüz gerçek veri. Kulüp logoları küçük kalır, logosu öne çıkan maç seçilmez.

| # | Ekran | Başlık |
|---|---|---|
| 1 | Maç sonu AI raporu (futbol, momentum + xG kartları) | Skoru herkes görür, nedenini sen gör |
| 2 | Ana liste, Bugün, takip filtresi | Takımın, maçların, tek ekranda |
| 3 | NBA Box Score (iki takım, kaydırılmış sütunlar) | Gece maçının tam box score'u |
| 4 | NBA AI analizi (periyot kırılması, TS%) | NBA'i Türkçe yorumla oku |
| 5 | Akıllı Alarm kartı / bildirim örneği | Sadece önemli an: gürültüsüz alarm |
| 6 | Futbol Kadro: diziliş + oyuncu puanları | Kadro, diziliş, oyuncu puanları |
| 7 | Devre arası raporu | Devre arasında ikinci yarının reçetesi |
| 8 | Taktik Asistan sohbeti | Maça özel sor: 3 soru, Türkçe cevap |

- Pro ekranlarında küçük "Pro" rozeti görünür (yanıltıcı olmasın).
- AI metinleri gerçek maçlardan, okunup kontrol edilmiş raporlardan alınır.
- Kare 5 ve 7, ücretli API canlıda doğrulanmadan kullanılmaz; yerine Ayarlar/takım takibi konur. (Güncel hâli: §3.5.1.)

#### 3.5.1 Tur 5 ekran görüntüsü onayı
Yapan / zaman: pazarlama ajanı, 10.12.2026 04:29. Kaynak: `tasarim-rehberi.md` "Tasarım incelemesi (tur 5)" §C. Ölçüt: §3.5, §4.1, §7.1, §8.1, `reklam-fikirleri.md` Play kuralları ve Play ekran görüntüsü kuralları (gerçek deneyim; fiyat, promosyon, sıralama, eylem çağrısı ve çabuk eskiyen ifade yok).

| Kare | Karar | Altyazı (son hâl) | Gerekçe ve koşul |
|---|---|---|---|
| 1 | **ONAY** | "Skoru herkes görür, nedenini sen gör" (değişmez) | Vitrin hâli, uygulamada herkesin gerçekten açabildiği raporu gösterir; Pro simülasyonu gerekmez. Bu yüzden "satışta olmayan özelliği satılıyor gibi gösterme" riski, simülasyonlu eski hâlden düşüktür. "PRO (YAKINDA) ÖRNEĞİ · HERKESE AÇIK" etiketi ve "PRO · YAKINDA" hapı dürüst. Koşullar: (a) CTA kartı, `×`/`›` ve paywall kadrajda yok (eylem çağrısı); (b) "yakında" çabuk eskiyen ifadedir: §8.1 geçişinde kare 1, 4, 8 **aynı gün** yeniden yüklenir ("PRO ÖRNEĞİ" / "PRO"). Satış açıkken bu kare kullanılmaz. |
| 5 | **DÜZELTME** (altyazı) | **"Maç ekranında puan durumu"** (25) | Öneri ("Maçın yanında lig tablosu") yanıltıcı değil. Ama "puan durumu" Türk kullanıcının aradığı terimdir ve §7.1'in izinli cümlesiyle birebir örtüşür. Pro hapı yok: puan durumu kullanıcıya ücretli değildir (§7.1). Koşullar: ücretli API canlıda doğrulanmadan kullanılmaz; plan düşerse (degraded) ücretsiz sütun karesine dönülür. "Canlı", "anlık", "tüm ligler" altyazıda ve karede yok. |
| 7 | **DÜZELTME** (altyazı) | **"İlk açılışta takımlarını seç"** (28) | Öneri 34 karakter (≤ 30 tercihini aşar). "Tek yerde", kare 2'deki "tek ekranda" ile tekrar eder. Yeni altyazı yalnız karede görüneni söyler; vaat içermez. Ekran değişikliği (bildirim ayarları yerine F5) onaylı. Gerçek milli takım adı ("İskoçya" vb.) görünmez koşulu geçerli (§4.1). |

Ek notlar:
- Kare 4 ve 8 satış yokken Pro simülasyonu ister. "PRO · YAKINDA" hapı olmadan yüklenmez.
- Satış yokken §3.3 tam açıklamadaki "Pro ile …" ve "Pro aboneliği Google Play üzerinden yönetilir" cümleleri "Skor+ Pro (yakında)" diline çekilir. Ekran görüntüsü ile açıklama aynı durumu anlatmalı. **Kapandı (Sürüm 3.3):** §3.2 ve §3.3 Sürüm A (satış kapalı) / Sürüm B (satış açık); geçiş §8.1.
- **Kare 5 ücretsiz altyazısı (Sürüm 3.4, pazarlama ajanı, 10.12.2026 15:33): DÜZELTME.** Öneri "Takımını takip et, haber al" (27, `reklam-fikirleri.md` §10.3) yerine **"Maç başlayınca bildirim"** (23). Gerekçe: "haber al" neyin haberi olduğunu söylemez ve ücretsiz dönemde olmayan Akıllı Alarm'ı ima edebilir; yeni altyazı yalnız karede görüneni (takım takibi + "maç başladı" bildirimi) anlatır, emir kipi eylem çağrısı yok. Ücretli sütun "Maç ekranında puan durumu" (25, `[K-API]`) değişmez.
- Pazarlama, "Örnek verilerle gösterilmiştir." dürüstlük notunu onaylar (tasarım rehberi §1, §5).

### 3.6 Öne çıkan grafik (1024×500)
- Koyu zemin, solda "Skor+" ve "Skoru herkes görür, nedenini sen gör.", sağda eğik telefon içinde AI raporu kartı (logo içermeyen bölüm). Kulüp/lig logosu, oyuncu fotoğrafı, top/saha fotoğrafı yok.

### 3.7 Kategori, etiketler, derecelendirme
- **Kategori:** Spor. Etiketler: Play'in sunduğu listeden futbol / basketbol / skor ile ilgili olanlar ⚠.
- **İçerik derecelendirmesi (IARC anketi):** şiddet, cinsellik, kumar yok; kullanıcılar arası etkileşim yok (Taktik Asistan yalnız kullanıcı ile AI arasında); dijital satın alma var. Beklenen sonuç en düşük yaş derecesi ⚠ (anket sonucu belirler).
- **Hedef kitle ve içerik:** 18 yaş ve üzeri seçilmesi önerilir. Daha düşük yaş grubu Aileler politikası yükümlülüklerini getirir ⚠ (ürün kararı).
- **Reklam beyanı:** "Reklam içermez".

---

## 4. Play politika korkulukları

### 4.1 Spor, bahis ve meta veri
- Uygulamada ve mağaza sayfasında bahis oranı, kupon, tahmin, bahis sitesi bağlantısı veya reklamı yok. Play'in gerçek parayla kumar politikası ayrıca yetki ister; Skor+ bu kapsama hiç girmemeli ⚠.
- AI raporları "tahmin" olarak sunulmaz. Maç önü raporu "eşleşme ve senaryo"dur; mağaza metninde "kim kazanır" dili yok.
- Resmî bağlantı imaları yok: açıklamada "resmî bağlantısı yoktur" cümlesi bulunur. İkon ve grafiklerde kulüp, lig, NBA markası yok (fikrî mülkiyet ve taklit politikası ⚠).
- Meta veri: üstünlük iddiası, sahte yorum alıntısı, emoji yığını, alakasız anahtar kelime yok.
- Bildirimler: yalnız kullanıcının açtığı türler; tanıtım amaçlı push gönderilmez (lansman duyurusu dahil, uygulama içi bant kullanılır).

### 4.2 AI ile üretilen içerik
- Play, üretken AI içeriği olan uygulamalardan **kullanıcının rahatsız edici AI içeriğini uygulamadan çıkmadan bildirebilmesini** istiyor (Ekim 2023 politika duyurusu; kapsamın Skor+ türü analiz uygulamalarını kapsayıp kapsamadığı ⚠ doğrulanmalı). Güvenli taraf: **F7 "Hata bildir" lansmandan önce** her AI kartında ve Taktik Asistan yanıtında yer alır.
- Her AI çıktısında "AI tarafından üretildi" etiketi; mağaza açıklamasında "AI hakkında" paragrafı.
- Taktik Asistan yalnız maç bağlamında yanıt verir (genel sohbet botu değil); bu, kısıtlı içerik üretme riskini azaltır. Uygunsuz soru/yanıt filtresi geliştiriciyle kontrol edilir ⚠.

### 4.3 Abonelik politikası
- Dijital içerik yalnız Play Billing ile satılır; Play sürümünde dış ödeme bağlantısı yok.
- Paywall'da fiyat, dönem, deneme süresi, otomatik yenileme ve iptal yolu açıkça yazar. Deneme bitince ücretlendirileceği deneme başlamadan önce görünür.
- "Abonelikleri yönet" bağlantısı (Play abonelik sayfası) Ayarlar'da bulunur.

### 4.4 Data Safety (Veri güvenliği) cevapları
Taslak; son hâli geliştiriciyle koda bakılarak doldurulur ⚠. Tüm aktarım HTTPS ile şifreli. Veriler "paylaşılmaz": hizmet sağlayıcılar (Supabase, Google Gemini, Firebase/Expo push, RevenueCat) kullanıcı adına işlediği için Play tanımında "paylaşım" sayılmaz ⚠, ama gizlilik politikasında adlarıyla yazılır.

| Uygulamadaki veri | Data Safety türü | Toplanıyor | Zorunlu mu | Amaç |
|---|---|---|---|---|
| Anonim hesap kimliği (Supabase anonymous auth) | Kişisel bilgiler > Kullanıcı kimlikleri | Evet | Evet | Uygulama işlevi, hesap yönetimi |
| Push token (FCM/Expo) | Cihaz veya diğer kimlikler | Evet | Hayır (bildirim izni verilirse) | Uygulama işlevi (bildirim) |
| Takım / maç takipleri, bildirim tercihleri | Uygulama etkinliği > Uygulama içi etkileşimler | Evet | Hayır | Uygulama işlevi, kişiselleştirme |
| Aktif günler (F4) | Uygulama etkinliği > Uygulama içi etkileşimler | Evet | Evet | Analiz (hizmeti iyileştirme) |
| Davet kodu ve davet ilişkisi (F3) | Uygulama etkinliği > Uygulama içi etkileşimler (veya Diğer kullanıcı kimlikleri ⚠) | Evet | Hayır | Uygulama işlevi |
| Taktik Asistan soruları | Uygulama etkinliği > Kullanıcının oluşturduğu diğer içerik | Evet | Hayır | Uygulama işlevi (AI yanıtı; Gemini'ye gönderilir) |
| Abonelik / satın alma durumu | Finansal bilgiler > Satın alma geçmişi | Evet | Hayır | Uygulama işlevi, hesap yönetimi |
| Pro bekleme listesi / AI hata bildirimi notu (F2/F7) | Uygulama etkinliği | Evet | Hayır | Uygulama işlevi, analiz |
| Konum, kişiler, e-posta, telefon, fotoğraf | — | **Hayır** | — | — |
| Çökme kaydı / tanılama | Uygulama bilgileri ve performans | Sentry vb. eklenirse **evet** (şu an yok) | — | — |

- **Silme:** uygulama içi "Hesabımı sil" var. Play ayrıca **web üzerinden hesap/veri silme talebi bağlantısı** istiyor (hesap oluşturan uygulamalar için; anonim hesabın kapsamı ⚠). Destek sitesinde basit bir silme talebi sayfası hazırlanır: kullanıcı Ayarlar'daki "Hesap kimliği"ni yazar.

### 4.5 Gizlilik politikası URL'si
- Zorunlu: herkese açık, giriş istemeyen, PDF olmayan bir web sayfası. Destek sitesinde (ör. GitHub Pages) `/gizlilik` ve `/kvkk`. Uygulama içi metinle (src/lib/legal.ts) birebir aynı.
- Eklenecekler: Gemini'ye gönderilen soru ve maç verisi, RevenueCat ve Play ile abonelik verisi, aktif günler (120 gün), davet ilişkisi, yurt dışına aktarım (KVKK m.9; Supabase, Google, RevenueCat ⚠ hukukçu).

---

## 5. Kapalı test ve ön kayıt

### 5.1 Doğrulanmış şart
Google Play Console Yardım ("App testing requirements for new personal developer accounts", answer/14151465; 18 Kasım 2026'da okundu):
- 13 Kasım 2023'ten sonra açılan kişisel hesaplar, **en az 12 test kullanıcısının son 14 gün boyunca kesintisiz kayıtlı olduğu** bir kapalı test yapmalı.
- Ayrılıp yeniden katılan test kullanıcısının 14 günü ardışık olmalı; 14 günden kısa kalıp ayrılan sayılmaz.
- Şart sağlanınca Play Console Panosu'ndan üretim erişimine başvurulur (kapalı test, uygulama ve üretime hazırlık soruları). İnceleme **genellikle 7 gün veya daha kısa**, bazen uzun.
- Az test kullanıcısı veya **yetersiz test etkileşimi** nedeniyle ek test istenebilir.
- Üçüncü taraf kaynaklar: kuruluş (organization) hesapları bu şarttan muaf; açık test bu şartı karşılamaz; ön kayıt üretim erişimine kadar kapalı ⚠ (Console'da doğrulanmalı).

### 5.2 Test ekibi planı
- **Hedef: 20-25 kayıtlı test kullanıcısı**, en az 15'i günlük aktif. 12'nin altına düşmemek için yedek.
- Kaynak: mevcut APK kullanıcıları (uygulama içi bant, OTA ile), Telegram kanalı, Pro bekleme listesi, çevre. Her test kullanıcısının bir Google hesabı olmalı; e-posta listesi bir Google Grubu ile yönetilir (kişisel veri yalnız bu amaçla, KVKK aydınlatmasıyla).
- Test kullanıcılarına net görev listesi: her gün uygulamayı aç, bir takım takip et, bir maçın AI raporunu oku, Taktik Asistan'a soru sor, haftada bir geri bildirim. Geri bildirim kanalı: Telegram test grubu + Play özel geri bildirimi.
- **Teşekkür (ödül değil, yorum karşılığı değil):** test ekibi "Kurucu Test Ekibi" listesine (izinle) girer; Pro çıktığında ücretsiz Pro süresi verilmesi Play abonelik promosyon kodlarıyla mümkünse yazılı ve sınırlı olarak vaat edilir ⚠ (promosyon kodu türleri doğrulanmalı).
- Test sırasında Play Billing **lisans test kullanıcılarıyla** denenir; gerçek ödeme gerekmez.
- 14 günlük sayaç her gün Console'dan izlenir (KPI T1).

### 5.3 Ön kayıt
- Yeni kişisel hesapta ön kayıt, üretim erişimine kadar açılamaz ⚠. Bu yüzden lansman öncesi talep **kendi kanallarımızla** toplanır: Telegram kanalı, uygulama içi bant (APK kullanıcılarına), Pro bekleme listesi (F2) ve destek sitesindeki "Play'e çıkınca haber ver" formu.
- Üretim onayı ile halka açık yayın arasına birkaç gün konabiliyorsa ön kayıt kısa süre açılır ⚠; açılamazsa plan değişmez.

---

## 6. Zaman çizelgesi (hesap satın alma = H0)

Varsayım: hesap ~2 hafta sonra alınır (bugün = H−2). Halka açık lansman (L) en erken ~H+3, büyük olasılıkla H+3…H+4. Hesap daha erken alınırsa tüm çizelge kayar.

| Hafta | Geliştirici | Pazarlama | Çıktı |
|---|---|---|---|
**Sürüm 3.1 güncellemesi:** Play hesabı ertelendi; H0 tarihi belli değil. Eski H−2 / H−1 işlerinin çoğu yapıldı (§0.3). Çizelge iki parçadır: hesaptan bağımsız **"şimdi" evresi** ve H0'a göreli evreler.

**Şimdi evresi (hesaptan bağımsız; 14 Aralık haftası ve sonrası):**
| Zaman | Geliştirici | Kullanıcı | Pazarlama |
|---|---|---|---|
| Pro veri başlangıcı (önümüzdeki hafta) | Ücretli plan geçişi, 1 maç günü doğrulama; 0024 + sync-matches deploy (puan durumu); F2 tamamlanır | Pano aboneliği bitiş tarihini takvime yaz; gizlilik/KVKK yer tutucularını doldur, URL'yi yayımla | Tazelik aşaması F0 → F1 (§7); KPI 10.3 ölçümü başlar |
| Pro veri + 7 gün | **1.1.0 AAB build'i** (Play'e hazır; RevenueCat anahtarı boşsa ödeme kapalı kalır) | İmza anahtarı kararını geliştiriciyle ver | Test ekibi listesi 25 kişiye; ekran görüntüleri 1.1.0 arayüzünden yeniden (puan durumu dahil); öne çıkan grafik düzeltmesi |
| Pro veri + 14 gün ve sonrası | Hata düzeltmeleri (1.1.x OTA) | Play hesabını al (H0) | Tazelik F2 değerlendirmesi; ücretli verinin ilk 2 haftası raporu; 1.0.0 APK kullanıcılarına "1.1 yakında Play'de" bandı yok (OTA 1.0.0'a gider ama vaat tarihsiz kalır) |

**Hesap alındıktan sonra (H0 = satın alma günü):**
| Hafta | Geliştirici / kullanıcı | Pazarlama | Çıktı |
|---|---|---|---|
| **H0** | Kimlik doğrulama ⚠; uygulama kaydı, Play App Signing (kararlaştırılan anahtar); Play ürünleri + 7 gün deneme; RevenueCat projesi, anahtarlar, webhook secret'ları; iç test (internal) ile lisans test kullanıcısıyla satın alma → Pro → geri yükleme → iptal | Mağaza sayfası, Data Safety, IARC, hedef kitle (18+), gizlilik URL'si | Kapalı test parçası yüklendi, test ekibi davet edildi |
| **H+1** | Kapalı test gün 1-7; ödeme lisans test kullanıcılarıyla doğrulanır | Test ekibine günlük görev; KPI T1 her gün | ≥ 12 kesintisiz test kullanıcısı (hedef 15+) |
| **H+2** | Kapalı test gün 8-14 | Lansman içerikleri: 3 kısa video, kartlar (Play rozeti), topluluk mesajları | 14. gün sonunda üretim başvurusu |
| **H+3** | Üretim incelemesi (genellikle ≤ 7 gün ⚠); onayla aşamalı yayın (%20 → %100) | §8.1 kapısı geçildiyse "Pro" dili; onay gününde lansman | **L: halka açık** |
| **H+4** | Çökme/ANR izleme, F12b (NBA tazeliği), F1 | İlk yorumlara yanıt, ilk hafta KPI'ları | İlk hafta raporu |

İnceleme H+3'te gelmezse lansman içerikleri bekletilir; test ekibi uygulamayı kullanmaya devam eder ("ek test" riskine karşı). Hesap ne kadar geç alınırsa ücretli veri (ve maliyeti) lansmandan o kadar önce başlamış olur: ücretli verinin ilk haftaları 1.0.0 APK kullanıcılarıyla ölçülür (§10.3).

Lansmandan sonraki ilk 30 gün (L…L+30): haftalık içerik ritmi (NBA sabah kartı, hafta sonu maç sonu AI kartı), haftada en fazla 3 vitrin maçı, ayda bir şeffaf geliştirici günlüğü.

---

## 7. Tazelik mesajı (Pro API ile)

**Futbol (API-Football Pro, 7.500 istek/gün, dakikalık senkron):** Dakikalık senkron bizim yoklama sıklığımızdır; veri sağlayıcının kendi gecikmesi ölçülmedi. Mesaj ölçümle ilerler:

| Aşama | Ne zaman | Söylenebilir | Söylenemez |
|---|---|---|---|
| F0 | Ücretli plan canlıda doğrulanmadan | Mevcut metin: "~30 dk aralıkla" | Her türlü yeni hız iddiası |
| F1 | Ücretli plan açık, < 7 gün ölçüm | "Futbolda maç sırasında sık güncellenir. Her maçta son güncelleme saati yazar." | Dakika rakamı, "anlık", "gerçek zamanlı" |
| F2 | ≥ 7 gün ölçüm (KPI 13: canlı maçlarda "Son güncelleme" aralığı medyanı ve %90'lık dilim) | "Futbolda maç sırasında genellikle ~X dakika içinde güncellenir" (X = ölçülen %90'lık dilim, yukarı yuvarlanır) | "Her zaman", "garanti", ölçülenden küçük rakam |
| F3 | Olay → ekran gecikmesi ayrıca ölçülürse (gerçek gol saati ile uygulamada görünme farkı, en az 20 maç örnek) ve %90'ı ≤ 60 sn ise | "Dakika dakika" kabul edilebilir | "Anlık" yine kullanılmaz (ölçülemeyen bir hız vaadidir) |

**NBA (ücretsiz plan, 100/gün):** Sürüm 2.2'deki aşamalar geçerli: "~30 dk aralıkla" → F12b yayında ve 7 gün log varsa "maç saatlerinde daha sık". Box score yalnız biten maçta.

Kurallar:
- **Tek cümlede iki spor birleştirilmez.** "Skorlar dakikalık güncellenir" yanlıştır (NBA için doğru değil).
- Uygulama içi not ("~30 dk aralıkla güncellenir") spora göre ayrılmalı; pazarlama metni uygulama metninden önce değişmez.
- Rakiplerle hız karşılaştırması yapılmaz.
- Kota tükenirse güncelleme durabilir; "en geç X dk" garantisi verilmez.

**Sürüm 3.1 — aşama zamanlaması (Pro veri önümüzdeki hafta başlıyor):**
| Aşama | En erken | Koşul (hepsi) |
|---|---|---|
| F0 → F1 | Pro verinin **ikinci günü** | Ücretli plan etkin; 1 maç günü logda dakikalık senkron görüldü; `football_plan_state` = paid; uygulama içi not "Futbolda maç sırasında skorlar sık güncellenir…" gerçekten görünüyor (1.0.0'da `api_paid` ile zaten var). |
| F1 → F2 | Pro verinin **8. günü** (Aralık sonu civarı) | ≥ 7 gün ve ≥ 30 canlı futbol maçı örneği; KPI 13 medyan ve %90'lık dilim hesaplandı; ölçüm döneminde plan hiç `degraded` olmadı. X = %90'lık dilim, yukarı yuvarlanır. |
| F3 | Ölçüm yapılırsa, en erken 4. hafta | §7 F3 koşulu (≥ 20 maçta olay → ekran gecikmesi). Yapılmazsa F2'de kalınır. |

**Geri çekme kuralı (plan bitiş emniyeti):**
- API-Football pano aboneliği otomatik yenilenmez. Plan biterse sunucu ücretsiz moda düşer, ama `app_config.api_paid` **kendiliğinden false olmaz**. Bu durumda uygulama içi not hâlâ "sık güncellenir" diyebilir ve bu yanlış olur.
- Bu yüzden: `football_plan_state` `degraded` görüldüğü gün tüm tazelik iddiaları (mağaza açıklaması, sabitlenmiş Telegram mesajı, profil metinleri) F0 diline döner. Geliştiriciden, ücretsize elle dönüşte (`docs/ucretli-gecis.md` bölüm C) `api_paid=false` yapması istenir. Plan yenilenir ve 1 maç günü doğrulanırsa aşama F1'den yeniden başlar (F2 için yeni 7 günlük ölçüm gerekir).
- Bitişe ≤ 3 gün kala sunucu uyarı loglar. Pazarlama, bitiş tarihinden 3 gün önce tazelik içeren yeni içerik planlamaz.

### 7.1 Puan durumu mesajı (F10)
Gerçek: yalnız **futbol**; ücretli veri planında; uygulamanın kapsadığı liglerden fikstür penceresinde maçı olanlar (en çok ~14 lig); **günde iki kez** güncellenir (03:00 ve 15:00 UTC); maç ekranının Özet sekmesinde, iki takım vurgulu kısa tablo + "Tüm tablo"; "Son güncelleme" ve "Sezon 2026/27" yazar. NBA konferans tablosu yok. İstemci ekranı 1.1.x build'iyle gelir.

| İzinli | Yasak |
|---|---|
| "Maç ekranında puan durumu: iki takımın ligdeki yeri" | "Canlı puan durumu", "anlık sıralama", "maç sırasında güncellenen tablo" (günde iki kez güncellenir) |
| "Puan durumu günde iki kez güncellenir; son güncelleme saati yazar" | "Tüm ligler", "her lig" (kapsam sınırlı; tablosu olmayan maçlarda bölüm boş) |
| "Süper Lig ve Avrupa liglerinde puan durumu" (yalnız o hafta gerçekten tablo görünüyorsa) | "NBA puan durumu / konferans sıralaması" (yok) |
| Mağaza açıklamasında ücretsiz özellik olarak (veri planı sunucu tarafında) | "Pro ile puan durumu" (kullanıcıya ücretli değil) ya da "yakında" tarihli vaat |
| | Tabloyu kart/görsel olarak sosyal medyada yeniden yayımlamak (veri sağlayıcı şartları ⚠); uygulama ekran görüntüsünde küçük görünmesi sorun değil |
| | 1.0.0 APK kullanıcılarına "puan durumu geldi" duyurusu (ekran 1.1.x'te) |

Plan düşerse (degraded) tablo eski kalır; geri çekme kuralı puan durumu için de geçerlidir ("günde iki kez güncellenir" cümlesi kaldırılır).

---

## 8. Pro fiyatı ve deneme (Play)

Kaynak: rakip araştırması §7 ve §12.3 (öneriler araştırma bulgusu değildir). Türkiye'de reklamsız skor premium'u çok ucuz (Maçkolik Pro 14,99 TL/ay, eski olabilir); AI abonelikleri 200-1.000 TL/ay. Skor+ Pro ikisinin arasında, AI değeriyle gerekçelendirilir; "reklamsız" Pro'nun gerekçesi değildir (ücretsizde de reklam yok).

**Lansman önerisi:**
| Plan | Fiyat (KDV dahil, Play TL fiyat kademesine göre ⚠) | Not |
|---|---|---|
| Aylık | **59,99 TL** | Araştırma bandının alt ucu: değer henüz kanıtlanmadı. |
| Yıllık | **499,99 TL** | Aylığa göre ~%30 tasarruf (59,99 × 12 = 719,88 TL). |
| Ücretsiz deneme | **7 gün**, iki planda da, kullanıcı başına bir kez (Play deneme teklifi) | 7 gün en az bir hafta sonu maç döngüsünü kapsar. |

- Fiyat artık koddan değil Play'den gelir (StorePaywall, `priceString`). Yukarıdaki fiyatlar Play Console'da ürün tanımlanırken girilir; kodda değişiklik gerekmez.
- Fiyat artışı ileride yeni abonelere uygulanır; mevcutlar korunur (güven).
- **Maliyet:** Gemini maliyeti kullanıcı başına ölçülür (deneme kullanıcıları dahil). Deneme kötüye kullanımı için asistan soru sınırı (maç başına 3) korunur.
- **Gelir hesabı:** Play hizmet ücreti abonelikte %15 ⚠ (güncel oran doğrulanmalı); RevenueCat aylık 2.500 $ izlenen gelire kadar ücretsiz (üçüncü taraf ⚠). 20/B istisnası ve %15 stopaj için mali müşavir ⚠.
- **Pazarlamada:** fiyat yalnız mağaza ve paywall'da. Sosyal içerikte fiyat yerine "7 gün ücretsiz dene" kullanılabilir; deneme bitince ücretlendirileceği aynı cümlede söylenir.
- Bekleme listesi ve test ekibine lansman teşekkürü: uzatılmış deneme veya promosyon kodu, Play'in izin verdiği biçimde ⚠. "Ömür boyu Pro" vaadi yok.

### 8.1 "Pro · yakında" → "Pro" geçiş kapısı
Bugün uygulama, RevenueCat anahtarı yokken "Pro abonelik çok yakında" der; pazarlama da "Pro (yakında)" dilini kullanır. Pazarlama "Pro", "7 gün ücretsiz dene", "Pro'ya geç" dilini **ancak şu koşulların hepsi sağlanınca** kullanır:

1. 1.1.x sürümü Play'de **üretimde** (kapalı test değil) ve aşamalı yayın en az %20.
2. `EXPO_PUBLIC_REVENUECAT_ANDROID_KEY` üretim build'inde/OTA'sında dolu; paywall "çok yakında" yerine mağaza fiyatını gösteriyor.
3. Üretimde **gerçek bir satın alma uçtan uca doğrulandı** (geliştirici veya izinli bir test kullanıcısı, gerçek kartla, sonra iade): satın alma → webhook kaydı (`billing_events`, PRODUCTION) → uygulamada Pro açık → "Satın alımları geri yükle" çalışıyor → iptal sonrası dönem sonuna kadar Pro, sonra kapanıyor (iptal adımı lisans test kullanıcısıyla da doğrulanabilir).
4. Deneme teklifi Play Console'da etkin ve paywall'da "7 gün ücretsiz dene, deneme bitince … ücretlendirilir" metni görünüyor.
5. `admin_billing_summary` son 24 saatte `invalid` veya işlenemeyen olay göstermiyor; webhook 500 dönmüyor.
6. Pro'nun vaat ettiği futbol özellikleri ücretli veri planına bağlıysa (devre arası raporu, kırmızı kart analizi) plan `paid` durumda.

Geçişte değişenler: Telegram sabit mesajı, mağaza açıklamasındaki "SKOR+ PRO" bölümü (zaten fiyatsız), F2 vitrin etiketi "Pro (yakında) örneği" → "Pro örneği", mağaza ekran görüntüleri 1, 4, 8 (hap "PRO · YAKINDA" → "PRO", §3.5.1), bekleme listesine tek seferlik duyuru (uygulama içi; tanıtım push'u değil). **Mağaza metni A→B (aynı gün, ekran görüntüleriyle birlikte):** (a) başlık §3.1 Sürüm A → Sürüm B ve kısa açıklama §3.2 Sürüm A → Sürüm B (tek güncelleme; başlık incelemeye girer); (b) tam açıklama §3.3 Sürüm A → Sürüm B; (c) `[K-API]` ve `[K-VİTRİN]` satırları o günkü duruma göre yeniden süzülür, işaretler silinir; (d) Play Console sayacında kısa ≤ 80, tam ≤ 4.000 kontrol edilir; (e) mağaza girişi kaydedildikten sonra sayfa telefonda açılıp açıklama, kare 1, 4, 8 ve paywall'ın aynı durumu ("Pro", "yakında" değil) anlattığı görülür. A metni satış açıkken mağazada bir gün bile kalmaz; B metni de satış açılmadan yüklenmez. Koşullardan biri sonradan bozulursa (webhook hatası, plan düşüşü) satış dili duraklatılır, "yakında" diline dönülmez; yalnız yeni tanıtım yapılmaz.

---

## 9. Paylaşım ve davet (Play bağlantısı)

### 9.1 Bağlantı biçimi
Tüm paylaşımlar Play mağaza sayfasına gider, `referrer` parametresinde UTM taşır:

```
https://play.google.com/store/apps/details?id=com.skorplus.app&referrer=utm_source%3D<kaynak>%26utm_medium%3D<ortam>%26utm_campaign%3D<kampanya>%26utm_content%3D<davet_kodu>
```

| Kullanım | utm_source | utm_medium | utm_campaign |
|---|---|---|---|
| Uygulama içi maç paylaşımı (F3) | app | share | match_share |
| Uygulama içi davetiye (F3) | app | invite | invite (utm_content = davet kodu) |
| Telegram kanalı | telegram | social | launch / nba_morning / ai_showcase |
| Reddit / Discord / X | reddit / discord / x | social | launch |
| QR (afiş, video sonu) | qr | offline / video | launch |
| İçerik üreticisi | creator_<takma ad> | referral | creator |

- Play Console edinme raporları `utm_source` / `utm_campaign` kırılımı gösterir ⚠ (rapor ayrıntısı doğrulanmalı).
- **Davet kodunun otomatik okunması** Play Install Referrer kütüphanesini gerektirir (native modül → RevenueCat ile aynı yeni build'e eklenir ⚠). Okunamazsa F3'teki elle kod girişi yedek olarak kalır.
- F13 web önizleme sayfası kullanılacaksa, sayfanın "Skor+'ı indir" düğmesi aynı referrer'lı Play bağlantısını taşır.
- Kısaltıcı kullanılmaz (WhatsApp'ta güvensiz görünür, servis kapanırsa bağlantı ölür).

### 9.2 Davet ödülü (Play politikasıyla uyumlu)
- Davet eden: 3 aktif davet (davetli en az 2 ayrı gün aktif) → Pro deneme süresi uzatması veya promosyon kodu ⚠ (RevenueCat promosyonel yetki / Play promosyon kodu doğrulanmalı). Nakit yok.
- Davet, yükleme veya yorum karşılığı değil, **aktif kullanım** karşılığıdır. Ödül asla Play yorumuna, puana veya "5 yıldız"a bağlanmaz.
- Sahte davet önlemleri F3'teki gibi: kendi kodu yok, 7 günden eski hesap kod giremez.

### 9.3 Paylaşım metinleri (kısa)
- NBA: `Rockets 112-105 Lakers (MS) · En skorer: J. Smith 31 sayı, FG% 52 · Skor+: <Play bağlantısı>`
- Futbol: `<Ev> 2-1 <Deplasman> (MS) · En yüksek puan: X (8,4) · Skor+: <bağlantı>`
- Davetiye: `Futbol ve NBA skorları, Türkçe AI maç analizi. Reklamsız. Davet kodum: ABC123 · <bağlantı>`
- Canlı maçta paylaşım: futbolda ücretli plan F2 aşamasına gelene kadar gizli; NBA'de gizli.

---

## 10. KPI'lar

Hedefler tek geliştiricinin sıfır bütçeli lansmanı için **hedeftir, tahmin değildir**. Kaynaklar: Play Console (edinme, dönüşüm, Android vitals, abonelik), RevenueCat, Supabase. Haftalık 15 dakikalık tablo.

### 10.1 Lansman öncesi
| # | KPI | Kaynak | Hedef |
|---|---|---|---|
| T1 | Kesintisiz kayıtlı test kullanıcısı (günlük) | Play Console kapalı test | Her gün ≥ 15 (asla < 12) |
| T2 | Test kullanıcılarının günlük aktif oranı | F4 `user_activity_days` | ≥ %60 |
| T3 | Test sürecinde açılan kritik hata | Telegram test grubu, Play geri bildirimi | Üretim başvurusundan önce 0 açık kritik |
| T4 | "Play'e çıkınca haber ver" kaydı | Form + Telegram üye sayısı | 200 |

### 10.2 Lansman sonrası
| # | KPI | Tanım | Kaynak | H+4 (lansman haftası) | L+30 |
|---|---|---|---|---|---|
| 1 | Mağaza sayfası ziyaretçisi | Tekil ziyaretçi | Play Console | 1.000 | 5.000 |
| 2 | Mağaza dönüşümü | Ziyaretçi → yükleme | Play Console | ≥ %25 | ≥ %30 |
| 3 | Yeni yükleme | Edinme, `utm_source` kırılımlı | Play Console | 250 | 1.500 |
| 4 | Aktivasyon | ≥ 1 takım takip eden yeni hesap oranı | Supabase | ≥ %50 (F5 ile) | ≥ %50 |
| 5 | Bildirim izni | Push token kaydı / yeni hesap | Supabase | ≥ %60 | ≥ %60 |
| 6 | D7 tutma | F4 aktif günler | Supabase | ölçülür | ≥ %25 |
| 7 | Deneme başlatma | Yeni hesap içinde deneme başlatan | RevenueCat / Play | ≥ %5 | ≥ %5 |
| 8 | Deneme → ücretli | Denemesi biten içinde ücretliye geçen | RevenueCat | ölçülür | ≥ %30 |
| 9 | Ücretli abone | Aktif ücretli abonelik | RevenueCat | ölçülür | 30 |
| 10 | Davet katsayısı | Davetle gelen / tüm yeni hesap | `invited_by` + `utm_medium=invite` | ≥ %10 | ≥ %15 |
| 11 | Paylaşımdan yükleme | `utm_medium=share` ve `invite` yüklemeleri / toplam | Play Console | ≥ %15 | ≥ %20 |
| 12 | Mağaza puanı | Ortalama puan ve yorum sayısı | Play Console | ≥ 4,3 | ≥ 4,3 |
| 13 | Futbol tazeliği | Canlı maçta "Son güncelleme" aralığı medyanı ve %90'lık dilimi | Supabase + loglar | ölçülür | §7 aşama kararı |
| 14 | Kararlılık | Çökmesiz kullanıcı oranı, ANR oranı | Android vitals | ≥ %99 çökmesiz | ≥ %99,5; ANR Play eşiğinin altında ⚠ |
| 15 | AI maliyeti | Pro/deneme kullanıcısı başına aylık Gemini maliyeti | Supabase token kolonları | ölçülür | Aylık Pro fiyatının ≤ %20'si |
| 16 | AI hata bildirimi | Bildirim / AI rapor görüntülemesi | F7 tablosu | ölçülür | < %2 |

- Kota sağlığı (NBA ≤ 94/gün; futbol 7.500 sınırının altında) teknik izleme olarak kalır.
- Gerçek sayılar paylaşılırken yuvarlama ve şişirme yok.

### 10.3 Ücretli verinin ilk 30 günü (futbol, Pro veri başlangıcı = G0)
Bu dönemde kullanıcı tabanı büyük olasılıkla hâlâ 1.0.0 APK kullanıcılarıdır; ölçümler sunucu tarafıdır. Amaç: tazelik iddiasına kanıt, ücretli verinin maliyetini gerekçelendirmek, lansmana temiz bir başlangıç. Hedefler hedeftir, tahmin değildir.

| # | KPI | Tanım | Kaynak | G0+30 hedefi |
|---|---|---|---|---|
| P1 | Plan kesintisizliği | `football_plan_state` = paid olan gün oranı | `app_config`, `docs/ucretli-gecis.md` bölüm D sorgusu | %100 (0 gün `degraded`) |
| P2 | Futbol tazeliği | Canlı maçlarda ardışık "Son güncelleme" aralığının medyanı / %90'lık dilimi | `matches.updated_at` + loglar | Medyan ≤ 2 dk, %90 ≤ 5 dk (ölçülür; ilan için §7 aşama kuralları) |
| P3 | Örneklem | Ölçüme giren canlı futbol maçı | Supabase | ≥ 100 maç |
| P4 | Kota kullanımı | Günlük API isteği / 7.500 | `sync_state`, `/status` | Ortalama ≤ %60, hiçbir gün ≥ %90 değil |
| P5 | Devre arası raporu zamanlaması | Takip edilen maçta HT'den sonra rapor kuyruğa girme süresi | Job tabloları | %90 ≤ 6 dk |
| P6 | Akıllı Alarm gürültüsü | Takip edilen maç başına alarm sayısı ve alarm türü kapatma oranı | `match_alerts`, `notification_prefs` | Maç başına ortalama ≤ 2; kapatma oranı < %10 |
| P7 | Puan durumu tazeliği ve kapsamı | Fikstürde maçı olan izlenen liglerde son 12 saatte güncellenmiş tablo oranı | `standings`, `standings_fetches` | ≥ %90 (0024 kurulduktan sonra) |
| P8 | Futbol kullanıcısı D7 | G0'dan önceki 30 güne göre futbol takip eden kullanıcıların D7'si | F4 `user_activity_days` | Ölçülür; artış beklenir, hedef konmaz (dış etkenler) |
| P9 | AI hata bildirimi oranı | F7 bildirimi / AI rapor görüntülemesi | `admin_ai_report_summary` | < %2 |
| P10 | Maliyet | Aylık API planı + Gemini maliyeti / aktif kullanıcı | Fatura + token kolonları | Ölçülür; lansman fiyat kararına girdi |

Raporlama: G0+7 (F2 tazelik kararı), G0+14 ve G0+30'da kısa not. P1 bir gün bile başarısızsa §7 geri çekme kuralı uygulanır ve ilgili haftanın P2 değeri ilana kullanılmaz.

---

## 11. Reklamcı ajan için özet brief

**Ürün:** Skor+ — Türkçe futbol ve NBA skor uygulaması, Pro'da Türkçe AI maç analizi. Android, Google Play'de (lansmandan önce "yakında Google Play'de"). iOS yok.

**Tagline:** "Skoru herkes görür, nedenini sen gör." NBA: "Sayılar box score'da, anlamı Türkçe yorumda."

**Ton:** Sakin, zeki, veriye dayalı. Kulüp tarafsız. NBA içeriğinde basketbol dili; futbol teriminden kaçınılır. Bağımsız tek geliştirici hikâyesi güçtür.

**Ana mesajlar:**
1. Maçın nedenini Türkçe oku: futbolda xG, momentum, teknik direktör etkisi; NBA'de TS%, kırılma periyodu, bench. (Pro, 7 gün ücretsiz deneme.)
2. Takımını takip et; maç başlayınca ve veriyle anlamlı anda haber al (futbol Akıllı Alarm). Reklam yok.
3. NBA box score ve futbol kadro/puanlar ücretsiz.
4. Google Play'de; tek geliştirici, bağımsız proje.

**Tek CTA kuralı:** "Google Play'den indir" (referrer'lı bağlantı) veya lansman öncesi "Haber ver / test ekibine katıl". İkisi aynı içerikte birlikte verilmez.

**Yasaklı iddialar ve ifadeler:**
- "Anlık", "gerçek zamanlı", "en hızlı"; §7 aşamasında izin verilmeyen hiçbir dakika rakamı. Futbol ve NBA tazeliği tek cümlede birleştirilmez. "En geç X dk" garantisi yok.
- "Canlı box score" (NBA box score yalnız biten maçta), "NBA seri alarmı" (kapalı).
- Puan durumu için "canlı", "anlık", "tüm ligler", "NBA puan durumu", "Pro ile puan durumu" (§7.1).
- Ücretli plan `degraded` iken herhangi bir futbol tazelik iddiası (§7 geri çekme kuralı).
- §8.1 kapısı geçilmeden "Pro'ya geç", "abone ol", "7 gün ücretsiz dene".
- "Gol bildirimi" (uygulamada ayrı bir gol bildirimi doğrulanmadı ⚠); "gol tahmin eder", "gol geliyor". Baskı alarmı için doğru dil: "baskıyı veriyle gösterir".
- "Kesin", "garanti", "kazandırır", "kupon", "oran", "iddaa", "bahis", "tahmin", "kim kazanır".
- "Resmî uygulama", "NBA/TFF/UEFA/kulüp onaylı" ve ortaklık imaları.
- "Türkiye'nin ilk/tek", "en iyi", "1 numara" ve kanıtsız karşılaştırma.
- "Ücretsiz Pro" (deneme dışında), "ömür boyu Pro", deneme bitince ücretlendirmeyi söylemeyen "ücretsiz dene" metni.
- Sosyal içerikte fiyat (fiyat yalnız mağaza ve paywall'da; değişince eski içerik yanıltmasın).
- "Maçın oyuncusu" paylaşım metinlerinde (yerine "En yüksek puan"); "Haftanın oyuncusu".
- "Birazdan", "maç biter bitmez", "anında" (box score ve özet zamanlaması garanti değil).
- "Yorum yap, Pro kazan" veya puan/yorum karşılığı herhangi bir ödül.
- "%100 güvenli", "verilerin hiç toplanmaz" (Data Safety ile çelişir).
- Uydurma kullanıcı/indirme sayısı, puan, yorum alıntısı.
- Kapsam dışı: kadın ligleri, alt yaş takımları, Basketbol Süper Ligi, EuroLeague, iOS.

**Görsel kurallar:** Kulüp/lig/NBA logoları, oyuncu fotoğrafları, maç görüntüleri öne çıkarılmaz. Ekran görüntüleri gerçek. AI örnekleri gerçek maçlardan, "AI tarafından üretildi" etiketiyle; Pro ekranlarında "Pro" rozeti.

**Kanallar (öncelik):** WhatsApp (uygulama içi paylaşım) → Telegram kanalı + izinli Telegram/Discord toplulukları → Reddit Türkiye (moderatör izniyle) → X → kısa video → içerik üreticileri.

---

## 12. APK kullanıcılarının geçişi
- OTA ile uygulama içi bant: önce "Test ekibine katıl" (H−2), lansmanda "Skor+ artık Google Play'de" + Play bağlantısı (`utm_source=apk_banner`).
- İmza anahtarı aynıysa Play sürümü APK'nın üstüne güncellenir ve takipler korunur ⚠ (§0.3). Değilse bant "kaldırıp Play'den kur" der ve takip kaybı dürüstçe yazılır; bu durumda F14 (takip taşıma kodu) lansmandan önce yapılmalı.
- GitHub Releases'teki APK'lar lansmandan sonra kaldırılır veya "artık güncellenmiyor" notu alır; destek sitesi Play'e yönlendirir.

---

## Ek: Doğrulanması gereken açık konular
0. (3.1) 0020 (AI hata bildirimi) ve 0024 (puan durumu) SQL'lerinin üretimde uygulanıp uygulanmadığı; `api_paid`'in plan bitişinde elle false yapılacağının geliştirici ile teyidi; puan durumu verisinin uygulama dışında yeniden yayımlanma koşulları.
1. Play App Signing'de mevcut EAS anahtarının kullanımı (APK → Play güncelleme yolu). **Kritik.**
2. Ön kaydın yeni kişisel hesapta üretim erişiminden önce açılıp açılamadığı (üçüncü taraf kaynak "kapalı" diyor).
3. Play AI içerik politikasının Skor+ türü analiz uygulamasına kapsamı (F7 lansman şartı olarak ele alınıyor).
4. Anonim hesaplarda web silme bağlantısı zorunluluğu.
5. Data Safety türlerinin (davet kodu, aktif gün, asistan soruları) son eşlemesi; hizmet sağlayıcıların "paylaşım" sayılmaması.
6. Play TL fiyat kademeleri, abonelik hizmet ücreti oranı, ücretsiz deneme ve promosyon kodu seçenekleri.
7. RevenueCat promosyonel yetki ile davet ödülü verilebilmesi.
8. Play Install Referrer kütüphanesinin Expo SDK sürümüyle uyumu; Play Console'da UTM raporlarının ayrıntısı.
9. API-Football Pro planında dakikalık senkronun ve Akıllı Alarm'ın canlıda doğrulanması; veri sağlayıcının ticari kullanım ve mağaza görsellerinde yeniden yayım koşulları.
10. 20/B istisnası, ayrı banka hesabı ve stopaj (mali müşavir); KVKK m.9 yurt dışı aktarım (hukukçu).
11. IARC anket sonucu ve hedef yaş kararı (18+ önerisi).
12. Güncel fikstürler (lansman haftasının derbileri, NBA takvimi, Türk oyuncuların takımları).

## Kaynaklar
- [Google Play Console Yardım — Yeni kişisel geliştirici hesapları için uygulama test şartları](https://support.google.com/googleplay/android-developer/answer/14151465?hl=en) (18 Kasım 2026'da okundu)
- [Android Developers Blog — Ekim 2023 politika güncellemesi (AI içerik bildirimi)](https://android-developers.googleblog.com/2023/10/announcing-policy-updates-to-support-app-quality-on-google-play.html), [TechCrunch, Ekim 2023](https://techcrunch.com/2023/10/25/google-plays-policy-update-cracks-down-on-offensive-ai-apps-disruptive-notifications/), [TechCrunch, Haziran 2024](https://techcrunch.com/2024/06/06/google-play-cracks-down-on-ai-apps-after-circulation-of-apps-for-making-deepfake-nudes)
- Üçüncü taraf (ön kayıt ve kuruluş hesabı muafiyeti; ⚠): [Choicely — 12 tester kuralı](https://www.choicely.com/blog/google-play-12-tester-rule), [playcode — Play'de yayın](https://playcode.io/blog/how-to-publish-an-app-on-google-play), [ProAndroidDev — 12 test kullanıcısı](https://proandroiddev.com/how-to-get-12-testers-for-google-play-closed-testing-and-actually-pass-6a2ab52a0779)
- Proje içi: `docs/rakip-arastirmasi.md` §5, §7, §12; `docs/inovasyon-onerileri.md`; `GELISTIRMELER.txt` 3.14-3.27.
