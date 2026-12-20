import { Alert, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { Match } from '@/lib/types';
import { colors } from '@/theme';

const credits = {
  balldontlie: 'BALLDONTLIE',
  'football-data': 'Football data provided by the Football-Data.org API',
  openliga: 'OpenLigaDB · ODbL 1.0',
  openfootball: 'OpenFootball',
};

function fetchTime(value: Match['updated_at']) {
  const date = value ? new Date(value) : null;
  if (!date || !Number.isFinite(date.getTime())) return 'Bilinmiyor';
  return date.toLocaleString('tr-TR', {
    timeZone: 'Europe/Istanbul', day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: false,
  }) + ' TSİ';
}

function SourceLink({ label, url }: { label: string; url: string }) {
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={label}
      accessibilityHint="Tarayıcıda açılır."
      style={styles.linkTarget}
      onPress={() => Linking.openURL(url).catch(() => Alert.alert('Bağlantı açılamadı', url))}
    >
      <Text style={styles.link}>{label}</Text>
    </Pressable>
  );
}

export function BackupInfo({ match, onClose }: { match: Match; onClose: () => void }) {
  return (
    <Modal transparent onRequestClose={onClose}>
      <View style={styles.overlay} accessibilityViewIsModal onAccessibilityEscape={onClose}>
        <View style={styles.panel}>
          <ScrollView contentContainerStyle={styles.content}>
            <Text accessibilityRole="header" style={styles.title}>Yedek maç bilgisi</Text>
            <Text style={styles.teams}>{match.home_team} – {match.away_team}</Text>
            <Text style={styles.body}>Kaynak: {match.backup_source ? credits[match.backup_source] : 'Bilinmiyor'}</Text>
            {match.backup_source === 'openliga' && (
              <View>
                <Text style={styles.body}>OpenLigaDB bu maçın verilerini ODbL 1.0 lisansı kapsamında sunar.</Text>
                <SourceLink label="OpenLigaDB web sitesi" url="https://www.openligadb.de/" />
                <SourceLink label="ODbL 1.0 lisans metni" url="https://opendatacommons.org/licenses/odbl/1-0/" />
              </View>
            )}
            <Text style={styles.body}>Verinin alınma zamanı: {fetchTime(match.updated_at)}{'\n'}Bu saat skorun değiştiği zamanı göstermez.</Text>
            <Text style={styles.body}>Bu maç için bildirimler, takip ve yapay zekâ analizi kullanılamaz.</Text>
          </ScrollView>
          <Pressable accessibilityRole="button" onPress={onClose} style={styles.button}>
            <Text style={styles.close}>Kapat</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', alignItems: 'center', justifyContent: 'center', padding: 16 },
  panel: { width: '100%', maxWidth: 540, maxHeight: '88%', backgroundColor: colors.bg, borderRadius: 16 },
  content: { padding: 18, gap: 12 },
  title: { color: colors.text, fontSize: 20, fontWeight: '700' },
  teams: { color: colors.text, fontSize: 16, fontWeight: '700' },
  body: { color: colors.textDim, fontSize: 15, lineHeight: 22 },
  linkTarget: { minHeight: 48, justifyContent: 'center' },
  link: { color: colors.text, fontSize: 16, textDecorationLine: 'underline' },
  button: { minHeight: 48, justifyContent: 'center', alignItems: 'center', borderTopWidth: 1, borderColor: colors.border },
  close: { color: colors.live, fontWeight: '700' },
});
