import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { usePaidFeature } from '@/hooks/useApiPaid';
import { useStandings } from '@/hooks/useStandings';
import {
  groupLabel,
  isNewerSeasonThanMatch,
  seasonLabel,
  signed,
  standingsLines,
  type Standing,
  type StandingsLine,
} from '@/lib/standings';
import type { Match } from '@/lib/types';
import { colors, hit, radius, space } from '@/theme';
import { TeamLogo } from '../TeamLogo';
import { Card, CardTitle, StateMessage } from '../ui';

/**
 * F10 Puan durumu (GELISTIRMELER 3.41): futbol maç ekranı Özet sekmesinin altında ligin tablosu, maçın iki takımı
 * vurgulu (ev sahibi mavi, deplasman turuncu sol şerit — skor başlığıyla aynı renkler). BoxScoreTab deseni: sabit
 * takım sütunu + yatay kaydırmalı sayılar; 360 pt'de #, takım, O, AV, P kaydırmadan görünür.
 * Uzun tabloda kısa görünüm (ilk sıra + iki takımın ±2 komşusu, aradakiler "…"); "Tüm tablo" ile açılır.
 * Ücretsiz veri planında istek atılmaz ve kart hiç çizilmez (tasarım tur 5 T5-1: veri sağlayıcısının planı kullanıcıya
 * ödeme iması olarak okunmasın; "ücretli", "plan", "yakında" yok).
 * Plan bilinmiyorsa (useApiPaid null) ücretli plan metni gösterilmez; nötr "şu an gösterilemiyor" (Döngü 11 bulgu 3).
 * Başlıkta sezon ("Sezon 2026/27"); maç tablodan eski bir sezondaysa "Güncel sezon tablosu" notu (bulgu 4).
 */

type Col = { label: string; get: (r: Standing) => string; width: number; strong?: boolean };

// Önce oynanan / averaj / puan (360 pt'de kaydırmadan), sonra ayrıntı
const COLS: Col[] = [
  { label: 'O', get: (r) => String(r.played), width: 30 },
  { label: 'AV', get: (r) => signed(r.goal_diff), width: 38 },
  { label: 'P', get: (r) => String(r.points), width: 34, strong: true },
  { label: 'G', get: (r) => String(r.win), width: 30 },
  { label: 'B', get: (r) => String(r.draw), width: 30 },
  { label: 'M', get: (r) => String(r.lose), width: 30 },
  { label: 'AG', get: (r) => String(r.goals_for), width: 34 },
  { label: 'YG', get: (r) => String(r.goals_against), width: 34 },
];
const FORM_W = 76;
const NAME_W = 150;
const ROW_H = 40;

/** API formu W/D/L → G/B/M (Türkçe), renkli */
const FORM_TR: Record<string, { t: string; c: string }> = {
  W: { t: 'G', c: colors.live },
  D: { t: 'B', c: colors.textMuted },
  L: { t: 'M', c: colors.danger },
};

const fmtUpdated = (iso: string) =>
  new Date(iso).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

export function StandingsSection({ match }: { match: Match }) {
  // Döngü 22: [K-API] standings bayrağı (ücretli mod + app_config.football_features.standings)
  const paid = usePaidFeature('standings');
  const { state, retry } = useStandings(match, paid, true);
  const [expanded, setExpanded] = useState(false);

  // T5-1: ücretsiz veri planı (paid === false) → kart yok, boş alan da yok
  if (state.kind === 'not_paid') return null;
  if (state.kind === 'loading') {
    return (
      <Card>
        <CardTitle title="Puan durumu" />
        <ActivityIndicator color={colors.textMuted} accessibilityLabel="Puan durumu yükleniyor" />
      </Card>
    );
  }
  if (state.kind !== 'ready') {
    const msg =
      state.kind === 'error'
        ? { title: 'Puan durumu yüklenemedi', body: state.message }
        : state.kind === 'empty' && state.paid === true
          ? { title: 'Puan durumu yok', body: 'Bu turnuva için lig tablosu yayınlanmıyor ya da henüz oluşmadı.' }
          : // Plan bilinmiyor (null) ve veri yok: ücretli/ücretsiz iddiası yok
            { title: 'Puan durumu şu an gösterilemiyor', body: null };
    return (
      <Card style={styles.emptyCard}>
        <StateMessage
          title={msg.title}
          body={msg.body}
          action={state.kind === 'error' ? 'Tekrar dene' : undefined}
          onAction={state.kind === 'error' ? retry : undefined}
          primary={false}
        />
      </Card>
    );
  }

  const { table } = state;
  const homeId = match.home_team_id ?? null;
  const awayId = match.away_team_id ?? null;
  const lines = standingsLines(table.rows, [homeId, awayId], expanded);
  // "…" varsa düğme hep görünür (standingsLines tek satırlık aralık üretmez; yine de "…" kontrolü emniyet)
  const collapsible = expanded || lines.length !== table.rows.length || lines.some((l) => l.kind === 'gap');
  const group = groupLabel(table.group, match.league_name);
  const season = seasonLabel(table.season, match.league_id);
  const olderMatch = isNewerSeasonThanMatch(table.season, match.kickoff_at, match.league_id);
  const side = (r: Standing) => (r.team_id === homeId ? 'home' : r.team_id === awayId ? 'away' : null);
  const key = (l: StandingsLine, i: number) => (l.kind === 'row' ? `${l.row.team_id}` : `gap-${i}`);

  return (
    <Card>
      <CardTitle
        title={group ? `Puan durumu · ${group}` : 'Puan durumu'}
        right={
          <Text style={styles.season} maxFontSizeMultiplier={1.3}>
            {season}
          </Text>
        }
      />
      {olderMatch ? (
        <Text style={styles.legend} maxFontSizeMultiplier={1.3}>
          Güncel sezon tablosu
        </Text>
      ) : null}
      <View style={styles.tableWrap}>
        {/* Sabit sıra + takım sütunu */}
        <View style={{ width: NAME_W }}>
          <View style={styles.nameRow}>
            <Text style={[styles.th, styles.rank]} maxFontSizeMultiplier={1.3}>
              #
            </Text>
            <Text style={styles.th} maxFontSizeMultiplier={1.3}>
              TAKIM
            </Text>
          </View>
          {lines.map((l, i) =>
            l.kind === 'gap' ? (
              <View
                key={key(l, i)}
                accessible
                accessibilityLabel={`${l.count} takım daha, gizli`}
                style={[styles.nameRow, styles.cellRow]}
              >
                <Text style={styles.gap} maxFontSizeMultiplier={1.3} numberOfLines={1}>
                  … {l.count} takım daha
                </Text>
              </View>
            ) : (
              <View
                key={key(l, i)}
                accessible
                accessibilityLabel={`${l.row.rank}. ${l.row.team_name}${side(l.row) ? ' (bu maç)' : ''}, ${l.row.played} maç, averaj ${l.row.goal_diff}, ${l.row.points} puan`}
                style={[
                  styles.nameRow,
                  styles.cellRow,
                  side(l.row) && styles.hl,
                  side(l.row) && { borderLeftColor: side(l.row) === 'home' ? colors.home : colors.away },
                ]}
              >
                <Text style={[styles.td, styles.rank]} maxFontSizeMultiplier={1.3}>
                  {l.row.rank}
                </Text>
                <TeamLogo uri={l.row.logo} name={l.row.team_name} size={16} />
                {/* Büyük yazıda ad kırpılmasın (largefont_ui): en çok 2 satır, ROW_H iki satırı taşır */}
                <Text style={[styles.teamText, side(l.row) && styles.strong]} numberOfLines={2} maxFontSizeMultiplier={1.3}>
                  {l.row.team_name}
                </Text>
              </View>
            ),
          )}
        </View>
        {/* Kaydırılabilir sayı sütunları */}
        <ScrollView horizontal showsHorizontalScrollIndicator accessibilityLabel="Puan durumu tablosu">
          <View>
            <View style={styles.row}>
              {COLS.map((c) => (
                <Text key={c.label} style={[styles.th, styles.num, { width: c.width }]} maxFontSizeMultiplier={1.3}>
                  {c.label}
                </Text>
              ))}
              <Text style={[styles.th, styles.num, { width: FORM_W }]} maxFontSizeMultiplier={1.3}>
                FORM
              </Text>
            </View>
            {lines.map((l, i) =>
              l.kind === 'gap' ? (
                <View key={key(l, i)} style={[styles.row, styles.cellRow]} />
              ) : (
                <View
                  key={key(l, i)}
                  style={[styles.row, styles.cellRow, side(l.row) && styles.hlFill]}
                  importantForAccessibility="no-hide-descendants"
                  accessibilityElementsHidden
                >
                  {COLS.map((c) => (
                    <Text
                      key={c.label}
                      style={[styles.td, styles.num, { width: c.width }, (c.strong || side(l.row)) && styles.strong]}
                      maxFontSizeMultiplier={1.3}
                    >
                      {c.get(l.row)}
                    </Text>
                  ))}
                  <Text style={[styles.td, styles.num, styles.form, { width: FORM_W }]} maxFontSizeMultiplier={1.3}>
                    {[...(l.row.form ?? '')].slice(-5).map((ch, j) => {
                      const f = FORM_TR[ch];
                      return f ? (
                        <Text key={j} style={{ color: f.c }}>
                          {f.t}
                        </Text>
                      ) : null;
                    })}
                    {l.row.form ? '' : '–'}
                  </Text>
                </View>
              ),
            )}
          </View>
        </ScrollView>
      </View>
      {collapsible ? (
        <Pressable
          accessibilityRole="button"
          // Native: accessibilityState; web (react-native-web accessibilityState'i DOM'a taşımaz): aria-expanded
          accessibilityState={{ expanded }}
          aria-expanded={expanded}
          onPress={() => setExpanded((e) => !e)}
          hitSlop={8}
          style={({ pressed }) => [styles.toggle, pressed && { opacity: 0.7 }]}
        >
          <Text style={styles.toggleText} maxFontSizeMultiplier={1.3}>
            {expanded ? 'Kısa görünüm' : `Tüm tablo (${table.rows.length} takım)`}
          </Text>
        </Pressable>
      ) : null}
      <Text style={styles.legend}>
        O oynanan · AV averaj · P puan · G galibiyet · B beraberlik · M mağlubiyet · AG attığı gol · YG yediği gol · FORM son maçlar
        {table.updatedAt ? ` · Son güncelleme ${fmtUpdated(table.updatedAt)}` : ''}
      </Text>
      <Text style={styles.legend}>Tabloyu yana kaydır →</Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  emptyCard: { paddingVertical: 0 },
  tableWrap: { flexDirection: 'row' },
  row: { flexDirection: 'row' },
  cellRow: { height: ROW_H, borderTopWidth: 1, borderTopColor: colors.border, alignItems: 'center' },
  nameRow: {
    height: ROW_H,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingRight: space(2),
    borderLeftWidth: 3,
    borderLeftColor: 'transparent',
  },
  // Vurgu: sol şerit (ev mavi / deplasman turuncu) + surfaceAlt zemin; sayı satırı da aynı zemin
  hl: { backgroundColor: colors.surfaceAlt },
  hlFill: { backgroundColor: colors.surfaceAlt },
  th: { height: ROW_H, lineHeight: ROW_H, color: colors.textDim, fontSize: 11, fontWeight: '800' },
  td: { color: colors.text, fontSize: 13 },
  num: { textAlign: 'center', fontVariant: ['tabular-nums'] },
  rank: { width: 22, textAlign: 'right', fontVariant: ['tabular-nums'], paddingLeft: 2 },
  teamText: { color: colors.text, fontSize: 12, lineHeight: 15, fontWeight: '600', flexShrink: 1 },
  strong: { fontWeight: '900' },
  form: { fontWeight: '800', letterSpacing: 1 },
  gap: { color: colors.textDim, fontSize: 12, paddingLeft: space(2) },
  toggle: {
    alignSelf: 'flex-start',
    minHeight: hit - 8,
    justifyContent: 'center',
    paddingHorizontal: space(3),
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  toggleText: { color: colors.text, fontSize: 13, fontWeight: '700' },
  legend: { color: colors.textDim, fontSize: 11, lineHeight: 16 },
  season: { color: colors.textMuted, fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] },
});
