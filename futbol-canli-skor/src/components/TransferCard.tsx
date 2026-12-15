import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { useFollows } from '@/hooks/useFollows';
import { resetInviteCache } from '@/hooks/useInvite';
import { dataSource } from '@/lib/data';
import { friendlyError } from '@/lib/errors';
import {
  formatTransferTyping,
  groupTransferCode,
  hasForeignTransferChar,
  isValidTransferCode,
  transferExpiryLabel,
  transferRedeemText,
  type TransferCreate,
} from '@/lib/transfer';
import { colors, font, radius, space, type } from '@/theme';
import { Card, CardTitle } from './ui';

/**
 * F14 "Takiplerini yeni telefona taşı" (Döngü 33, 0031). Eski telefonda kod oluşturulur (10 karakter, 24 saat, tek
 * kullanımlık), yeni telefonda girilir: takımlar, maçlar ve bildirim ayarları kopyalanır, davet ilişkisi taşınır.
 * Davet kodundan ayrışsın diye 10 karakter + tire ve "kimseyle paylaşma" uyarısı (pazarlama Değişiklik 1).
 * Döngü 34 (tasarım tur 14): 44 pt "Kopyala" (T14-2; expo-clipboard yok → web navigator.clipboard, native Share
 * sayfası — Android'de "Kopyala" seçeneği var), uyarı kod kutusunun hemen altında (T14-3), pasif "Taşı" renkli pasif
 * stil (T14-4).
 * İfade: "taşı" — "yedek / bulut / güvende / Pro taşınır" denmez (Değişiklik 3). 0031 yoksa kart çizilmez.
 */
export function TransferCard({ onRedeemed }: { onRedeemed?: () => void }) {
  const { reloadAll } = useFollows();
  const [created, setCreated] = useState<TransferCreate | null>(null);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [value, setValue] = useState('');
  const [focused, setFocused] = useState(false);
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [hidden, setHidden] = useState(false);
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(copiedTimer.current), []);

  if (hidden) return null;

  const copy = async (code: string) => {
    const text = groupTransferCode(code);
    try {
      const clip = Platform.OS === 'web' ? globalThis.navigator?.clipboard : undefined;
      if (clip?.writeText) {
        await clip.writeText(text);
        setCopied(true);
        clearTimeout(copiedTimer.current);
        copiedTimer.current = setTimeout(() => setCopied(false), 2500);
      } else {
        // Native: pano modülü yok (native paket eklenmedi) → paylaşım sayfası (Android "Kopyala" içerir)
        await Share.share({ message: text });
      }
    } catch {
      /* kullanıcı kapattı / izin yok: kod zaten seçilebilir */
    }
  };

  const create = async () => {
    if (creating) return;
    setCreating(true);
    setCreateError(null);
    try {
      const r = await dataSource.createFollowTransfer();
      if (r.status === 'unavailable') setHidden(true);
      else setCreated(r);
    } catch (e) {
      setCreateError(friendlyError(e, 'Kod oluşturulamadı. Tekrar dene.'));
    } finally {
      setCreating(false);
    }
  };

  const canSend = isValidTransferCode(value) && !sending;
  const redeem = async () => {
    if (!canSend) return;
    setSending(true);
    setResult(null);
    try {
      const r = await dataSource.redeemFollowTransfer(value);
      if (r.status === 'unavailable') {
        setHidden(true); // 0031 kurulmadı
        return;
      }
      setResult(transferRedeemText(r));
      if (r.status === 'ok') {
        setValue('');
        resetInviteCache(); // davet kodu / ilişkisi bu hesaba geçmiş olabilir
        onRedeemed?.(); // bildirim ayarları yeniden okunur
        await reloadAll((r.teams ?? 0) + (r.matches ?? 0) > 0);
      }
    } catch (e) {
      setResult({ tone: 'error', text: friendlyError(e, 'Taşınamadı. Bağlantını kontrol edip tekrar dene.') });
    } finally {
      setSending(false);
    }
  };

  const foreign = hasForeignTransferChar(value);

  return (
    <Card>
      <CardTitle kicker="TAŞIMA" title="Takiplerini yeni telefona taşı" />
      <View testID="transfer-card" style={{ gap: space(3) }}>
        <Text style={styles.caption}>
          Takip ettiğin takımları, maçları ve bildirim ayarlarını yeni telefona kopyalar. Pro aboneliği taşınmaz.
        </Text>

        <Text style={styles.subTitle}>Eski telefonda</Text>
        {created?.status === 'ok' ? (
          // T14-3: uyarı kod kutusunun hemen altında (kart aralığı değil, küçük aralık)
          <View style={{ gap: space(1) }}>
            <View style={styles.codeBox}>
              <Text style={styles.codeLabel}>Taşıma kodun</Text>
              <Text
                testID="transfer-code"
                selectable
                style={styles.code}
                accessibilityLabel={`Taşıma kodu ${created.code.split('').join(' ')}`}
              >
                {groupTransferCode(created.code)}
              </Text>
              <Text style={styles.codeLabel}>{transferExpiryLabel(created.expiresAt)} · tek kullanımlık</Text>
              <Pressable
                testID="transfer-copy"
                accessibilityRole="button"
                accessibilityLabel={copied ? 'Taşıma kodu kopyalandı' : 'Taşıma kodunu kopyala'}
                onPress={() => copy(created.code)}
                style={({ pressed }) => [styles.copyBtn, pressed && { opacity: 0.7 }]}
              >
                <Text style={styles.secondaryText}>{copied ? 'Kopyalandı ✓' : 'Kopyala'}</Text>
              </Pressable>
            </View>
            <Text testID="transfer-warn" style={styles.warn} accessibilityRole="alert">
              Bu kodu kimseyle paylaşma; takiplerini kopyalar.
            </Text>
          </View>
        ) : null}
        {created?.status === 'rate_limited' ? (
          <Text style={styles.error}>Bugün çok fazla kod oluşturdun. 24 saat sonra tekrar dene.</Text>
        ) : null}
        {created?.status === 'unauthenticated' ? (
          <Text style={styles.error}>Oturum açılamadı. Bağlantını kontrol edip tekrar dene.</Text>
        ) : null}
        {createError ? <Text style={styles.error}>{createError}</Text> : null}
        <Pressable
          testID="transfer-create"
          accessibilityRole="button"
          accessibilityState={{ busy: creating }}
          disabled={creating}
          onPress={create}
          style={({ pressed }) => [styles.secondary, (pressed || creating) && { opacity: 0.7 }]}
        >
          {creating ? (
            <ActivityIndicator color={colors.text} size="small" />
          ) : (
            <Text style={styles.secondaryText}>{created?.status === 'ok' ? 'Yeni kod oluştur' : 'Taşıma kodu oluştur'}</Text>
          )}
        </Pressable>
        {created?.status === 'ok' ? <Text style={styles.caption}>Yeni kod oluşturursan önceki kod geçersiz olur.</Text> : null}

        <View style={styles.redeem}>
          <Text style={styles.subTitle}>Yeni telefonda</Text>
          <View style={styles.inputRow}>
            <TextInput
              testID="transfer-input"
              value={value}
              onChangeText={(t) => {
                setValue(formatTransferTyping(t));
                if (result?.tone === 'error') setResult(null);
              }}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              onSubmitEditing={redeem}
              autoCapitalize="characters"
              autoCorrect={false}
              autoComplete="off"
              maxLength={11}
              placeholder="ABCDE-FGHJK"
              placeholderTextColor={colors.textDim}
              accessibilityLabel="Taşıma kodu"
              style={[styles.input, focused && { borderColor: colors.accent }]}
            />
            <Pressable
              testID="transfer-redeem"
              accessibilityRole="button"
              accessibilityLabel="Takipleri taşı"
              accessibilityState={{ disabled: !canSend, busy: sending }}
              disabled={!canSend}
              onPress={redeem}
              // T14-4: pasif hâl opaklıkla değil renkle (surfaceAlt zemin + textDim yazı)
              style={[styles.secondary, styles.redeemBtn, !canSend && !sending && styles.redeemOff]}
            >
              {sending ? (
                <ActivityIndicator color={colors.text} size="small" />
              ) : (
                <Text style={[styles.secondaryText, !canSend && styles.redeemOffText]}>Taşı</Text>
              )}
            </Pressable>
          </View>
          {foreign ? <Text style={styles.caption}>Kodlarda 0, 1, I, L ve O harfi yoktur.</Text> : null}
          {result ? (
            <Text
              testID="transfer-result"
              style={[styles.result, { color: result.tone === 'ok' ? colors.live : colors.danger }]}
              accessibilityLiveRegion="polite"
            >
              {result.text}
            </Text>
          ) : null}
        </View>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  caption: { ...type.caption, color: colors.textMuted },
  subTitle: { ...type.headline, color: colors.text },
  codeBox: { backgroundColor: colors.surfaceAlt, borderRadius: radius.md, paddingVertical: space(4), alignItems: 'center', gap: space(1) },
  codeLabel: { ...type.caption, color: colors.textMuted },
  code: { ...type.title1, ...font.mono, letterSpacing: 3, color: colors.text },
  warn: { ...type.caption, color: colors.warning, fontWeight: '700' },
  error: { ...type.caption, color: colors.danger },
  redeem: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: space(3), gap: space(2) },
  inputRow: { flexDirection: 'row', gap: space(2), alignItems: 'center' },
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    backgroundColor: colors.surfaceAlt,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    paddingHorizontal: space(3),
    ...font.mono,
    fontSize: 16,
    letterSpacing: 2,
    color: colors.text,
  },
  secondary: {
    minHeight: 44,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceAlt,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space(3),
  },
  redeemBtn: { minWidth: 72 },
  redeemOff: { backgroundColor: colors.surfaceAlt, borderColor: colors.border },
  redeemOffText: { color: colors.textDim },
  copyBtn: {
    marginTop: space(2),
    minHeight: 44,
    minWidth: 120,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space(4),
  },
  secondaryText: { color: colors.text, fontSize: 14, fontWeight: '700' },
  result: { ...type.caption },
});
