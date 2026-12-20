# Skor+ | D42 UX ve test öncelikleri

Yapan / zaman TSİ — Codex · 20.12.2026 10:03 TSİ

Kaynak kod incelemesi. Kabul testleri henüz çalıştırılmadı. Play yayını ve Pro beklenmeden, API-Football kesildiğinde de mevcut yerel verilerle denenebilir.

## 1. İlk açılışta takım seçimine dönüş yolu ver

`welcome.tsx` takımları üç günlük maçlardan çıkarıyor. Liste boşken kullanıcı “Atla” ile tek seferlik seçimi kaçırabiliyor. Hata ve boş durumda “Sonra seç” sun. Ana ekranda “Takım seç” ile aynı ekranı yeniden aç.

- **Risk** Her açılışta kullanıcıyı sıkıştırmak. Bağlantıyı kapatılabilir yap ve ilk takipten sonra kaldır.
- **Kabul testi** İlk isteği zaman aşımına uğrat. “Sonra seç” ile çıkıp uygulamayı yeniden aç. Seçim ekranı kendiliğinden açılmamalı. Veri dönünce bağlantıdan takım seçilebilmeli ve takip yeniden başlatmada korunmalı.

## 2. Aramayı silmeden filtreyi genişlet

`index.tsx` aramada gün ve filtreyi gizliyor. Gecikme yüzünden henüz “Canlı” görünmeyen maç için sonuç çıkmayınca “Aramayı temizle” sunuluyor. Aynı günün tüm kayıtlarında eşleşme varsa “Tümü’nde göster (1)” eylemini gerçek sayıyla göster.

- **Risk** Kullanıcı önceki filtresini kaybedebilir. Genişletmeyi arama süresiyle sınırla.
- **Kabul testi** Gecikmeli listede Beşiktaş maçı başlamamış görünsün. “Canlı” içinde “besiktas” ara. Tek dokunuşla sorgu, tarih ve gecikme etiketi korunarak maç görünmeli. Aramayı kapatınca “Canlı” geri gelmeli. Eşleşme yoksa eylem çıkmamalı.

## 3. Takip ekranında bir sonraki maçı göster

`index.tsx` seçili gün boşsa “Takip ettiğin maç yok” diyor. Takip edilen takım varsa eldeki gelecek maçlardan en yakınını tarih ve saatle göster. Dokununca ilgili güne geç. Kayıt yoksa “Bu gün için listede maç görünmüyor” de.

- **Risk** Ertelenen maçın eski saati kesin sanılabilir. Son veri zamanını göster, gecikme uyarısını koru ve ertelenmiş kayıtları atla.
- **Kabul testi** Bugün boş, yarın takipli iki maçtan ilki ertelenmiş olsun. Ağ kapalıyken kayıtlı ikinci maç görünmeli ve doğru güne açılmalı. Yarın verisi de yoksa takip kaybolmuş izlenimi veya kesin saat verilmemeli.
