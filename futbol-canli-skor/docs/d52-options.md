# D52 — Süper Lig ve Avrupa için ücretsiz canlı skor

**Karar · 20 Aralık 2026** — İncelenen seçeneklerde mevcut native ekranlar için ücretsiz canlı yayın izni doğrulanamadı. Sıfır bütçeyle en uygun yol, uygulamadan tarayıcıda açılan herkese açık bir skor sayfasında SportScore kullanmak. Native gösterim için önce HTML şartına yazılı istisna isteyin.

## SportScore

[23 Nisan 2026 tarihli API koşulları](https://sportscore.com/developers/terms/) §§1–5, `/api/widget/` için erken aşama ticari projeleri ve gelir elde etmeyi de kapsıyor. Veriyi gösteren **her yüzeyde** görünür, taranabilir HTML bağlantısı gerekiyor.

```html
<a href="https://sportscore.com/" rel="dofollow" title="Sports data by SportScore">Powered by SportScore</a>
```

Native dokunma bağlantısı, yalnızca Hakkında ekranındaki atıf veya taranamayan WebView bu şartı karşılamaz. İstisna verilmezse atıfsız kullanım için ücretli anlaşma gerekir. Kendi sunucusunda önbellekleme ve türetilmiş ürünler serbest. Rakip ham veri servisi ve toplu dağıtım yasak. [Site koşulları](https://sportscore.com/terms/) ayrıca izinsiz kazımayı ve gömmeyi yasaklıyor.

[API belgesi](https://sportscore.com/developers/) ve koşullara göre anahtar gerekmiyor. IP başına yaklaşık 10.000 istek/gün, 60 saniye önbellek ve hizmet garantisi yok. [Yerel test](d52-sportscore.md) Süper Lig’de tek maçın canlı skorunu doğruladı. [Futbol kataloğunda](https://sportscore.com/football/) Şampiyonlar, Avrupa ve Konferans ligleri var. API’de eksiksiz kapsama garanti edilmiyor. Genel liste 50 maçla sınırlı. Pilot öncesinde her turnuvada bilinen fikstürle eşleştirmeyi ve eşzamanlı maçlarda gecikmeyi ölçün.

## Alternatifler

- **API-Football** — [Ücretsiz kota](https://www.api-football.com/pricing) günde 100 istek. İki dakikada bir tek toplu sorgu 120 dakikada 60 istek tüketir. [Koşullar](https://www.api-football.com/terms) yayın lisansı vermiyor. İlgili organizasyonlar için gerekli izinler ayrıca alınmalı.
- **football-data.org** — [Ücretsiz paket](https://www.football-data.org/pricing) skorları gecikmeli veriyor. Canlı skor gereksinimini karşılamıyor.
