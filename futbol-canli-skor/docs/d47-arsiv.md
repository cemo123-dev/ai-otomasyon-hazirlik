# Döngü 47 — Yedek sonuç arşivi

1. Supabase SQL Editor'da 0032 sonrasında 0033_result_archive.sql dosyasını çalıştır. Mevcut yedeklerde bulunan geçerli FT sonuçları içeri alınır. Daha önce silinmiş günler bu işlemle geri gelmez.
2. Aşağıdaki sorguyu kontrol et. Ardından sync-nba ve sync-matches işlevlerini dağıt. İstemciyi güncelle.
3. OpenLigaDB için [erişim ve lisans notlarını](d47-openliga.md) incele. NBA için [BALLDONTLIE](https://nba.balldontlie.io/) erişim ve yayın koşullarını kontrol et. BALLDONTLIE_API_KEY yalnız Supabase Edge Functions Secrets bölümüne girilir.
4. Mevcut NBA tick işi beş dakikada bir çalışır. Anahtar varsa yedek akışı da çağırır. Sunucu dört dakika içinde ikinci çağrıyı engeller. Ana akışı kapatmak gerekirse önce yedekten kayıt geldiğini doğrula, sonra NBA_BACKUP_ONLY=1 kullan. Bu mod ana kaynağın detay ve box score senkronunu da durdurur.
5. Geri dönüş için NBA_BACKUP_ONLY=0 yapıp yedek anahtarını kaldır. OPENLIGA_ENABLED=0 ile futbolun bu kaynağını kapat. Arşiv kayıtları korunur. Önceki istemci doğrudan matches tablosunu okuyabilir.

```sql
select sport_type, coalesce(result->>'backup_source','primary') as provider,
       count(*), max(kickoff_at)
from public.archive_results group by 1,2;
```

Aynı lig ve TSİ gününde tek kaynak gösterilir. Ana arşive o günden tek sonuç bile geldiyse o grubun yedekleri gizlenir. Bu seçim mükerrer sonuçları önlerken kısmi günlerde eksik maçlara yol açabilir. NBA tek ligdir. Yedek canlı skor 12 dakika sonra listeden düşer.
