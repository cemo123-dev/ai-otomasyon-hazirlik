# Skor+ · Döngü 46 · Ücretsiz futbol sonuçları

20 Aralık 2026, 15.11 TSİ (UTC+3) · 2026/27 sezonu

**Karar.** Bundesliga maç sonları için ilk aday OpenLigaDB. Süper Lig ve Avrupa liglerini birlikte kapsayan, anahtarsız ve yeniden yayın izni açık bir ücretsiz canlı akış doğrulanamadı. Türkiye için TFF'yi elle denetim kaynağı olarak kullanın. Gecikmeli veriyi canlı etiketiyle göstermeyin.

## Yakın tarihli sonuç kontrolü

[TFF 16. hafta fikstüründe](https://www.tff.org/?pageID=198) 19 Aralık sonuçlarını doğrudan kontrol ettim. Saatler TSİ, ev sahibi ilk sırada.

| Başlama | Maç | Sonuç |
|---|---|---|
| 13.30 | Konyaspor – Eyüpspor | 1–0 |
| 16.00 | Başakşehir – Erzurumspor FK | 1–1 |
| 19.00 | Galatasaray – Alanyaspor | 1–1 |

Türkiye örnekleri tek resmî kaynağa dayanıyor. 20 Aralık 13.30 Gençlerbirliği – Çorum FK satırında kontrol sırasında yalnızca çizgi vardı. Bu işaret 0–0 veya maçın bittiği anlamına gelmez.

[OpenLigaDB 14. hafta JSON yanıtını](https://api.openligadb.de/getmatchdata/bl1/2026/14) anahtarsız okuyup [Bundesliga maç merkeziyle](https://www.bundesliga.com/en/bundesliga/matchday/2026-2027/14) karşılaştırdım. Dokuz kayıttan altısında `matchIsFinished=true` idi. Bu altı kaydın tamamında `resultTypeID=2` skoru eşleşti.

| Aralık 2026 | Eşleşen maç sonları |
|---|---|
| 18 | Bayern 2–0 Bremen |
| 19 | Elversberg 1–1 Hamburg, Mainz 2–2 Köln, Augsburg 3–2 Paderborn, Leverkusen 4–1 Frankfurt, Leipzig 2–0 Dortmund |

Kalan üç kayıtta sonuç dizisi boştu. Tek kontrol, gol bildirimlerinin gecikmesini veya sezon boyu doğruluğu ölçmez.

## Kapsam ve kullanım koşulları

| Kaynak | Ücretsiz erişim | Skor+ açısından sınır |
|---|---|---|
| [OpenLigaDB belgeleri](https://www.openligadb.de/) | Topluluk tarafından güncellenen açık API. Bundesliga doğrulandı. | [ODbL](https://opendatacommons.org/licenses/odbl/1-0/) kapsamında kaynak ve lisans bildirimi sağlayın. Uyarlanmış veri tabanının kamuya açılması halinde aynı lisansla paylaşım yükümlülüğünü değerlendirin. Türkiye kapsamı ve güncelleme süresi doğrulanmadı. |
| [Football-Data.co.uk veri indirme](https://football-data.co.uk/data) | Türkiye ve Avrupa ligleri için ücretsiz CSV. Sağlayıcı en az haftada iki güncelleme bildiriyor, pazar ve çarşamba geceleri. | Geçmiş sonuç kontrolüne uygun. Canlı takip için aralık uzun. Uygulamada toplu yeniden yayın izni doğrulanmadı. |
| [football-data.org kapsam](https://www.football-data.org/coverage) ve [tarife](https://www.football-data.org/pricing) | Ücretsiz planda 12 organizasyon, gecikmeli skorlar. İngiltere, Almanya, Fransa, Hollanda ve Portekiz üst ligleri dahil. | Süper Lig ücretsiz listede yok. Token gerektiren maç sorguları denenmedi. |
| [TFF](https://www.tff.org/?pageID=198) ve [Bundesliga](https://www.bundesliga.com/en/bundesliga/matchday/2026-2027) | Resmî sonuçlar tarayıcıdan ücretsiz okunabiliyor. | Otomatik toplama ve yeniden yayın için açık izin doğrulanmadı. Yalnızca elle karşılaştırma için öneriliyor. |

**Gösterim kuralı.** Kaynak ve son kontrol zamanını TSİ olarak gösterin. Bitiş bilgisi veya nihai skor eksikse “Sonuç bekleniyor” yazın. Kaynaklar çelişirse otomatik kesinleştirmeyi durdurup resmî maç kaydını kontrol edin.
