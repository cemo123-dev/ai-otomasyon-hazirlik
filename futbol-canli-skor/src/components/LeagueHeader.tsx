import { Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { maxFontScale, useReduceMotion } from '@/components/ui';
import { colors, hit, radius, space } from '@/theme';

/**
 * N6 "Lig sabitle / gizle" (Döngü 40): liste grup başlığı. Uzun basış ya da sağdaki ⋯ (44×44, ekran okuyucu için
 * görünür yol) menüyü açar. Sabit ligde 📌, gizli ligden kalan takipli maçlarda / aramada "gizli lig" etiketi.
 */
export function LeagueHeader({
  name,
  country,
  pinned,
  hiddenLeague,
  onMenu,
}: {
  name: string;
  country: string | null;
  pinned?: boolean;
  hiddenLeague?: boolean;
  onMenu: () => void;
}) {
  const label = `${name}${country ? `, ${country}` : ''}${pinned ? ', üste sabitli' : ''}${hiddenLeague ? ', gizli lig' : ''}`;
  return (
    <Pressable
      testID={`league-header-${name}`}
      onLongPress={onMenu}
      delayLongPress={400}
      // Rol iç metin kabında: dış kap web'de düz <div> kalır (başlık etiketi kartın zemin / köşe ölçümünü değiştirmez)
      accessibilityLabel={label}
      accessibilityActions={[{ name: 'menu', label: 'Lig seçenekleri' }]}
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === 'menu') onMenu();
      }}
      style={styles.header}
    >
      <View style={styles.texts} accessibilityRole="header" accessibilityLabel={label}>
        {/* 📌 adla aynı metinde: uzun ad x1.3'te kaydığında iğne tek başına bir satırda kalmasın */}
        <Text style={styles.name}>
          {pinned ? (
            <Text testID="league-pinned" style={styles.pin}>
              📌{' '}
            </Text>
          ) : null}
          {name}
        </Text>
        {country ? <Text style={styles.country}>{country}</Text> : null}
        {hiddenLeague ? (
          <Text testID="league-hidden-tag" style={styles.hiddenTag} {...maxFontScale(1.3)}>
            gizli lig
          </Text>
        ) : null}
      </View>
      <Pressable
        testID={`league-menu-btn-${name}`}
        accessibilityRole="button"
        accessibilityLabel={`${name} seçenekleri: üste sabitle ya da gizle`}
        onPress={onMenu}
        style={({ pressed }) => [styles.more, pressed && { opacity: 0.6 }]}
      >
        <Text style={styles.moreText} {...maxFontScale(1.3)}>
          ⋯
        </Text>
      </Pressable>
    </Pressable>
  );
}

export type LeagueMenuTarget = { id: string; name: string; country: string | null; pinned: boolean; hidden: boolean };

/** Alt sayfa menüsü: Üste sabitle / Sabitlemeyi kaldır · Bu ligi gizle / Gizlemeyi kaldır · Vazgeç */
export function LeagueMenu({
  target,
  onPin,
  onHide,
  onUnhide,
  onClose,
}: {
  target: LeagueMenuTarget;
  onPin: () => void;
  onHide: () => void;
  onUnhide: () => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const reduceMotion = useReduceMotion();
  const item = (testID: string, text: string, onPress: () => void, hint?: string) => (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityHint={hint}
      onPress={onPress}
      style={({ pressed }) => [styles.item, pressed && { backgroundColor: colors.surfaceAlt }]}
    >
      <Text style={styles.itemText} {...maxFontScale(1.3)}>
        {text}
      </Text>
    </Pressable>
  );
  return (
    <Modal transparent visible animationType={reduceMotion || Platform.OS === 'web' ? 'none' : 'slide'} onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} accessibilityLabel="Menüyü kapat" accessibilityRole="button" onPress={onClose} />
        <View testID="league-menu" style={[styles.sheet, { paddingBottom: space(4) + insets.bottom }]} accessibilityViewIsModal>
          <Text style={styles.title} accessibilityRole="header" {...maxFontScale(1.3)}>
            {target.name}
          </Text>
          {target.hidden ? null : item('league-menu-pin', target.pinned ? '📌 Sabitlemeyi kaldır' : '📌 Üste sabitle', onPin)}
          {target.hidden
            ? item('league-menu-unhide', '👁️ Gizlemeyi kaldır', onUnhide)
            : item('league-menu-hide', '🙈 Bu ligi gizle', onHide, 'Takip ettiğin maçlar yine görünür. Ayarlar’dan geri alınır.')}
          {item('league-menu-cancel', 'Vazgeç', onClose)}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space(2),
    backgroundColor: colors.surface,
    paddingLeft: space(4),
    paddingRight: space(1),
    paddingTop: space(1),
    paddingBottom: 0,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  texts: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: space(2), paddingVertical: space(2) },
  pin: { fontSize: 12 },
  name: { color: colors.text, fontWeight: '800', fontSize: 14 },
  country: { color: colors.textMuted, fontSize: 12 },
  hiddenTag: {
    color: colors.textMuted,
    fontSize: 11,
    fontWeight: '700',
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.pill,
    paddingHorizontal: space(2),
    overflow: 'hidden',
  },
  more: { width: hit, height: hit, alignItems: 'center', justifyContent: 'center' },
  moreText: { color: colors.textMuted, fontSize: 20, fontWeight: '800' },
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.55)' },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    paddingTop: space(4),
    paddingHorizontal: space(4),
    gap: space(1),
  },
  title: { color: colors.text, fontSize: 17, fontWeight: '800', marginBottom: space(2) },
  item: { minHeight: hit, justifyContent: 'center', paddingHorizontal: space(2), borderRadius: radius.md },
  itemText: { color: colors.text, fontSize: 15, fontWeight: '700' },
});
