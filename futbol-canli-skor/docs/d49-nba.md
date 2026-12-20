# D49 · NBA yedek skor erişimi

[Resmî NBA belgesine](https://nba.balldontlie.io/#account-tiers) göre [ücretsiz hesap](https://app.balldontlie.io/) açıp NBA Free planında kalın. Games dahil, dakikada 5 istek ücretsiz. Ödeme yöntemi isteyen ve iptal edilmezse ücretliye dönen 7 günlük GOAT denemesini başlatmayın.

## Yerel doğrulama planı

1. Yetkili kişi yalnızca izole test ortamında BALLDONTLIE_API_KEY tanımlasın. _shared/ballDontLie.ts anahtarı doğrudan Authorization başlığında gönderir. Başlığı kaydetmeyin.
2. Maçlı bir gün için GET /v1/games?per_page=100&dates[]=2025-06-22 isteğinde 200 ve dolu data bekleyin. 401 anahtar veya plan sorunu, 429 hız sınırıdır. Kod başarısız yanıtı da boş listeye çevirdiğinden tek başına empty erişimi kanıtlamaz.
3. Yerel Supabase’de güncel maç varken sync-nba tick çalıştırın. claim_nba_backup izin verirse syncNbaBackup için updated ve nba_backup içinde Türkiye gününe göre doğru takım ve skorları kontrol edin. Anahtarsız doğrudan syncNbaBackup çağrısı disabled döner.

## Anahtarsız seçenek

[ESPN skor akışı](https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=20250622) anahtarsız HTTP 200 döndürdü. 401766128 numaralı maçta Oklahoma City 103–91 Indiana. Geçmiş skor doğrulandı. Canlı güncellik ve kullanım izni doğrulanmadı. Mevcut yedek akışına bağlı değil.
