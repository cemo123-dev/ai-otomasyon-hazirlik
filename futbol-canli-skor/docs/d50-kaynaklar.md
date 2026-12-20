# Skor+ Döngü 50 — 2026/27 kaynak kontrolü

20 Aralık 2026 · Dört lig için de anahtarsız, ücretsiz ve yeniden yayımlanabilir veri bulundu. İncelenen dosyalarda aralık ayına kadar güncel skor yok.

| Lig ve doğrudan kaynak | Skorlu maç / sezon | Son skor tarihi |
|---|---:|---|
| [Süper Lig TXT](https://raw.githubusercontent.com/openfootball/europe/master/turkey/2026-27_tr1.txt) | 36 / 306 | 7 Eylül 2026 |
| [La Liga JSON](https://raw.githubusercontent.com/openfootball/football.json/master/2026-27/es.1.json) | 64 / 380 | 20 Eylül 2026 |
| [Serie A JSON](https://raw.githubusercontent.com/openfootball/football.json/master/2026-27/it.1.json) | 50 / 380 | 20 Eylül 2026 |
| [Ligue 1 JSON](https://raw.githubusercontent.com/openfootball/football.json/master/2026-27/fr.1.json) | 41 / 306 | 20 Eylül 2026 |

[OpenFootball Europe](https://github.com/openfootball/europe) ve [football.json](https://github.com/openfootball/football.json) verilerini [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) ile sunuyor. Ticari yeniden dağıtım serbest. İzin veri yayıncısından geliyor. Liglerin resmi yayın yetkisi doğrulanmadı.

JSON için score.ft, TXT için maç satırındaki skor sayıldı. Tarihler erişilen kopyalardaki maç günlerini gösteriyor. JSON günlük üretilse de sonuçlar geriden geliyor. Arşiv ve fikstür için değerlendirilebilir. Canlı skor için önerilmez.

## Üretime alınan akışlar

OpenLigaDB için OPENLIGA_ENABLED=1 ve OPENLIGA_EXTRA=pl,ERE,ucl kullanılır. İkinci ayar kaldırılırsa yalnız Bundesliga devam eder. Kaynakların her biri kendi zamanlamasıyla çalışır. Bir ligdeki 429 yanıtı diğerini durdurmaz. Son 14 günün kesinleşmiş maçları arşive girebilir. Kaynak bir haftalık maç grubu döndürdüğünden her günün veya her maçın dolması beklenmez. Uzatma ve penaltı içeren Şampiyonlar Ligi maçları yanlış 90 dakika skorunu önlemek için atlanır.

- [Premier League](https://api.openligadb.de/getmatchdata/pl)
- [Eredivisie](https://api.openligadb.de/getmatchdata/ERE)
- [UEFA Şampiyonlar Ligi](https://api.openligadb.de/getmatchdata/ucl)
- [Kaynak lisansı](https://www.openligadb.de/lizenz)

## İsteğe bağlı ek kapsam

[Football-Data.org ücretsiz lig listesi](https://www.football-data.org/coverage) ve [plan bilgileri](https://www.football-data.org/pricing) üzerinden Ligue 1, LaLiga ve Serie A gecikmeli sonuçları alınabilir. Mevcut delayedFeed için Supabase Secrets içinde FOOTBALL_DATA_KEY gerekir. Anahtar olmadan bu akış devreye girmez.

Süper Lig için OpenFootball JSON 404 dönerse Europe deposundaki sezon metnini okuyan yedek kod yerelde denendi. Gerçek başlama saati bulunmayan toplu pazar fikstürleri atlanır. Bu dosya geçmiş arşivi topluca içeri aktarmaz.
