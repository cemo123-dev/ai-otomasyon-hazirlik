import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import { colors, space } from '@/theme';

type Props = {
  items: readonly { key: string; team_name: string; sport_type: string }[];
  busy: boolean;
  onRemove: (key: string) => void;
};

export function PickedTeams({ items, busy, onRemove }: Props) {
  if (!items.length) return null;

  return (
    <ScrollView
      testID="picked-teams"
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.scroll}
      contentContainerStyle={styles.row}
    >
      {items.map(({ key, team_name }) => (
        <Pressable
          key={key}
          accessibilityRole="button"
          accessibilityLabel={`Seçimden çıkar: ${team_name}`}
          accessibilityState={{ disabled: busy }}
          disabled={busy}
          onPress={() => onRemove(key)}
          style={({ pressed }) => [styles.chip, (busy || pressed) && styles.dim]}
        >
          <Text style={styles.name} numberOfLines={1} ellipsizeMode="tail">
            {team_name}
          </Text>
          <Text style={styles.close} maxFontSizeMultiplier={1.5}>×</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 0, maxWidth: '100%' },
  row: { gap: space(2), alignItems: 'center' },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 44,
    minHeight: 44,
    maxWidth: 240,
    paddingHorizontal: space(3),
    paddingVertical: space(1),
    gap: space(2),
    borderRadius: 999,
    backgroundColor: colors.surfaceAlt,
    borderWidth: 1,
    borderColor: colors.border,
  },
  name: { flexShrink: 1, color: colors.text, fontSize: 14, fontWeight: '600' },
  close: { color: colors.textMuted, fontSize: 20 },
  dim: { opacity: 0.6 },
});
