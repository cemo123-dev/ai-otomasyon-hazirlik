# Döngü 47 – Bundesliga yedeği

20 Aralık 2026 kontrolünde [güncel hafta](https://api.openligadb.de/getmatchdata/bl1) anahtarsız 9 maç döndürdü. 83273 için devre 1-0, final 2-0 idi. 83280 için 18.30 UTC aynı gün 21.30 TSİ (UTC+3). Başlangıç UTC saklanır, seçim TSİ gününe göre dün, bugün ve yarınla sınırlıdır. [API örnekleri](https://github.com/OpenLigaDB/OpenLigaDB-Samples) · [Swagger](https://api.openligadb.de/)

## Etkinleştirme

1. Önce aşağıdaki atıf ve erişim koşullarını kontrol edin. Bu çalışma üretim ayarını değiştirmedi.
2. Hedef Supabase projesinde Edge Functions → Secrets bölümünde OPENLIGA_ENABLED değerini tam olarak 1 yapın. Kapatmak için kaldırın veya 0 yapın. OpenLigaDB anahtarı gerekmez.
3. Bir sonraki başarılı claim_football_backup sonrasında işlev günlüklerinde [backup] feed counts dizisinin son sayısını kontrol edin. Bu sayı seçim öncesidir. Lig 78 için football_backup içindeki fixtures alanında backup_source değerinin openliga olması seçildiğini gösterir.

Normal akışa istek eklenmez. Etkin yedek çağrısı tek GET yapar, 5 saniyede zaman aşımına uğrar ve hemen tekrar denemez. Canlı skor üretilmez.

## Yayın öncesi

Görünür kaynak bildirimi örneği — Veriler [OpenLigaDB](https://www.openligadb.de/) tarafından [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) kapsamında sunulur. Ticari kullanım mümkündür. Lisans bildirimlerini koruyun. Kamuya sunulan türev veritabanlarında aynı lisansla paylaşım ve makinece okunabilir veritabanı veya değişikliklere erişim yükümlülüklerini değerlendirin. Logo hakları ayrıca kontrol edilmelidir. [Sağlayıcının lisans açıklaması](https://www.openligadb.de/lizenz)

[Kullanım koşulları](https://www.openligadb.de/nutzungsbedingungen) uyarınca lig başına tüm istemciler toplamında maç sırasında en sık 30–60 saniyede bir, diğer zamanlarda genellikle günde birkaç sorgu planlayın. Önbellek, zaman kaydırma, getlastchangedate ile değişiklik kontrolü, iletişim bilgili User-Agent ve 429/5xx için üstel bekleme beklentilerini etkinleştirmeden önce doğrulayın. Mevcut tek GET bağdaştırıcısı bunların tamamını sağlamaz.
