import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, SectionList, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MatchRow } from '@/components/MatchRow';
import { BackupInfo } from '@/components/BackupInfo';
import { StateMessage } from '@/components/ui';
import { dataSource } from '@/lib/data';
import { istanbulDayKey } from '@/lib/days';
import { matchesSearch, SEARCH_MAX_LEN, searchTokens } from '@/lib/search';
import type { Match, Sport } from '@/lib/types';
import { colors, hit, radius, space } from '@/theme';

const SIZE = 100;
const dateLabel = (day: string) => day.split('-').reverse().join('.');

export default function Archive() {
  const { sport, ai } = useLocalSearchParams<{ sport?: string; ai?: string }>();
  const selected = sport === 'nba' ? 'nba' : 'football';
  return <Results key={selected + ai} sport={selected} initialAI={ai === '1'} />;
}

function Results({ sport, initialAI }: { sport: Sport; initialAI: boolean }) {
  const [rows, setRows] = useState<Match[]>([]);
  const [request, setRequest] = useState({ offset: 0 });
  const [state, setState] = useState<'loading' | 'error' | 'more' | 'done'>('loading');
  const [query, setQuery] = useState('');
  const [date, setDate] = useState('');
  const [aiReady, setAiReady] = useState(initialAI);
  const changeMode = (ready: boolean) => {
    if (ready === aiReady) return;
    setAiReady(ready);
    setDate('');
    setRows([]);
    setState('loading');
    setRequest({ offset: 0 });
  };
  const resetFilters = () => {
    setQuery('');
    setDate('');
    changeMode(false);
  };
  const [backupId, setBackupId] = useState<number | null>(null);
  const backup = backupId == null ? undefined : rows.find(m => m.fixture_id === backupId);
  useEffect(() => {
    let active = true;
    dataSource.listArchive(sport, request.offset, SIZE + 1, aiReady).then(page => {
      if (!active) return;
      setRows(old => [...new Map([...old, ...page.slice(0, SIZE)].map(m => [m.fixture_id, m])).values()]);
      setState(page.length > SIZE ? 'more' : 'done');
    }).catch(() => { if (active) setState('error'); });
    return () => { active = false; };
  }, [sport, request, aiReady]);

  const days = useMemo(() => [...new Set(rows.map(m => istanbulDayKey(m.kickoff_at)))], [rows]);
  const sections = useMemo(() => {
    const tokens = searchTokens(query);
    const grouped = new Map<string, Match[]>();
    for (const m of rows) {
      if (aiReady && (m.backup_source || m.analysis_status !== 'completed')) continue;
      const day = istanbulDayKey(m.kickoff_at);
      if ((date && date !== day) || !matchesSearch(m, tokens)) continue;
      const list = grouped.get(day) ?? [];
      list.push(m);
      grouped.set(day, list);
    }
    return [...grouped].map(([key, data]) => ({ key, data }));
  }, [aiReady, date, query, rows]);
  const count = sections.reduce((n, s) => n + s.data.length, 0);
  const close = () => router.canGoBack() ? router.back() : router.replace('/');
  return (
    <SafeAreaView testID="archive-screen" style={styles.screen}>
      <View style={styles.bar}>
        <Text accessibilityRole="header" style={styles.title}>Maç arşivi</Text>
        <Pressable accessibilityRole="button" style={styles.button} onPress={close}><Text style={styles.link}>Kapat</Text></Pressable>
      </View>
      <Text testID="archive-count" style={styles.caption}>{sport === 'nba' ? 'NBA' : 'Futbol'} · {count} maç · Tarihler TSİ</Text>
      <TextInput testID="archive-search" style={styles.input} placeholderTextColor={colors.textMuted}
        value={query} onChangeText={setQuery} autoCorrect={false} maxLength={SEARCH_MAX_LEN}
        accessibilityLabel="Arşivde takım veya lig ara" placeholder="Takım veya lig ara" />
      <View style={styles.filters}>
        <Pressable accessibilityRole="button" accessibilityLabel="AI hazır" accessibilityState={{ selected: aiReady }}
          aria-pressed={aiReady} onPress={() => changeMode(!aiReady)} style={[styles.button, aiReady && styles.active]}>
          <Text style={aiReady ? styles.link : styles.text}>{aiReady ? '✓ AI hazır' : 'AI hazır'}</Text>
        </Pressable>
        <Text style={styles.guide}>Pro taktik asistanı için AI hazır filtresini açıp bir maç seçin. Asistan analiz raporunun altında.</Text>
      </View>
      {!!days.length && (
        <ScrollView horizontal style={styles.days} showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          {['', ...days].map(d => (
            <Pressable key={d || 'all'} accessibilityRole="button" accessibilityState={{ selected: d === date }}
              aria-pressed={d === date} onPress={() => setDate(d)} style={[styles.button, d === date && styles.active]}>
              <Text style={d === date ? styles.link : styles.text}>{d ? dateLabel(d) : 'Tüm tarihler'}</Text>
            </Pressable>
          ))}
        </ScrollView>
      )}
      <SectionList sections={sections} keyExtractor={m => String(m.fixture_id)} keyboardShouldPersistTaps="handled"
        renderSectionHeader={({ section }) => <Text style={styles.day}>{dateLabel(section.key)}</Text>}
        renderItem={({ item }) => <View><Text style={styles.league}>{item.league_name}</Text><MatchRow match={item} openAi={aiReady} onBackup={setBackupId} /></View>}
        ListEmptyComponent={state === 'loading' || state === 'error' ? undefined : (
          <StateMessage title={rows.length ? 'Yüklenen maçlarda eşleşme yok' : 'Henüz kayıtlı sonuç yok'}
            action={rows.length ? 'Filtreleri temizle' : undefined} onAction={resetFilters} />
        )}
        ListFooterComponent={state === 'loading' ? <ActivityIndicator style={styles.button} color={colors.live} /> :
          state === 'done' ? undefined : <Pressable accessibilityRole="button" style={styles.button} onPress={() => {
            setState('loading');
            setRequest({ offset: request.offset + (state === 'more' ? SIZE : 0) });
          }}><Text style={styles.link}>{state === 'error' ? 'Yüklenemedi · Tekrar dene' : 'Daha eski maçları yükle'}</Text></Pressable>}
      />
      {backup && <BackupInfo match={backup} onClose={() => setBackupId(null)}
        onReady={() => { setQuery(''); changeMode(true); }} />}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  bar: { flexDirection: 'row', alignItems: 'center', paddingLeft: space(4) },
  title: { flex: 1, fontWeight: '800', fontSize: 23, color: colors.text },
  button: { minHeight: hit, justifyContent: 'center', alignItems: 'center', paddingHorizontal: space(4) },
  link: { color: colors.accent, fontWeight: '700' },
  caption: { color: colors.textMuted, paddingHorizontal: space(4) },
  input: { minHeight: hit, margin: space(3), borderRadius: radius.md, backgroundColor: colors.surfaceAlt, paddingHorizontal: space(3), color: colors.text },
  filters: { flexDirection: 'row', alignItems: 'center', marginHorizontal: space(3), marginBottom: space(2) },
  guide: { flex: 1, marginLeft: space(2), color: colors.textMuted, fontSize: 13 },
  days: { flexGrow: 0, flexShrink: 0, marginHorizontal: space(3) },
  active: { backgroundColor: colors.surfaceAlt, borderRadius: radius.md },
  text: { color: colors.text },
  day: { padding: space(4), color: colors.text, fontWeight: '800', backgroundColor: colors.bg },
  league: { paddingHorizontal: space(4), paddingTop: space(2), backgroundColor: colors.surface, color: colors.textMuted, fontSize: 12 },
});
