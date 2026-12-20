import { router } from 'expo-router';
import { useSpoiler } from '@/hooks/useSpoiler';
import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ReportAiButton } from '@/components/ai/ReportAi';
import { TeamLogo } from '@/components/TeamLogo';
import { maxFontScale } from '@/components/ui';
import type { NightRecapState } from '@/hooks/useNbaRecaps';
import type { Match, NbaRecap } from '@/lib/types';
import { colors, hit, radius, space } from '@/theme';

/** Tasarım tur 7: tüm metinler en çok x1.3 */
const FS = 1.3;
const ROWS_MAX = 2;
/** Tasarım tur 9 T9-1: skor zaten 20 pt; x1.15'te durur ki 360 px'te kısaltmalar ("COM") sığsın */
const SCORE_FS = 1.15;
/** T9-1: logo 24 (28 idi); x1.3'te kısaltmaya yer */
const LOGO = 24;

/** "Desert Vipers" → "VIP"; tek kelime → ilk 3 harf. NBA adları İngilizce: 'en' (tasarım tur 9 T9-2; 'tr' "VİP" yapar) */
export const abbr = (name: string) => {
  const words = name.trim().split(/\s+/);
  return (words[words.length - 1] ?? name).slice(0, 3).toLocaleUpperCase('en');
};

/** Tasarım tur 9: skor aralığı ("34-22'lik") satır sonunda bölünmesin → bölünmez kısa çizgi (U+2011) */
export const noBreakRanges = (s: string) => s.replace(/(\d)-(?=\d)/g, '$1\u2011');

const isOt = (m: Match) =>
  (m.period_scores?.home?.length ?? 0) > 4 || (m.period_scores?.away?.length ?? 0) > 4 || !!m.status_detail?.includes('(UZ)');

/** Sonuç cümlesi (özet metni değil): ekran okuyucu etiketi */
export function resultLabel(m: Match): string {
  const h = m.home_score ?? 0;
  const a = m.away_score ?? 0;
  if (h === a) return `${m.home_team} ${h}-${a} ${m.away_team}, ayrıntı için dokun`;
  const [w, l, ws, ls] = h > a ? [m.home_team, m.away_team, h, a] : [m.away_team, m.home_team, a, h];
  return `${w}, ${l} karşısında ${ws}-${ls} kazandı${isOt(m) ? ', uzatmada' : ''}, ayrıntı için dokun`;
}

/** F1 satır bileşeni: logo + kısaltma · skor · rakip; altında (varsa) tek özet; tüm satır maç ekranını açar */
export function NbaRecapCard({ match: m, recap }: { match: Match; recap?: NbaRecap | null }) {
  const h = m.home_score ?? 0;
  const a = m.away_score ?? 0;
  // N5 (Döngü 38): skor gizliyken skor, kazanan vurgusu ve AI özeti (skor içerir) yok; satır altında "Skoru göster"
  const spoiler = useSpoiler();
  // Döngü 39: 'pending' (ayar okunmadı) → gizli gibi çizilir ama "Skoru göster" yok (titreme olmasın)
  const sp = spoiler.state(m);
  const hidden = sp !== 'show';
  const homeWon = !hidden && h > a;
  const awayWon = !hidden && a > h;
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={hidden ? `${m.home_team} - ${m.away_team}, skor gizli, ayrıntı için dokun` : resultLabel(m)}
        onPress={() => router.push(`/match/${m.fixture_id}`)}
        style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.surfaceAlt }]}
      >
        <Text style={styles.meta} {...maxFontScale(FS)}>
          {/* Döngü 39 (test turu 31 P2): gizliyken "UZ" yazılmaz (uzatma = normal süre berabere) */}
          Dün gece · {isOt(m) && !hidden ? 'Final/UZ' : 'Final'}
        </Text>
        <View style={styles.scoreLine}>
          <View style={styles.team}>
            <TeamLogo uri={m.home_logo} name={m.home_team} size={LOGO} />
            <Text style={[styles.abbr, !homeWon && !hidden && styles.lost]} numberOfLines={1} {...maxFontScale(FS)}>
              {abbr(m.home_team)}
            </Text>
          </View>
          {hidden ? (
            <Text style={[styles.score, styles.lost]} {...maxFontScale(SCORE_FS)}>
              • – •
            </Text>
          ) : (
            <Text style={styles.score} {...maxFontScale(SCORE_FS)}>
              <Text style={homeWon ? null : styles.lost}>{h}</Text>
              <Text style={styles.lost}> – </Text>
              <Text style={awayWon ? null : styles.lost}>{a}</Text>
            </Text>
          )}
          <View style={[styles.team, styles.teamRight]}>
            <Text style={[styles.abbr, !awayWon && !hidden && styles.lost]} numberOfLines={1} {...maxFontScale(FS)}>
              {abbr(m.away_team)}
            </Text>
            <TeamLogo uri={m.away_logo} name={m.away_team} size={LOGO} />
          </View>
        </View>
        {recap?.recap && !hidden ? (
          <Text style={styles.recap} {...maxFontScale(FS)} numberOfLines={5}>
            {noBreakRanges(recap.recap)}
          </Text>
        ) : null}
      </Pressable>
      {sp === 'hidden' ? (
        <View style={styles.reportWrap}>
          <Pressable
            testID={`spoiler-recap-${m.fixture_id}`}
            accessibilityRole="button"
            accessibilityLabel={`${m.home_team} - ${m.away_team} skorunu göster`}
            onPress={() => spoiler.reveal(m.fixture_id)}
            style={({ pressed }) => [styles.revealLink, pressed && { opacity: 0.6 }]}
          >
            <Text style={styles.revealLinkText} {...maxFontScale(FS)}>
              Skoru göster
            </Text>
          </Pressable>
        </View>
      ) : null}
      {/* Döngü 16 bulgu 5: her AI özeti ayrı bildirilir (satır Pressable'ının DIŞINDA; iç içe düğme yok) */}
      {hidden ? null : recap?.source === 'gemini' ? (
        // Tasarım tur 9: sol kenar satır metniyle (row paddingHorizontal) hizalı
        <View style={styles.reportWrap}>
          <ReportAiButton fixtureId={m.fixture_id} surface="nba_digest" subject={`${m.home_team}–${m.away_team} özeti`} />
        </View>
      ) : null}
    </View>
  );
}

/**
 * Ana ekran "Gece ne oldu?" kartı (tasarım tur 7). hidden → hiçbir şey çizilmez (boşluk da yok). Maçlar bilinmeden kart
 * çizilmez (Döngü 16 bulgu 3: iskelet görünüp kaybolmasın); skor önce, özet sonra. memo: liste canlı güncellemesinde
 * yeniden çizilmez (bulgu 6).
 */
export const NightRecapCard = memo(function NightRecapCard({ state, onShowAll }: { state: NightRecapState; onShowAll: () => void }) {
  if (state.status === 'hidden') return null;

  const header = (ai: boolean) => (
    <View style={styles.head}>
      <Text style={styles.title} {...maxFontScale(FS)} numberOfLines={1} accessibilityRole="header">
        🌙 Gece ne oldu?
      </Text>
      {ai ? (
        <View style={styles.aiPill} accessible accessibilityLabel="Yapay zekâ özeti içerir">
          <Text style={styles.aiText} {...maxFontScale(FS)}>
            AI
          </Text>
        </View>
      ) : null}
    </View>
  );

  if (state.status === 'error') {
    return (
      <View style={styles.card}>
        {header(false)}
        <Text style={styles.errorText} {...maxFontScale(FS)}>
          Gece sonuçları alınamadı.
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Gece sonuçlarını yeniden yükle"
          onPress={state.retry}
          style={({ pressed }) => [styles.secondary, pressed && { opacity: 0.8 }]}
        >
          <Text style={styles.secondaryText} {...maxFontScale(FS)}>
            Yeniden dene
          </Text>
        </Pressable>
      </View>
    );
  }

  const shown = state.games.slice(0, ROWS_MAX);
  const more = state.games.length - shown.length;
  const aiShown = shown.filter((g) => state.recaps.get(g.fixture_id)?.source === 'gemini');
  return (
    <View style={styles.card} testID="night-recap-card">
      {header(aiShown.length > 0)}
      <View style={{ gap: space(2) }}>
        {shown.map((g) => (
          <NbaRecapCard key={g.fixture_id} match={g} recap={state.recaps.get(g.fixture_id) ?? null} />
        ))}
      </View>
      {/* Tasarım tur 8 T8-1: "+N maç daha" ayrı bağlantı değil; sayı tek "Tümünü gör (+N)" bağlantısında */}
      <View style={styles.foot}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={more > 0 ? `Tüm NBA maçlarını gör, ${more} maç daha` : 'Tüm NBA maçlarını gör'}
          onPress={onShowAll}
          hitSlop={{ top: 4, bottom: 4 }}
          style={styles.allLink}
        >
          <Text style={styles.allText} {...maxFontScale(FS)}>
            {more > 0 ? `Tümünü gör (+${more})` : 'Tümünü gör'}
          </Text>
        </Pressable>
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: space(4),
    gap: space(3),
    marginBottom: space(3),
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: space(2) },
  title: {
    flex: 1,
    color: colors.text,
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '800',
  },
  aiPill: {
    backgroundColor: colors.surfaceAlt,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.pill,
    paddingHorizontal: space(2),
    paddingVertical: 2,
  },
  aiText: {
    color: colors.textMuted,
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '700',
  },
  row: {
    minHeight: 64,
    borderRadius: radius.md,
    paddingVertical: space(2),
    paddingHorizontal: space(1),
    gap: space(1),
  },
  meta: { color: colors.textDim, fontSize: 12, lineHeight: 16 },
  scoreLine: { flexDirection: 'row', alignItems: 'center', gap: space(1) },
  team: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space(1),
    minWidth: 0,
  },
  teamRight: { justifyContent: 'flex-end' },
  // Tasarım tur 9 T9-1: kısaltma daralır (tek satır), skor asla daralmaz → x1.3'te "COM" skora binmez
  abbr: { color: colors.text, fontSize: 14, lineHeight: 20, fontWeight: '700', flexShrink: 1, minWidth: 0 },
  score: {
    flexShrink: 0,
    color: colors.text,
    fontSize: 20,
    lineHeight: 24,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  lost: { color: colors.textMuted },
  reportWrap: { paddingHorizontal: space(1) },
  recap: { color: colors.textMuted, fontSize: 14, lineHeight: 20 },
  revealLink: { minHeight: hit, justifyContent: 'center', alignSelf: 'flex-start' },
  revealLinkText: { color: colors.accent, fontSize: 14, fontWeight: '700' },
  errorText: { color: colors.textMuted, fontSize: 14, lineHeight: 20 },
  secondary: {
    minHeight: 48,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceAlt,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space(4),
    alignSelf: 'flex-start',
  },
  secondaryText: { color: colors.text, fontSize: 14, fontWeight: '700' },
  foot: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    columnGap: space(2),
  },
  allLink: {
    minHeight: hit,
    justifyContent: 'center',
    paddingHorizontal: space(1),
  },
  allText: {
    color: colors.accent,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '700',
  },
});
