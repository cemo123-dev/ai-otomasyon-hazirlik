import { router } from 'expo-router';
import { Alert, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { Match } from '@/lib/types';
import { colors } from '@/theme';
import { useSpoiler } from '@/hooks/useSpoiler';
import { ResultReview } from './analysis/ResultReview';

const credits = {
  centre: 'Skor+ Maç Merkezi · PitchAPI, SportScore, OpenLigaDB ve doğrulanmış sonuçlar',
  verified: 'Birden fazla kaynaktan doğrulanmış maç sonucu',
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

export function hasResultSuggestion(m: Match, visible: boolean) {
  return visible && m.sport_type === 'football' && m.status_short === 'FT' &&
    m.home_score != null && m.away_score != null &&
    (m.backup_source === 'verified' || m.backup_source === 'openliga');
}

export function BackupInfo({ match, onClose, onReady }: { match: Match; onClose: () => void; onReady?: () => void }) {
  const spoiler = useSpoiler();
  const visible = spoiler.state(match) === 'show';
  const suggestion = hasResultSuggestion(match, visible);
  const result = suggestion || (visible && match.backup_source === 'centre' &&
    match.sport_type === 'football' && match.status_short === 'FT');
  return (
    <Modal transparent onRequestClose={onClose}>
      <View style={styles.overlay} accessibilityViewIsModal onAccessibilityEscape={onClose}>
        <View style={styles.panel}>
          <ScrollView contentContainerStyle={styles.content}>
            <Text accessibilityRole="header" style={styles.title}>Yedek maç bilgisi</Text>
            <Text style={styles.teams}>{match.home_team} – {match.away_team}</Text>
            {suggestion && <Text accessibilityRole="header" style={styles.body}>Sonraki maç için AI önerisi · Pro</Text>}
            {result && <ResultReview key={[match.fixture_id,match.home_score,match.away_score].join(':')} match={match}
              onPro={() => { onClose(); router.push('/paywall'); }} />}
            <Text style={styles.body}>Kaynak: {match.backup_source ? credits[match.backup_source] : 'Bilinmiyor'}</Text>
            {(match.backup_source === 'openliga' || match.backup_source === 'centre') && (
              <View>
                <Text style={styles.body}>OpenLigaDB bu maçın verilerini ODbL 1.0 lisansı kapsamında sunar.</Text>
                <SourceLink label="OpenLigaDB web sitesi" url="https://www.openligadb.de/" />
                <SourceLink label="ODbL 1.0 lisans metni" url="https://opendatacommons.org/licenses/odbl/1-0/" />
              </View>
            )}
            <Text style={styles.body}>Verinin alınma zamanı: {fetchTime(match.updated_at)}{'\n'}Bu saat skorun değiştiği zamanı göstermez.</Text>
            <Text style={styles.body}>Bu maçta takip ve bildirimler kapalı. Ayrıntılı raporu ve Pro asistanı bulunan maçlar arşivde “AI hazır” filtresinde.</Text>
          </ScrollView>
          <Pressable accessibilityRole="button" style={styles.button} onPress={() => {
            onClose();
            if (onReady) onReady();
            else router.push({ pathname: '/archive', params: { sport: match.sport_type, ai: '1' } });
          }}>
            <Text style={styles.close}>AI analizi hazır maçları aç</Text>
          </Pressable>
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
