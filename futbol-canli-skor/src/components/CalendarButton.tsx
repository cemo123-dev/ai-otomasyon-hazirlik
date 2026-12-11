import { useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { maxFontScale } from '@/components/ui';
import { useNow } from '@/hooks/useFreshness';
import { buildCalendarUrl, type CalendarMatch } from '@/lib/calendar';
import { getDownloadUrl } from '@/lib/growth';
import { isPlayStoreUrl } from '@/lib/store';
import { colors, hit, radius, space } from '@/theme';

/**
 * F8 "📅 Takvime ekle" (Döngü 32). Google Takvim şablonu Linking.openURL ile açılır (native modül yok).
 * Yalnız saati belli, başlamamış ve gelecekteki maçta çizilir (canAddToCalendar); maç başlayınca kendiliğinden kalkar.
 * Açıklamaya Play adresi yalnız tanımlıysa eklenir.
 */
export function CalendarButton({ match }: { match: CalendarMatch }) {
  const nowMs = useNow();
  const [failed, setFailed] = useState(false);
  const dl = getDownloadUrl();
  const url = buildCalendarUrl(match, { nowMs, playUrl: dl && isPlayStoreUrl(dl) ? dl : null });
  if (!url) return null;
  const onPress = async () => {
    try {
      // Basış anında yeniden üretilir (ekran uzun açık kaldıysa da güncel); null ise maç artık uygun değil
      const fresh = buildCalendarUrl(match, { nowMs: Date.now(), playUrl: dl && isPlayStoreUrl(dl) ? dl : null });
      if (!fresh) return;
      await Linking.openURL(fresh);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  };
  return (
    <View style={{ gap: space(1) }}>
      <Pressable
        testID="calendar-add"
        accessibilityRole="button"
        accessibilityLabel="Maçı takvime ekle"
        accessibilityHint="Google Takvim'de etkinlik oluşturma sayfası açılır"
        onPress={onPress}
        style={({ pressed }) => [styles.btn, pressed && { opacity: 0.7 }]}
      >
        <Text style={styles.text} numberOfLines={1} {...maxFontScale(1.3)}>
          📅 Takvime ekle
        </Text>
      </Pressable>
      {failed ? (
        <Text style={styles.error} accessibilityRole="alert">
          Takvim açılamadı. Tekrar dene.
        </Text>
      ) : null}
    </View>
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
  text: { color: colors.text, fontWeight: '700', fontSize: 14 },
  error: { color: colors.danger, fontSize: 12, textAlign: 'center' },
});
