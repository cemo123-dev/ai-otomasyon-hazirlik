import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { maxFontScale } from '@/components/ui';
import { useNow } from '@/hooks/useFreshness';
import {
  buildCalendarUrl,
  CALENDAR_ADDED_KEY,
  type CalendarAddedMap,
  calendarAddedState,
  calendarChangedParts,
  calendarOrphanNote,
  type CalendarMatch,
  parseCalendarAdded,
  recordCalendarAdd,
} from '@/lib/calendar';
import { getDownloadUrl } from '@/lib/growth';
import { isPlayStoreUrl } from '@/lib/store';
import { colors, hit, radius, space } from '@/theme';

/**
 * F8 "📅 Takvime ekle" (Döngü 32). Google Takvim şablonu Linking.openURL ile açılır (native modül yok).
 * Yalnız saati belli, başlamamış ve gelecekteki maçta çizilir (canAddToCalendar); maç başlayınca kendiliğinden kalkar.
 * Açıklamaya Play adresi yalnız tanımlıysa eklenir.
 * Döngü 35: eklenen başlama saati cihazda tutulur; maç saati sonradan değişirse düğme "Saat değişti — yeniden ekle"
 * olur ve eski saat yazılır (Google Takvim etkinliği uygulamadan güncellenemez).
 */
export function CalendarButton({ match }: { match: CalendarMatch }) {
  const nowMs = useNow();
  const [failed, setFailed] = useState(false);
  const [added, setAdded] = useState<CalendarAddedMap>({});
  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(CALENDAR_ADDED_KEY)
      .then((raw) => alive && setAdded(parseCalendarAdded(raw)))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  const dl = getDownloadUrl();
  const url = buildCalendarUrl(match, { nowMs, playUrl: dl && isPlayStoreUrl(dl) ? dl : null });
  if (!url) {
    // Döngü 36 (P3-b): eklenmiş maç ertelendi / saati belirsiz / iptal → düğme yok, kayıt varsa not
    const orphan = calendarOrphanNote(added, match, nowMs);
    return orphan ? <CalendarNote testID="calendar-orphan" info={orphan.info} action={orphan.action} /> : null;
  }
  const onPress = async () => {
    try {
      // Basış anında yeniden üretilir (ekran uzun açık kaldıysa da güncel); null ise maç artık uygun değil
      const fresh = buildCalendarUrl(match, { nowMs: Date.now(), playUrl: dl && isPlayStoreUrl(dl) ? dl : null });
      if (!fresh) return;
      await Linking.openURL(fresh);
      setFailed(false);
      // Kayıt hatası düğmeyi bozmaz (yalnız saat değişim uyarısı kaybolur)
      const latest = parseCalendarAdded(await AsyncStorage.getItem(CALENDAR_ADDED_KEY).catch(() => null));
      const next = recordCalendarAdd(latest, match, Date.now());
      setAdded(next);
      await AsyncStorage.setItem(CALENDAR_ADDED_KEY, JSON.stringify(next)).catch(() => {});
    } catch {
      setFailed(true);
    }
  };
  const state = calendarAddedState(added, match);
  const label = state.kind === 'changed' ? '📅 Saat değişti — yeniden ekle' : state.kind === 'same' ? '📅 Takvime eklendi ✓' : '📅 Takvime ekle';
  const a11y =
    state.kind === 'changed'
      ? 'Maçın saati değişti, takvime yeniden ekle'
      : state.kind === 'same'
        ? 'Maç takvime eklendi. Tekrar eklemek için dokun'
        : 'Maçı takvime ekle';
  return (
    <View style={{ gap: space(1) }}>
      <Pressable
        testID="calendar-add"
        accessibilityRole="button"
        accessibilityLabel={a11y}
        accessibilityHint="Google Takvim'de etkinlik oluşturma sayfası açılır"
        onPress={onPress}
        style={({ pressed }) => [styles.btn, state.kind === 'changed' && styles.btnChanged, pressed && { opacity: 0.7 }]}
      >
        <Text style={styles.text} {...maxFontScale(1.3)}>
          {label}
        </Text>
      </Pressable>
      {state.kind === 'changed' ? <CalendarNote testID="calendar-changed" {...calendarChangedParts(state.previous)} /> : null}
      {failed ? (
        <Text style={styles.error} accessibilityRole="alert">
          Takvim açılamadı. Tekrar dene.
        </Text>
      ) : null}
    </View>
  );
}

/** T15-2 (Döngü 36): bilgi soluk 12 pt, eylem cümlesi metin rengi 13 pt (aynı satır akışında) */
function CalendarNote({ testID, info, action }: { testID: string; info: string; action: string }) {
  return (
    <Text testID={testID} style={styles.changed} {...maxFontScale(1.3)}>
      {info} <Text style={styles.action}>{action}</Text>
    </Text>
  );
}

const styles = StyleSheet.create({
  btn: {
    minHeight: hit,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space(4),
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
  },
  btnChanged: { borderColor: colors.warning },
  text: { color: colors.text, fontWeight: '700', fontSize: 14 },
  changed: { color: colors.textMuted, fontSize: 12, textAlign: 'center' },
  action: { color: colors.text, fontSize: 13, fontWeight: '600' },
  error: { color: colors.danger, fontSize: 12, textAlign: 'center' },
});
