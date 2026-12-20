# Altı lig için canlı skor bütçesi

21 Aralık 2026. Kapsam PC maç merkezi, tek Node süreci ve tek çıkış IP’si. NBA, kupalar ve diğer uygulamaların trafiği bu hesaba dahil değil.

[SportScore](https://sportscore.com/developers/terms/) IP başına 24 saatte yaklaşık 10.000 istek bildiriyor. Bu bir hizmet garantisi değil. Uygulama son 24 saatte 8.000 çağrıdan sonra durur. Sayaç, yeniden başlatma ve geçici engeller için kullanıcı dizininde SkorPlus/live-quota.sqlite kullanır. Eski bellek sayacının geçmişi aktarılmadı. Başka süreçlerin aynı IP üzerinden yaptığı çağrılar ölçülemez.

Planlama varsayımı altı ligde 114 takım, 3 saatte bir lig başına 1 puan tablosu ve takım başına 1 maç listesi. 8 × (114 + 6) = 960 çağrı. 140 dakikalık pencerede ilk sorgu dahil maç başına en çok 113 sorgu (75 saniye aralık). Sayfa açıkken 76 saniyede yenilenir. Takım listesi yaklaşık 3 saatte yenilenir. Soğuk başlangıçta ilk sorgu yetişmezse yedek görünür. Sayfa istenmezse yeni sorgu yoktur.

| Senaryo | İstek | 8.000’den kalan |
|---|---:|---:|
| Arşivdeki en yüksek gün, 30 maç | 4.350 | 3.650 |
| Tam tur, 57 maç | 7.401 | 599 |
| 62 maç | 7.966 | 34 |
| 63 maç | 8.079 | −79 |

Bu sayı 6 ligin normal tek turu için stres tahminidir. Erteleme, kayan gün penceresi, tekrarlanan hatalar, sunucu yeniden başlatma ve farklı takım sayıları gerçek kullanımı değiştirir. Hatalı istekler de sayılır. Aynı maç birden çok kullanıcı tarafından açıldığında sunucu tek çağrı yapar.

Kota dolunca, 429, 403, sunucu hatası, eksik yanıt veya zaman aşımında aynı sayfa isteğinde yedek denenir. [OpenLigaDB](https://www.openligadb.de/nutzungsbedingungen) Bundesliga ve Premier League için devreye girebilir. Maç dışında seyrek sorgulanır. Resmi günlük kota taahhüdü yoktur. Gol olayı yoksa canlı 0-0 üretilmez. Altı ligde Supabase ve dört ligde doğrulanmış yerel sonuçlar da kullanılabilir. Bunlar ikinci bir canlı yayın garantisi sağlamaz. Aynı ligin aynı gününde takım adlarının farklı yazılması nedeniyle iki kaynak birleştirilmez. En fazla canlı maç, ardından en fazla sonuç içeren grup tercih edilir.

[API-Football](https://www.api-football.com/pricing) ücretsiz 100 istek/gün, [football-data.org](https://www.football-data.org/pricing) ücretsiz 10 istek/dakika ve gecikmeli skor. İkisi de maç merkezinin canlı bütçesine dahil edilmedi.

Yerel test için Node 26 ile `node --test scripts/live-*.test.mjs`, başlatmak için `node scripts/live-centre.mjs`. Supabase okuması projenin .env dosyasındaki mevcut herkese açık istemci bilgilerini kullanır. Sayaçlar üretim Supabase verisine yazılmaz.
