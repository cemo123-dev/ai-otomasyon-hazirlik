import { router } from 'expo-router';
import { memo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Card, CardTitle, maxFontScale } from '@/components/ui';
import { useNow } from '@/hooks/useFreshness';
import { useSpoiler } from '@/hooks/useSpoiler';
import type { TeamWeekCardState } from '@/hooks/useTeamWeek';
import {
  type TeamWeekItem,
  teamWeekGoalsText,
  teamWeekNextLabel,
  teamWeekRecordText,
  teamWeekResultWord,
  teamWeekSummaryLabel,
} from '@/lib/teamWeek';
import { colors, font, hit, radius, space } from '@/theme';

/**
 * F15 "Takımının haftası" uygulama içi kart (Döngü 36; push YOK). Son 7 gün: maçlar (G/B/M rozeti, skor), özet satırı,
 * sıradaki maç. Biten maçı yoksa çizilmez; veri bayatsa nötr not (yarım özet yok). Satırlar maç ekranını açar.
 * Döngü 37 (tasarım tur 16 T16-3): varsayılan TEK SATIR daraltılmış özet (takım · "1G 1B 1M" · ▾) — x1.3'te ilk canlı
 * maçı ekran dışına itmesin; dokununca genişler. Açık/kapalı durum oturum içinde korunur (modül değişkeni; kalıcı değil).
 * useNow kartın içinde: liste başlığı her dakika yeniden çizilmez (test turu 29 P3).
 * N5 (Döngü 38): skor gizle açıkken G/B/M, skor, gol özeti ve kayıt gizli; satır yanındaki "Skoru göster" o maçı açar.
 * Başlık/özet, gizli maç kaldıkça "Sonuçlar gizli" (kayıt tek maçtan bile sonuç sızdırır). Sıradaki maç her zaman görünür.
 * Döngü 39 (T18-6): satır başına düğme yerine tek "Tümünü göster" (satırlar ve takım adı x1.3'te kırpılmaz); başlıkta
 * kayıt yerine 🙈 (a11y: "Sonuçlar gizli"). Ayar okunmadıysa ('pending') düğme yok, sonuçlar gizli.
 */
const FS = 1.3;
const RESULT_COLOR: Record<TeamWeekItem['result'], string> = { G: colors.live, B: colors.textMuted, M: colors.danger };
const asSpoiler = (i: TeamWeekItem) => ({ fixture_id: i.fixture_id, status_short: 'FT', home_score: i.gf, away_score: i.ga });

let expandedThisSession = false;

function TeamWeekCardImpl({ state }: { state: TeamWeekCardState }) {
  const [open, setOpen] = useState(expandedThisSession);
  const spoiler = useSpoiler();
  if (state.kind === 'hidden') return null;
  if (state.kind === 'stale') {
    // T16-2: takım adı başlıkta, kicker kısa
    return (
      <Card style={styles.card}>
        <View testID="team-week-stale" accessible accessibilityLabel={`${state.team.team_name}, takımının haftası: son maç sonuçları henüz güncellenmedi. Haftalık özet veri gelince görünür.`}>
          <CardTitle kicker="TAKIMININ HAFTASI" title={state.team.team_name} />
          <Text style={styles.staleText} {...maxFontScale(FS)}>
            Son maç sonuçları henüz güncellenmedi. Haftalık özet veri gelince görünür.
          </Text>
        </View>
      </Card>
    );
  }
  const { week } = state.view;
  const anyHidden = week.items.some((i) => spoiler.state(asSpoiler(i)) !== 'show');
  const toggle = () => {
    expandedThisSession = !open;
    setOpen(!open);
  };
  return (
    <Card style={[styles.card, !open && styles.cardCompact]}>
      <View testID="team-week-card">
        <Pressable
          testID="team-week-toggle"
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          aria-expanded={open}
          accessibilityLabel={`${week.team}, takımının haftası. ${anyHidden ? 'Sonuçlar gizli.' : teamWeekSummaryLabel(week)}${state.partial ? ' Liste eksik olabilir.' : ''}`}
          accessibilityHint={open ? 'Özeti daraltır' : 'Maçları ve sıradaki maçı gösterir'}
          onPress={toggle}
          style={({ pressed }) => [styles.head, pressed && { opacity: 0.7 }]}
        >
          <Text style={styles.headTeam} numberOfLines={1} {...maxFontScale(FS)}>
            {week.team}
          </Text>
          <Text testID="team-week-record" style={anyHidden ? styles.headHidden : [styles.headRecord, font.mono]} {...maxFontScale(FS)}>
            {anyHidden ? '🙈' : teamWeekRecordText(week)}
          </Text>
          <Text style={styles.chevron} {...maxFontScale(FS)}>
            {open ? '▴' : '▾'}
          </Text>
        </Pressable>
        {open ? <TeamWeekBody state={state} /> : null}
      </View>
    </Card>
  );
}

function TeamWeekBody({ state }: { state: Extract<TeamWeekCardState, { kind: 'ok' }> }) {
  const nowMs = useNow();
  const spoiler = useSpoiler();
  const { week, next } = state.view;
  const hiddenIds = week.items.filter((i) => spoiler.state(asSpoiler(i)) === 'hidden').map((i) => i.fixture_id);
  const anyHidden = week.items.some((i) => spoiler.state(asSpoiler(i)) !== 'show');
  return (
    <View testID="team-week-body">
      <Text testID="team-week-summary" style={styles.summary} {...maxFontScale(FS)}>
        Son 7 gün · {anyHidden ? 'sonuçlar gizli' : teamWeekGoalsText(week)}
      </Text>
      {state.partial ? (
        <Text testID="team-week-partial" style={styles.partial} {...maxFontScale(FS)}>
          Liste eksik olabilir: çok sayıda takım takip ediyorsun.
        </Text>
      ) : null}
      <View style={styles.rows}>
        {week.items.map((i) => {
          const hidden = spoiler.state(asSpoiler(i)) !== 'show';
          const color = hidden ? colors.textMuted : RESULT_COLOR[i.result];
          return (
            <Pressable
              key={i.fixture_id}
              testID={`team-week-row-${i.fixture_id}`}
              accessibilityRole="button"
              accessibilityLabel={
                hidden
                  ? `${i.home ? `${week.team} - ${i.opponent}` : `${i.opponent} - ${week.team}`}, skor gizli, ayrıntı için dokun`
                  : `${teamWeekResultWord(i)}: ${i.home ? `${week.team} ${i.gf}-${i.ga} ${i.opponent}` : `${i.opponent} ${i.ga}-${i.gf} ${week.team}`}, ayrıntı için dokun`
              }
              onPress={() => router.push(`/match/${i.fixture_id}`)}
              style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.surfaceAlt }]}
            >
              <View style={[styles.badge, { borderColor: color }]}>
                <Text style={[styles.badgeText, { color }]} {...maxFontScale(FS)}>
                  {hidden ? '?' : i.result}
                </Text>
              </View>
              <Text style={styles.opp} {...maxFontScale(FS)}>
                {i.home ? 'vs ' : '@ '}
                {i.opponent}
              </Text>
              {/* T17-4 (Döngü 38): "(pen.)" rozetten ayrı küçük etiket — rozet sabit genişlik, rakip sütunu kaymaz */}
              {i.pen && !hidden ? (
                <Text testID={`team-week-pen-${i.fixture_id}`} style={styles.pen} {...maxFontScale(FS)}>
                  pen.
                </Text>
              ) : null}
              {hidden ? null : (
                <Text style={[styles.score, font.mono]} {...maxFontScale(FS)}>
                  {i.gf}-{i.ga}
                </Text>
              )}
            </Pressable>
          );
        })}
        {hiddenIds.length ? (
          <Pressable
            testID="spoiler-teamweek-all"
            accessibilityRole="button"
            accessibilityLabel={`${week.team}: son 7 günün skorlarını göster`}
            onPress={() => spoiler.revealMany(hiddenIds)}
            style={({ pressed }) => [styles.revealAll, pressed && { opacity: 0.6 }]}
          >
            <Text style={styles.revealText} {...maxFontScale(FS)}>
              Tümünü göster
            </Text>
          </Pressable>
        ) : null}
      </View>
      {next ? (
        <Pressable
          testID="team-week-next"
          accessibilityRole="button"
          accessibilityLabel={`Sıradaki maç: ${teamWeekNextLabel(next.kickoff_at, nowMs)}, ${next.home ? 'iç sahada' : 'deplasmanda'} ${next.opponent}, ayrıntı için dokun`}
          onPress={() => router.push(`/match/${next.fixture_id}`)}
          style={({ pressed }) => [styles.next, pressed && { backgroundColor: colors.surfaceAlt }]}
        >
          <Text style={styles.nextText} {...maxFontScale(FS)}>
            Sıradaki: {teamWeekNextLabel(next.kickoff_at, nowMs)} · {next.home ? 'vs ' : '@ '}
            {next.opponent}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export const TeamWeekCard = memo(TeamWeekCardImpl);

/** e2e / test: oturum durumunu sıfırlar */
export function resetTeamWeekSession() {
  expandedThisSession = false;
}

const styles = StyleSheet.create({
  card: { marginBottom: space(3) },
  cardCompact: { paddingVertical: 0 },
  head: { minHeight: hit, flexDirection: 'row', alignItems: 'center', gap: space(2) },
  headTeam: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '800' },
  headRecord: { color: colors.text, fontSize: 14, fontWeight: '800' },
  headHidden: { fontSize: 14 },
  chevron: { color: colors.textMuted, fontSize: 14, width: 16, textAlign: 'center' },
  staleText: { color: colors.textMuted, fontSize: 13, marginTop: space(1) },
  summary: { color: colors.text, fontSize: 14, fontWeight: '700', marginTop: space(1) },
  partial: { color: colors.textMuted, fontSize: 12, marginTop: space(1) },
  rows: { marginTop: space(2), gap: space(1) },
  revealAll: { minHeight: hit, justifyContent: 'center', alignSelf: 'flex-start', paddingHorizontal: space(1) },
  revealText: { color: colors.accent, fontSize: 13, fontWeight: '700' },
  row: { minHeight: hit, flexDirection: 'row', alignItems: 'center', gap: space(2), paddingHorizontal: space(1), borderRadius: radius.sm },
  badge: { width: 26, height: 26, borderRadius: radius.sm, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontSize: 12, fontWeight: '900' },
  opp: { flex: 1, color: colors.text, fontSize: 14 },
  pen: { color: colors.textMuted, fontSize: 11, fontWeight: '700' },
  score: { color: colors.text, fontSize: 15, fontWeight: '800' },
  next: { minHeight: hit, justifyContent: 'center', marginTop: space(2), paddingHorizontal: space(1), borderTopWidth: 1, borderTopColor: colors.border },
  nextText: { color: colors.textMuted, fontSize: 13 },
});
