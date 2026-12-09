import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { usePremium } from '@/hooks/usePremium';
import { useWaitlist, type JoinParams } from '@/hooks/useWaitlist';
import { proCta, showcaseLabel, WAITLIST_TEXT as T, waitlistCopy, waitlistStatusLine } from '@/lib/showcase';
import type { Match } from '@/lib/types';
import { colors, hit, radius, space, type } from '@/theme';
import { Badge, Card, CardTitle, InfoStrip } from './ui';

/**
 * F2 AI vitrini + Pro bekleme listesi yüzeyleri (docs/tasarim-rehberi.md tur 4 §C). Ortak kurallar:
 *  - Satın alma açıksa (RevenueCat bayrağı) bekleme listesi yerine paywall'a (StorePaywall) gidilir.
 *  - Satış yokken fiyat / "abone ol" / "satın al" yok (metinler lib/showcase.ts WAITLIST_TEXT; Deno testi denetler).
 *  - 0025 kurulmadıysa (status null) bekleme listesi yüzeyleri çizilmez, hata gösterilmez.
 */

/** Pro dolu düğme (tasarım C-2 §8): `pro` zemin, `onFill` 15/900, minHeight 48 */
function ProButton({ label, onPress, busy, a11y }: { label: string; onPress: () => void; busy?: boolean; a11y?: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11y ?? label}
      accessibilityState={{ busy: !!busy, disabled: !!busy }}
      disabled={busy}
      onPress={onPress}
      style={({ pressed }) => [styles.proBtn, (pressed || busy) && { opacity: 0.85 }]}
    >
      {busy ? <ActivityIndicator color={colors.onFill} /> : <Text style={styles.proBtnText}>{label}</Text>}
    </Pressable>
  );
}

function TextLink({ label, onPress, color = colors.accent, disabled }: { label: string; onPress: () => void; color?: string; disabled?: boolean }) {
  return (
    <Pressable accessibilityRole="link" disabled={disabled} onPress={onPress} style={({ pressed }) => [styles.link, (pressed || disabled) && { opacity: 0.6 }]}>
      <Text style={[styles.linkText, { color }]}>{label}</Text>
    </Pressable>
  );
}

/** Katılma / çıkma hatası (tasarım C-2 "Hata"): son işlemi yeniden dener */
function SaveError({ error, onRetry, busy }: { error: string | null; onRetry: () => void; busy: boolean }) {
  if (!error) return null;
  return <InfoStrip title={T.saveFailed} body={error} action="Tekrar dene" onAction={onRetry} busy={busy} />;
}

/**
 * Kayıtlı durum kutusu (tasarım C-2). `full`: Kurucu Destekçi bayrağını değiştirme bağlantısı da çıkar (paywall);
 * kısa hâl (maç ekranı) yalnız "Listeden çık".
 */
function SavedBox({ full, onLeave, onFounder, busy }: { full?: boolean; onLeave: () => void; onFounder?: (f: boolean) => void; busy: boolean }) {
  const { status, hasPush } = useWaitlist();
  if (!status?.joined) return null;
  const c = waitlistCopy(status, hasPush);
  return (
    <View style={styles.saved} accessibilityLiveRegion="polite">
      <Text style={[type.headline, { color: colors.live }]}>{c.title}</Text>
      <Text style={[type.bodySm, { color: colors.text }]}>{c.body}</Text>
      <Text style={[type.caption, { color: colors.textMuted }]}>{c.push}</Text>
      <View style={styles.links}>
        {full && onFounder ? (
          <TextLink
            label={status.founder ? T.dropFounder : T.makeFounder}
            onPress={() => onFounder(!status.founder)}
            disabled={busy}
          />
        ) : null}
        <TextLink label={T.leave} onPress={onLeave} disabled={busy} />
      </View>
    </View>
  );
}

/** Vitrin maçı AI sekmesi etiket kutusu (tasarım C-5 §1); etiket SHOWCASE_LABEL'dan */
export function ShowcaseLabelBox() {
  const { purchasesEnabled } = usePremium();
  const l = showcaseLabel(purchasesEnabled);
  return (
    <View style={styles.labelBox} accessibilityLabel={`${l.text}. Bu analiz bu hafta herkese açık. AI tarafından üretildi, maç verisine dayanır.`}>
      <Text style={[type.micro, styles.kicker]}>{l.kicker} · HERKESE AÇIK</Text>
      <Text style={[type.caption, { color: colors.textMuted }]}>Bu analiz bu hafta herkese açık. AI tarafından üretildi, maç verisine dayanır.</Text>
    </View>
  );
}

/** Vitrin maçı AI sekmesinde sohbet kartının yerindeki CTA (tasarım C-5 §3) */
export function ShowcaseCtaCard({ match }: { match: Match }) {
  const { purchasesEnabled, isTestUser } = usePremium();
  const w = useWaitlist();
  const mode = proCta({ purchasesEnabled, isTestUser, waitlistAvailable: w.status != null });
  const last = useRef<() => void>(() => {});
  if (mode === 'none' || (mode === 'waitlist' && w.status === undefined)) return null;

  const join = () => {
    last.current = join;
    void w.join({ source: 'showcase', sport: match.sport_type, fixtureId: match.fixture_id });
  };
  const leave = () => {
    last.current = leave;
    void w.leave();
  };

  return (
    <Card accent={colors.pro}>
      <CardTitle kicker="SKOR+ PRO" kickerColor={colors.pro} title={mode === 'waitlist' ? T.ctaTitle : 'Her maçın AI analizi'} />
      <Text style={[type.bodySm, { color: colors.textMuted }]}>{mode === 'store' ? T.storeBody : T.ctaBody}</Text>
      {mode !== 'waitlist' ? (
        // Satın alma açık (ya da test hesabı simülasyonu): paywall; fiyat yalnız orada
        <ProButton label={mode === 'store' ? T.storeCta : T.gateSoon} onPress={() => router.push('/paywall')} />
      ) : w.status?.joined ? (
        <SavedBox onLeave={leave} busy={w.busy} />
      ) : (
        <>
          <SaveError error={w.error} onRetry={() => last.current()} busy={w.busy} />
          <ProButton label={T.join} onPress={join} busy={w.busy} />
          <TextLink label={T.founderAbout} onPress={() => router.push('/paywall')} />
        </>
      )}
    </Card>
  );
}

/** PaywallGate altına kayıt satırı (tasarım C-6): yalnız satış yokken ve test hesabı değilken */
export function GateWaitlistLine({ match }: { match: Match }) {
  const { purchasesEnabled, isTestUser } = usePremium();
  const w = useWaitlist();
  if (proCta({ purchasesEnabled, isTestUser, waitlistAvailable: w.status != null }) !== 'waitlist' || !w.status) return null;
  if (w.status.joined) {
    return (
      <Text style={[type.caption, { color: colors.live, textAlign: 'center' }]} accessibilityLiveRegion="polite">
        ✓ Listedesin
      </Text>
    );
  }
  return (
    <View style={{ alignSelf: 'stretch', alignItems: 'center' }}>
      {w.error ? (
        <Text style={[type.caption, { color: colors.warning, textAlign: 'center' }]} accessibilityLiveRegion="polite">
          ⚠ {T.saveFailed}. {w.error}
        </Text>
      ) : null}
      {w.busy ? (
        <ActivityIndicator color={colors.accent} style={{ minHeight: hit }} />
      ) : (
        <TextLink label={T.join} onPress={() => void w.join({ source: 'ai_tab', sport: match.sport_type, fixtureId: match.fixture_id })} />
      )}
    </View>
  );
}

/**
 * Ayarlar kartı (tasarım C-7): Davet kartından sonra. Diğer yüzeylerle aynı koşul: yalnız proCta 'waitlist' iken
 * (0025 yoksa, satın alma açıksa ya da test hesabıysa çizilmez; test hesabında paywall'da liste yok, Döngü 12 bulgu 7)
 */
export function WaitlistSettingsCard() {
  const { purchasesEnabled, isTestUser } = usePremium();
  const w = useWaitlist();
  if (proCta({ purchasesEnabled, isTestUser, waitlistAvailable: w.status != null }) !== 'waitlist' || !w.status) return null;
  const joined = w.status.joined;
  return (
    <Card>
      <CardTitle kicker="PRO" title="Pro bekleme listesi" />
      <View style={styles.settingsRow}>
        <Text style={[type.bodySm, { color: joined ? colors.live : colors.textMuted, flex: 1 }]}>{waitlistStatusLine(w.status)}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={joined ? 'Pro bekleme listesinden çık' : 'Pro bekleme listesine katıl'}
          disabled={w.busy}
          onPress={joined ? () => void w.leave() : () => router.push('/paywall')}
          style={({ pressed }) => [styles.secondaryBtn, (pressed || w.busy) && { opacity: 0.7 }]}
        >
          {w.busy ? <ActivityIndicator color={colors.text} size="small" /> : <Text style={styles.secondaryText}>{joined ? T.leave : 'Katıl'}</Text>}
        </Pressable>
      </View>
      {w.error ? <Text style={[type.caption, { color: colors.warning }]}>⚠ {w.error}</Text> : null}
    </Card>
  );
}

type Choice = 'notify' | 'founder';

/**
 * Paywall (test kullanıcısı olmayan, satış yok) seçim düzeni (tasarım C-2 §6–9) ya da kayıtlı durum.
 * 0025 yoksa null döner: paywall bugünkü "çok yakında" hâlinde kalır.
 */
export function PaywallWaitlist() {
  const w = useWaitlist();
  const [choice, setChoice] = useState<Choice>('notify');
  const [leftNote, setLeftNote] = useState(false);
  const last = useRef<() => void>(() => {});
  useEffect(() => {
    if (!leftNote) return;
    const t = setTimeout(() => setLeftNote(false), 3000);
    return () => clearTimeout(t);
  }, [leftNote]);
  if (!w.status) return null;

  const run = (p: JoinParams) => {
    const f = () => void w.join(p);
    last.current = f;
    f();
  };
  const leave = () => {
    const f = () => void w.leave().then((ok) => ok && setLeftNote(true));
    last.current = f;
    f();
  };

  if (w.status.joined) {
    return (
      <View style={{ gap: space(3) }}>
        <SaveError error={w.error} onRetry={() => last.current()} busy={w.busy} />
        <SavedBox full busy={w.busy} onLeave={leave} onFounder={(founder) => run({ source: 'paywall', founder })} />
      </View>
    );
  }

  const options: { key: Choice; title: string; body: string; badge?: string }[] = [
    { key: 'notify', title: T.optionNotifyTitle, body: T.optionNotifyBody },
    { key: 'founder', title: T.optionFounderTitle, body: T.optionFounderBody, badge: T.founderBadge },
  ];
  return (
    <View style={{ gap: space(4) }}>
      <Text style={[type.headline, { color: colors.text }]} accessibilityRole="header">
        {T.choiceTitle}
      </Text>
      <View style={{ gap: space(3) }} accessibilityRole="radiogroup">
        {options.map((o) => {
          const on = o.key === choice;
          return (
            <Pressable
              key={o.key}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              aria-checked={on}
              accessibilityLabel={`${o.title}. ${o.body}`}
              onPress={() => setChoice(o.key)}
              style={[styles.option, on && styles.optionOn]}
            >
              <View style={[styles.radio, on && styles.radioOn]} />
              <View style={{ flex: 1, gap: space(1) }}>
                <View style={styles.optionHead}>
                  <Text style={[type.headline, { color: colors.text }]}>{o.title}</Text>
                  {o.badge ? <Badge label={o.badge} color={colors.pro} /> : null}
                </View>
                <Text style={[type.caption, { color: on ? colors.text : colors.textMuted }]}>{o.body}</Text>
              </View>
            </Pressable>
          );
        })}
      </View>
      <SaveError error={w.error} onRetry={() => last.current()} busy={w.busy} />
      <ProButton
        label={choice === 'founder' ? T.joinFounder : T.joinList}
        busy={w.busy}
        onPress={() => run({ source: 'paywall', founder: choice === 'founder' })}
      />
      {leftNote ? (
        <Text style={[type.caption, { color: colors.textMuted, textAlign: 'center' }]} accessibilityLiveRegion="polite">
          {T.left}
        </Text>
      ) : null}
      <View style={{ alignItems: 'center' }}>
        <Text style={[type.caption, { color: colors.textDim, textAlign: 'center' }]}>{T.privacy}</Text>
        <TextLink label="Gizlilik Politikası" onPress={() => router.push('/legal/privacy')} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  proBtn: {
    minHeight: 48,
    borderRadius: radius.md,
    backgroundColor: colors.pro,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space(4),
    alignSelf: 'stretch',
  },
  proBtnText: { color: colors.onFill, fontSize: 15, fontWeight: '900', textAlign: 'center' },
  link: { minHeight: hit, justifyContent: 'center' },
  linkText: { fontSize: 15, fontWeight: '700' },
  links: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space(4) },
  saved: { backgroundColor: colors.surfaceAlt, borderRadius: radius.md, padding: space(4), gap: space(2) },
  labelBox: { backgroundColor: colors.surfaceAlt, borderRadius: radius.md, padding: space(3), gap: 2 },
  kicker: { color: colors.pro, letterSpacing: 1.1 },
  settingsRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space(3) },
  secondaryBtn: {
    minHeight: hit,
    paddingHorizontal: space(4),
    borderRadius: radius.md,
    backgroundColor: colors.surfaceAlt,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryText: { color: colors.text, fontSize: 14, fontWeight: '700' },
  option: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space(3),
    padding: space(4),
    minHeight: 64,
    borderRadius: radius.lg,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  optionOn: { borderColor: colors.pro, backgroundColor: colors.proGlow },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: colors.textDim, marginTop: 2 },
  radioOn: { borderColor: colors.pro, backgroundColor: colors.pro },
  // "ÖN KAYIT" rozeti başlığa sığmazsa alt satıra iner (tasarım C-8)
  optionHead: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space(2) },
});
