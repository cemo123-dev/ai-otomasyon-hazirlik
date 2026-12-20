# Skor+ · Döngü 46 — Ücretsiz NBA canlı skorları

20 Aralık 2026, 15.10 TSİ (UTC+3) · Resmî belge incelemesi. Anahtar alınmadı, canlı istek gönderilmedi. Gecikme ve maç kapsamı sahada ölçülmedi.

**İlk tercih BALLDONTLIE.** Ücretsiz Games uç noktası devam eden maçların skorlarını gerçek zamanlı sunuyor. Sağlayıcı, ticari gösterime ve verinin yeniden dağıtımına açıkça izin veriyor. Skor+ için ilk denemede yalnızca takım adları, skor, maç durumu ve son güncelleme saati yeterli.

| Sağlayıcı | Ücretsiz erişim ve güncellik | Ticari kullanım ve yeniden dağıtım |
|---|---|---|
| [BALLDONTLIE NBA](https://nba.balldontlie.io/) | Dakikada 5 istek. GET /v1/games ücretsiz. Devam eden maçlar için sabit gecikme garantisi belirtilmiyor. | [Koşullar §6 ve §11](https://www.balldontlie.io/terms) kapsamında yasal olarak alınan veri saklanabilir, gösterilebilir, dağıtılabilir ve yeniden satılabilir. Ayrı sağlayıcı lisansı veya atıf gerekmiyor. Hesap erişimi paylaşılamaz. Lig ve takım hakları ayrıca değerlendirilir. |
| [The Odds API](https://the-odds-api.com/) | Ayda 500 kredi. [NBA scores](https://the-odds-api.com/liveapi/guides/v4/#get-scores) yaklaşık 30 saniyede bir güncellenir. daysFrom olmadan canlı ve yaklaşan maçlar 1 kredi, son 1–3 günün biten maçları dahil edilirse 2 kredi. | [Koşullar](https://the-odds-api.com/terms-and-conditions.html) ticari arayüzde gösterime izin veriyor. Sağlayıcının verisi satılan ana ürün olamaz. Bağımsız API, dosya veya veri akışı olarak dağıtım yasak. Ücretli skor ürünü için kapsamı yazılı netleştir. |
| [API-Sports NBA](https://api-sports.io/sports/nba) | Günde 100 istek. Ücretsiz planda veri kapsamı sınırlanabilir. Güncel sezonun canlı kapsamı doğrulanmadı. | [Koşullar](https://api-sports.io/terms) izinsiz yeniden satışı yasaklıyor. Ticari kullanım ve geniş kitlelere yayın için hak sahiplerinden ek lisans gerekebilir. |

## Skor+ için sorgulama planı

- BALLDONTLIE ile maç sırasında sunucudan 30 saniyede bir ortak liste çek. Tek sayfa için dakikada 2 istek gerekir. Ek tarih sorguları ve sayfalama da kotaya dahildir. Tüm izleyicilere aynı önbellekten sun.
- The Odds API tek kredilik sorgularla 30 saniye aralıkta ayda yalnızca 4 saat 10 dakika eder. Seyrek kontrol için ayır. API-Sports aynı aralıkta günde 50 dakika sağlar. Hesaplar tek istekle tüm maçların geldiğini varsayar.
- Başlangıç zamanını Europe/Istanbul ile TSİ’ye çevir. Örneğin 20 Aralık 23.30 UTC, 21 Aralık 02.30 TSİ olur. Komşu kaynak tarihlerini de kontrol et, maç kimliğine göre tekilleştir ve TSİ gününe göre grupla. Gece yarısında süren maçı listede tut.
- Son başarılı güncellemeyi TSİ ile göster. Veri 90 saniyeden eskiyse gecikme uyarısı ver. Listeden kaybolan maçı bitmiş sayma, sonuç durumunu doğrula.
