import { router } from 'expo-router';
import { memo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Card, CardTitle, maxFontScale } from '@/components/ui';
import { useNow } from '@/hooks/useFreshness';
import type { TeamWeekCardState } from '@/hooks/useTeamWeek';
import {
  type TeamWeekItem,
  teamWeekGoalsText,
  teamWeekNextLabel,
  teamWeekRecordText,
  teamWeekResultLabel,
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
 */
const FS = 1.3;
const RESULT_COLOR: Record<TeamWeekItem['result'], string> = { G: colors.live, B: colors.textMuted, M: colors.danger };

let expandedThisSession = false;

function TeamWeekCardImpl({ state }: { state: TeamWeekCardState }) {
  const [open, setOpen] = useState(expandedThisSession);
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
          accessibilityLabel={`${week.team}, takımının haftası. ${teamWeekSummaryLabel(week)}${state.partial ? ' Liste eksik olabilir.' : ''}`}
          accessibilityHint={open ? 'Özeti daraltır' : 'Maçları ve sıradaki maçı gösterir'}
          onPress={toggle}
          style={({ pressed }) => [styles.head, pressed && { opacity: 0.7 }]}
        >
          <Text style={styles.headTeam} numberOfLines={1} {...maxFontScale(FS)}>
            {week.team}
          </Text>
          <Text testID="team-week-record" style={[styles.headRecord, font.mono]} {...maxFontScale(FS)}>
            {teamWeekRecordText(week)}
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
  const { week, next } = state.view;
  return (
    <View testID="team-week-body">
      <Text testID="team-week-summary" style={styles.summary} {...maxFontScale(FS)}>
        Son 7 gün · {teamWeekGoalsText(week)}
      </Text>
      {state.partial ? (
        <Text testID="team-week-partial" style={styles.partial} {...maxFontScale(FS)}>
          Liste eksik olabilir: çok sayıda takım takip ediyorsun.
        </Text>
      ) : null}
      <View style={styles.rows}>
        {week.items.map((i) => (
          <Pressable
            key={i.fixture_id}
            testID={`team-week-row-${i.fixture_id}`}
            accessibilityRole="button"
            accessibilityLabel={`${teamWeekResultWord(i)}: ${i.home ? `${week.team} ${i.gf}-${i.ga} ${i.opponent}` : `${i.opponent} ${i.ga}-${i.gf} ${week.team}`}, ayrıntı için dokun`}
            onPress={() => router.push(`/match/${i.fixture_id}`)}
            style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.surfaceAlt }]}
          >
            <View style={[styles.badge, { borderColor: RESULT_COLOR[i.result] }]}>
              <Text style={[styles.badgeText, { color: RESULT_COLOR[i.result] }]} {...maxFontScale(FS)}>
                {teamWeekResultLabel(i)}
              </Text>
            </View>
            <Text style={styles.opp} {...maxFontScale(FS)}>
              {i.home ? 'vs ' : '@ '}
              {i.opponent}
            </Text>
            <Text style={[styles.score, font.mono]} {...maxFontScale(FS)}>
              {i.gf}-{i.ga}
            </Text>
          </Pressable>
        ))}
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
  chevron: { color: colors.textMuted, fontSize: 14, width: 16, textAlign: 'center' },
  staleText: { color: colors.textMuted, fontSize: 13, marginTop: space(1) },
  summary: { color: colors.text, fontSize: 14, fontWeight: '700', marginTop: space(1) },
  partial: { color: colors.textMuted, fontSize: 12, marginTop: space(1) },
  rows: { marginTop: space(2), gap: space(1) },
  row: { minHeight: hit, flexDirection: 'row', alignItems: 'center', gap: space(2), paddingHorizontal: space(1), borderRadius: radius.sm },
  badge: { minWidth: 26, height: 26, paddingHorizontal: 4, borderRadius: radius.sm, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontSize: 12, fontWeight: '900' },
  opp: { flex: 1, color: colors.text, fontSize: 14 },
  score: { color: colors.text, fontSize: 15, fontWeight: '800' },
  next: { minHeight: hit, justifyContent: 'center', marginTop: space(2), paddingHorizontal: space(1), borderTopWidth: 1, borderTopColor: colors.border },
  nextText: { color: colors.textMuted, fontSize: 13 },
});
