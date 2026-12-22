import { hasResultSuggestion } from './BackupInfo';
import { router } from 'expo-router';
import { memo } from 'react';
import { AccessibilityInfo, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useFollows } from '@/hooks/useFollows';
import { useSpoiler } from '@/hooks/useSpoiler';
import { clockTime } from '@/lib/days';
import { spoilerLiveLabel, spoilerStatusSpeech } from '@/lib/spoiler';
import { isFinished, isLive, isOff, offLabel, statusSpeech, type Match } from '@/lib/types';
import { colors, hit, space } from '@/theme';
import { QuarterTable } from './nba/QuarterTable';
import { TeamLogo } from './TeamLogo';
import { Badge, LiveMinute, maxFontScale } from './ui';

const kickoffTime = (iso: string) =>
  new Date(iso).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });

/** Zil: maçı takip et → devre arası AI bildirimi (yalnız futbol, bitmemiş maç) */
function FollowBell({ on, teams, onToggle }: { on: boolean; teams: string; onToggle: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      // Hangi maç olduğu söylenir (Android/web'de tüm ziller aynı etiketi taşıyordu)
      accessibilityLabel={on ? `${teams} maçının takibini bırak` : `${teams} maçını takip et`}
      onPress={onToggle}
      style={styles.bell}
    >
      {/* Kapalı: soluk zil (çizgili simge yok); anlam accessibilityLabel ile verilir */}
      <Text style={[styles.bellIcon, !on && styles.bellOff]}>🔔</Text>
    </Pressable>
  );
}

/** Ekran okuyucu özeti: "Galatasaray 1, Fenerbahçe 0, 58. dakika" */
function rowLabel(m: Match, live: boolean, done: boolean, cachedLive = false, hidden = false): string {
  const sport = m.sport_type === 'nba' ? 'nba' : 'football';
  // Döngü 39 (test turu 31 P2): gizliyken dakika / uzatma söylenmez (beraberliği ele verir)
  const status = cachedLive
    ? 'önbellekteki son durum, güncel durum yükleniyor'
    : hidden
      ? spoilerStatusSpeech(m.status_short)
      : statusSpeech(m.status_short, m.elapsed_minute, sport);
  const scored = !hidden && (live || done || cachedLive) && m.home_score != null && m.away_score != null;
  const teams = scored
    ? `${m.home_team} ${m.home_score}, ${m.away_team} ${m.away_score}`
    : `${m.home_team} - ${m.away_team}${hidden ? ', skor gizli' : ''}`;
  const when = status || (m.status_short === 'TBD' ? 'saat belli değil' : `başlama ${kickoffTime(m.kickoff_at)}`);
  return `${teams}, ${when}`;
}

/**
 * showcase: F2 vitrin maçı (0025, son 7 gün) → tek AI rozeti "✦ AI açık" (tasarım tur 4 C-4)
 * cached: liste önbellekten (N3); Döngü 29 (test-raporu Döngü 21 bulgu 4): önbellekteki CANLI satır canlı rozeti/rengi
 * göstermez, durum sütununda "önbellek" yazar (ağ yanıtına kadar; skor son kayıttaki gibi, nötr renkte).
 */
function MatchRowBase({ match: m, showcase = false, cached = false, openAi = false, onBackup }: {
  match: Match; showcase?: boolean; cached?: boolean; openAi?: boolean; onBackup?: (id: number) => void;
}) {
  const cachedLive = cached && isLive(m.status_short);
  const live = isLive(m.status_short) && !cached;
  const done = isFinished(m.status_short);
  const off = isOff(m.status_short);
  // N5 (Döngü 38): skor gizliyken skor, kaybeden soluklaştırması, çeyrek tablosu ve ekran okuyucu skoru yok
  const spoiler = useSpoiler();
  // Döngü 39: 'pending' (ayar okunmadı) → skor da düğme de yok; durum metinleri gizli moddaki gibi sızıntısız
  const sp = spoiler.state(m);
  const hidden = sp !== 'show';
  const homeWin = !hidden && done && (m.home_score ?? 0) > (m.away_score ?? 0);
  const awayWin = !hidden && done && (m.away_score ?? 0) > (m.home_score ?? 0);
  const nba = m.sport_type === 'nba';
  const backup = m.backup_source === 'balldontlie' ? 'BALLDONTLIE'
    : m.backup_source === 'centre' ? 'Maç merkezi'
    : m.backup_source === 'verified' ? 'Doğrulanmış sonuç'
    : m.backup_source === 'football-data' ? 'Football data provided by the Football-Data.org API'
    : m.backup_source === 'openliga' ? 'OpenLigaDB · ODbL 1.0' : m.backup_source ? 'OpenFootball' : null;
  const bell = !backup && !nba && !done && !off;
  const directAi = openAi && !backup && done && !hidden && m.analysis_status === 'completed';
  const suggestion = hasResultSuggestion(m, !hidden);
  const aiOpen = !backup && showcase && done;
  const teams = `${m.home_team} - ${m.away_team}`;
  // iOS VoiceOver satırı tek öğe yapar; içteki zile odaklanılamaz. Takip, satırın erişilebilirlik
  // eylemi olarak da sunulur (Döngü 4, bulgu 5).
  const { followed, toggle } = useFollows();
  const on = followed.has(m.fixture_id);
  // Eylem sonrası sesli geri bildirim (Döngü 5, bulgu 7); hata FollowErrorNotice ile gösterilir
  const toggleFollow = () => {
    const wasOn = on;
    toggle(m.fixture_id)
      .then(() => AccessibilityInfo.announceForAccessibility(wasOn ? 'Takip bırakıldı' : 'Maç takip ediliyor'))
      .catch(() => {});
  };

  return (
    <Pressable
      // Web'de rol verilmez: içteki zil butonu iç içe <button> olurdu (geçersiz HTML)
      accessibilityRole={Platform.OS === 'web' && (!backup || hidden) ? undefined : 'button'}
      // Takip durumu satır etiketinde de söylenir (Döngü 5, bulgu 7)
      accessibilityLabel={`${backup ? backup + ', gecikmeli, ' : ''}${rowLabel(m, live, done, cachedLive, hidden)}${bell && on ? ', takip ediliyor' : ''}${suggestion ? ', AI önerisi, Pro' : ''}${aiOpen ? ', AI analizi herkese açık' : ''}`}
      accessibilityHint={suggestion
        ? 'Son skora dayalı AI önerisi için Pro seçeneğini ve veri kaynağını gösterir'
        : backup ? 'Yedek veri kaynağını ve alınma saatini gösterir' : 'Maç ayrıntılarını açar'}
      accessibilityActions={bell ? [{ name: 'toggleFollow', label: on ? 'Takibi bırak' : 'Takip et' }] : undefined}
      onAccessibilityAction={
        bell
          ? (e) => {
              if (e.nativeEvent.actionName === 'toggleFollow') toggleFollow();
            }
          : undefined
      }
      onPress={() => backup ? onBackup?.(m.fixture_id) : router.push({ pathname: '/match/[id]', params: { id: String(m.fixture_id), ...(directAi ? { tab: 'ai' } : {}) } })}
      style={({ pressed }) => [styles.row, live && styles.rowLive, pressed && { backgroundColor: colors.surfaceAlt }]}
    >
        <View style={[styles.status, nba && styles.statusNba]}>
          {cachedLive ? (
            <Text style={styles.statusTbd} numberOfLines={1} adjustsFontSizeToFit>
              önbellek
            </Text>
          ) : live ? (
            <LiveMinute
              minute={m.elapsed_minute}
              status={m.status_short}
              label={hidden ? spoilerLiveLabel(m.status_short, nba ? 'nba' : 'football', m.status_detail) : nba ? m.status_detail : undefined}
            />
          ) : done ? (
            // Döngü 40 (test turu 32 P3): bitişte gizli / okunuyor / açık hep "MS" (AET / PEN yazılmıyor zaten) → titreme yok
            <Text style={styles.statusText}>MS</Text>
          ) : off ? (
            <Text style={[styles.statusText, styles.statusOff]} numberOfLines={1} adjustsFontSizeToFit>
              {offLabel(m.status_short, 'short')}
            </Text>
          ) : m.status_short === 'TBD' ? (
            <Text style={styles.statusTbd} numberOfLines={1}>Belirsiz</Text>
          ) : (
            <Text style={[styles.statusText, styles.statusKickoff]}>{kickoffTime(m.kickoff_at)}</Text>
          )}
        </View>

        <View style={styles.teams}>
          <View style={styles.teamLine}>
            <TeamLogo uri={m.home_logo} name={m.home_team} size={18} />
            {/* Skor sütunu satırlarla hizalı kalsın diye tek satır; büyük yazıda en fazla ×1,2 (×1,24'te sığıyor) */}
            <Text style={[styles.team, awayWin && styles.loser]} numberOfLines={1} {...maxFontScale(1.2)}>
              {m.home_team}
            </Text>
          </View>
          <View style={styles.teamLine}>
            <TeamLogo uri={m.away_logo} name={m.away_team} size={18} />
            <Text style={[styles.team, homeWin && styles.loser]} numberOfLines={1} {...maxFontScale(1.2)}>
              {m.away_team}
            </Text>
          </View>
          {backup && (
            <View style={styles.backup}>
              <Text style={styles.credit}>Gecikmeli ⓘ</Text>
              {m.backup_source === 'openliga' && (
                <Text
                  accessibilityRole="link"
                  accessibilityLabel="OpenLigaDB ODbL 1.0 lisansı"
                  style={[styles.credit, styles.license]}
                  onPress={event => {
                    event.stopPropagation();
                    void Linking.openURL('https://opendatacommons.org/licenses/odbl/1-0/').catch(() => onBackup?.(m.fixture_id));
                  }}
                >OpenLigaDB · ODbL</Text>
              )}
              {m.backup_source === 'football-data' && <Text style={styles.credit}>{backup}</Text>}
            </View>
          )}
          {nba && (live || done) && !hidden ? <QuarterTable match={m} compact /> : null}
          {/* Veri tazeliği: ücretsiz planda canlı skor ~30 dk'da bir güncellenir; gecikme gizlenmez */}
          {live && m.updated_at ? <Text style={styles.fresh}>Son güncelleme {clockTime(m.updated_at)}</Text> : null}
          {suggestion ? (
            <View style={{ marginTop: 4 }}>
              <Badge label="AI önerisi · Pro" color={colors.pro} />
            </View>
          ) : backup ? null : aiOpen ? (
            // "AI Analiz Hazır"ın yerini alır: satırda en fazla bir AI rozeti
            <View style={{ marginTop: 4 }}>
              <Badge label="✦ AI açık" color={colors.pro} />
            </View>
          ) : done && m.analysis_status === 'completed' ? (
            <View style={{ marginTop: 4 }}>
              <Badge label="✦ AI Analiz Hazır" color={colors.pro} />
            </View>
          ) : done && m.analysis_status === 'generating' ? (
            <View style={{ marginTop: 4 }}>
              <Badge label="AI analiz hazırlanıyor…" color={colors.textMuted} />
            </View>
          ) : live && m.halftime_status === 'completed' ? (
            <View style={{ marginTop: 4 }}>
              <Badge label="✦ Devre Arası AI Hazır" color={colors.pro} />
            </View>
          ) : !done && m.preview_status === 'completed' ? (
            <View style={{ marginTop: 4 }}>
              <Badge label="✦ Maç Önü AI Hazır" color={colors.pro} />
            </View>
          ) : null}
        </View>

        {/* T18-3/T18-4 (Döngü 39): tek satır simge düğmesi (44×44; x1.3'te takım adlarını kesmez); zilsiz (biten) satırda
            zil yerine boşluk → düğme canlı ve biten satırda aynı sütunda */}
        {sp === 'pending' ? (
          <View testID={`spoiler-pending-${m.fixture_id}`} style={styles.scores} />
        ) : hidden ? (
          <Pressable
            testID={`spoiler-row-${m.fixture_id}`}
            accessibilityRole="button"
            accessibilityLabel={`Skoru göster: ${m.home_team} - ${m.away_team}`}
            onPress={() => spoiler.reveal(m.fixture_id)}
            // Döngü 40: görünür genişlik skor sütunu kadar (28; takım adı skor görünürkenki kadar yer bulur), dokunma 44
            hitSlop={{ left: 8, right: 8 }}
            style={({ pressed }) => [styles.reveal, pressed && { opacity: 0.6 }]}
          >
            {/* U+FE0F: emoji sunumu (yoksa bazı yazı tiplerinde koyu düz glif → koyu zeminde görünmüyordu) */}
            <Text style={styles.revealIcon} {...maxFontScale(1)}>
              {'👁\uFE0F'}
            </Text>
          </Pressable>
        ) : (
        <View style={styles.scores}>
          <Text style={[styles.score, live && styles.scoreLive, awayWin && styles.loser, m.home_score == null && styles.scoreNone]}>
            {m.home_score ?? '–'}
          </Text>
          <Text style={[styles.score, live && styles.scoreLive, homeWin && styles.loser, m.away_score == null && styles.scoreNone]}>
            {m.away_score ?? '–'}
          </Text>
        </View>
        )}
        {bell ? <FollowBell on={on} teams={teams} onToggle={toggleFollow} /> : sp === 'hidden' ? <View style={styles.bellSpacer} /> : null}
    </Pressable>
  );
}

export const MatchRow = memo(MatchRowBase);

const styles = StyleSheet.create({
  reveal: { width: 28, height: hit, alignItems: 'center', justifyContent: 'center', borderRadius: 8, borderWidth: 1, borderColor: colors.borderStrong },
  revealIcon: { color: colors.text, fontSize: 16, lineHeight: 20 },
  bellSpacer: { width: hit, marginRight: -space(2) },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 64,
    paddingVertical: space(3),
    paddingHorizontal: space(4),
    gap: space(3),
    backgroundColor: colors.surface,
  },
  // Canlı satır: sol 3 px yeşil şerit (içerik hizası korunur)
  rowLive: { borderLeftWidth: 3, borderLeftColor: colors.live, paddingLeft: space(4) - 3 },
  status: { width: 48, alignItems: 'flex-start' },
  statusNba: { width: 76 },
  statusText: { color: colors.textMuted, fontSize: 13, fontWeight: '600', fontVariant: ['tabular-nums'] },
  backup: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 6 },
  credit: { color: colors.textMuted, fontSize: 11, lineHeight: 16 },
  license: { textDecorationLine: 'underline' },
  statusKickoff: { color: colors.text },
  statusTbd: { color: colors.textMuted, fontSize: 12, fontWeight: '500' },
  statusOff: { color: colors.warning, fontSize: 12, fontWeight: '700' },
  teams: { flex: 1, gap: 4 },
  teamLine: { flexDirection: 'row', alignItems: 'center', gap: space(2) },
  team: { flexShrink: 1, color: colors.text, fontSize: 15, fontWeight: '600' },
  loser: { color: colors.textMuted, fontWeight: '500' },
  scores: { alignItems: 'flex-end', gap: 4, minWidth: 28 },
  fresh: { color: colors.textDim, fontSize: 11, fontVariant: ['tabular-nums'] },
  // 44×44 dokunma alanı; satır sağ boşluğu zilin iç boşluğuyla dengelenir
  bell: { width: hit, height: hit, alignItems: 'center', justifyContent: 'center', marginVertical: -space(2), marginRight: -space(2) },
  bellIcon: { fontSize: 18 },
  bellOff: { opacity: 0.4 },
  score: { color: colors.text, fontSize: 15, fontWeight: '800', fontVariant: ['tabular-nums'] },
  scoreLive: { color: colors.live, fontSize: 16, fontWeight: '900' },
  scoreNone: { color: colors.textDim },
});
