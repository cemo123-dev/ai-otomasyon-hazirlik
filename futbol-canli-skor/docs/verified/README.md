# Skor+ sonuç doğrulama

Döngü 51, 20 Aralık 2026. Bu akış maç bitişinden sonra eksik sonuçları tamamlar. Canlı dakika ve maç içi skor üretmez. Dosya adı kontrol gününü, kickoff değeri gerçek başlama zamanını belirtir.

## Doğrulama

- Yalnız erkek A takımlarının Süper Lig (203), LaLiga (140), Serie A (135) ve Ligue 1 (61) maçlarını incele. Kupa, rezerv ve genç takım maçlarını alma.
- Haber veya maç sayfasında ev sahibi, deplasman, gün, saat dilimi ve final skorunu kontrol et. En az iki ayrı kaynak kullan. Resmî lig, federasyon, kulüp veya yayıncıya öncelik ver. İki alan adı kontrolü tek başına doğrulama sağlamaz.
- Canlı, ertelenmiş, çelişkili veya henüz maç sonu kesinleşmemiş kayıtları atla. Saat tahmini yapma. Kaynak sayfalarından sadece maç bilgilerini kaydet. Özel erişim bağlantılarını, kullanıcı verisini, haber metinlerini ve görselleri saklama.
- Yeni bir JSON dizisine her maç için league, home, away, kickoff (saat dilimli ISO), score (ev, deplasman) ve sources (tam HTTPS adresleri) yaz. Aynı lig ve TSİ günü için önceki doğrulanmış maçları da aynen koru. Başka bir kaynakta veya ana tabloda kesinleşmiş sonuç varsa o grup otomatik değişmez.
- Uygulama maç listesi dün, bugün ve yarını gösterir. Daha önceki sonuçları arşivde ara. Arşivde aynı günün tamamı için ana kaynak önceliklidir.

## Çalıştırma

Proje klasöründe aşağıdaki örnekler yalnızca yerel kontrol ve SQL üretimi içindir. Betik kendi başına sunucuya bağlanmaz. İçerik doğrulandıktan ve üretim yazma yetkisi alındıktan sonra üretilen tek SQL ifadesini Supabase'de çalıştır. Kaynak bağlantıları cihazlara aktarılmaz. 0032 ile 0033 kurulu olmalıdır.

```powershell
node supabase/sql-tests/0051_verified.pglite.mjs
$files = (Get-ChildItem docs/verified/2026-12-20-*.json).FullName
node scripts/verified-results.mjs $files
```

İçe aktarma en fazla 14 günlük kayıtları kabul eder. Yukarıdaki örnek tarih daha sonra yalnızca test verisi olarak kullanılabilir. 0 satır dönüyorsa aynı sonuç zaten vardır veya bir koruma koşulu devreye girmiştir. Çakışan skorları elle incele. Yeniden yüklemek için kayıt silme.

```sql
select result->>'league_name' as league,
       (kickoff_at at time zone 'Europe/Istanbul')::date as day,
       count(*) as finals
from public.archive_results
where result->>'backup_source' = 'verified'
group by 1, 2 order by day desc;
```
