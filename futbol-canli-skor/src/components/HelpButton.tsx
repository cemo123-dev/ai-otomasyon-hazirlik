import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { colors } from '@/theme';

const faq = [
  ['Skorlar neden gecikebilir?',
    'Veri kaynağı geç güncellenirse veya bağlantın kesilirse son değişiklikleri hemen göremeyebilirsin. Şeritteki saat son veri kontrolünü gösterir. Golün atıldığı zamanı göstermez.'],
  ['Yedek liste neyi gösterir?',
    'Yedek kaynak yalnızca maç listesini gösterir. “Gecikmeli” etiketli maçlarda ayrıntılar, takip ve bildirimler kullanılamaz. Saat belli değilse “Belirsiz” yazar.'],
  ['Bildirim gelmiyorsa ne yapabilirim?',
    'Maçı takip ettiğini ve Ayarlar’da istediğin bildirim türünün açık olduğunu kontrol et. Sessiz saatleri ve telefonunun bildirim izinlerini de gözden geçir.'],
  ['Takiplerimi yeni telefona nasıl taşırım?',
    'Eski telefonunda Ayarlar’daki “Takiplerini yeni telefona taşı” bölümünde taşıma kodu oluştur. Yeni telefonunda aynı bölüme kodu gir. Takiplerin ve bildirim ayarların kopyalanır. Pro aboneliği taşınmaz. Kodu kimseyle paylaşma.'],
  ['Hesabımı nasıl silerim?',
    'Ayarlar’da “Gizlilik ve hesap” bölümünden “Hesabımı sil” seçeneğine dokun. Onayladığında işlem geri alınamaz. Google Play aboneliğin varsa ayrıca Google Play üzerinden iptal et.'],
];

export function HelpButton({ banner = false }: { banner?: boolean }) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={banner ? 'Neden? Skor gecikmesi hakkında yardım' : 'Yardım ve SSS'}
        style={[styles.button, banner && { alignSelf: 'flex-end' }]}
        onPress={() => setOpen(true)}
      >
        <Text style={styles.link}>{banner ? 'Neden?' : 'Yardım ve SSS'}</Text>
      </Pressable>
      {open && (
        <Modal transparent visible onRequestClose={close}>
          <View style={styles.overlay}>
            <View accessibilityViewIsModal onAccessibilityEscape={close} style={styles.panel}>
              <View style={styles.row}>
                <Text accessibilityRole="header" style={styles.title}>Yardım ve SSS</Text>
                <Pressable accessibilityRole="button" accessibilityLabel="Yardımı kapat" onPress={close} style={styles.button}>
                  <Text style={styles.link}>Kapat</Text>
                </Pressable>
              </View>
              <ScrollView contentContainerStyle={styles.content}>
                {faq.map(([question, answer]) => (
                  <View key={question}>
                    <Text accessibilityRole="header" style={styles.question}>{question}</Text>
                    <Text style={styles.answer}>{answer}</Text>
                  </View>
                ))}
              </ScrollView>
            </View>
          </View>
        </Modal>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  button: { minHeight: 48, paddingHorizontal: 12, justifyContent: 'center', alignSelf: 'flex-start' },
  link: { color: colors.live, fontWeight: '700', textDecorationLine: 'underline' },
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', alignItems: 'center', justifyContent: 'center', padding: 16 },
  panel: { width: '100%', maxWidth: 540, maxHeight: '88%', backgroundColor: colors.bg, borderRadius: 16, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', paddingLeft: 18, borderBottomWidth: 1, borderColor: colors.border },
  title: { flex: 1, color: colors.text, fontSize: 20, fontWeight: '700' },
  content: { padding: 18, gap: 20 },
  question: { color: colors.text, fontSize: 16, fontWeight: '700', marginBottom: 6 },
  answer: { color: colors.textDim, fontSize: 15, lineHeight: 22 },
});
