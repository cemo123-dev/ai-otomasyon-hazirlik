# Döngü 55 • Ücretsiz skor akışı
Yapan / zaman — Codex, Linnaeus, Lagrange ve Noether, 22 Aralık 2026 14.22–14.30 TSİ

## Gerçek ölçüm
Üretimdeki D54 servisine aynı bilgisayardan iki tur istek gönderildi. Her turda altı lig 1,1 saniye arayla sorgulandı ve ardından önbellek ölçüldü. Süreler ilk istekten maç listesini taşıyan yanıta kadar geçen milisaniyeler. D55 istemcisi yerelde simüle edildi. İki ölçüm arasında arşive sekiz kayıt eklendi. Tek örnekle servis hızı veya sezon geneli güvenilirliği çıkarılamaz.

| Lig | Eski ilk | Yeni ilk | Yeni önbellek | Yeni yanıtta maç |
|---|---:|---:|---:|---:|
| Süper Lig |9431|2202|216|1|
| LaLiga |8436|1742|128|1|
| Serie A |8375|1374|124|0|
| Ligue 1 |8386|1284|135|0|
| Bundesliga |8395|1308|123|0|
| Premier League |8343|1273|143|0|

36 HTTP yanıtı alındı. 12 hazırlık (202), 24 başarı (200), 0 istek hatası. 24 listenin tamamı kısmi ve yedek işaretliydi. İki turda da yinelenen veya biçimi bozuk satır yok. Canlı maç olmadığından gol gecikmesi ölçülemedi. Boş liglerde maç olmadığını bu veriden doğrulayamıyoruz. İlk turda eksik Athletic Club – Betis, ikinci turda 2–1 olarak geldi. Diğer altı yeni maç 36 saatlik ekran penceresinin dışında.

## Doğruluk ve gecikme
docs/verified içindeki 46 kayıt 38 benzersiz maça karşılık geliyor. Üretim archive_results ile lig, zaman, ev sahibi, deplasman ve skor karşılaştırması 38/38 eşleşti. 22 Aralık tarihli üç dosyadaki 12 maç ayrıca dış kaynaklardan denetlendi, 12/12 doğru. Bu kontroller veri kapsamının tam olduğunu göstermez. Sekiz eksik kayıt 14.24 TSİ'de eklendi. Başlama saatinden eklenme anına 15 saat 24 dakika ile 47 saat 54 dakika geçti. Bitiş düdüğü zamanları kaydedilmedi.

## Tekrar ölçme
node scripts/live-audit.mjs --legacy ile eski bekleme, 76 saniye sonra node scripts/live-audit.mjs ile yeni bekleme ölçülür. Hemen tekrarlamak önbellek süresini verir. Sağlayıcıya erişim anahtarı gerekmez. Tarayıcı testi node e2e/d55_live_web.mjs ile çalışır.

PitchAPI simülasyonunda lig başına 75 saniyede bir talep varken maçsız günde 1.152 yerine 96 fikstür çağrısı yapıldı. Altı ligde teorik 6.912 yerine 576. Katalog, canlı detay ve diğer sağlayıcı çağrıları hariç. Maç başlayınca bekleme biter. Bu senaryo üretim kotası ölçümü değildir.
