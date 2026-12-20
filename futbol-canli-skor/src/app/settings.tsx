import { requireOptionalNativeModule } from 'expo';
import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { FollowErrorNotice } from '@/components/FollowErrorNotice';
import { HelpButton } from '@/components/HelpButton';
import { InviteCard } from '@/components/InviteCard';
import { WaitlistSettingsCard } from '@/components/ProWaitlist';
import { TeamLogo } from '@/components/TeamLogo';
import { TransferCard } from '@/components/TransferCard';
import { Card, CardTitle, InfoStrip } from '@/components/ui';
import { useApiPaid, usePaidFeature } from '@/hooks/useApiPaid';
import { useFollows } from '@/hooks/useFollows';
import { resetInviteCache } from '@/hooks/useInvite';
import { usePremium } from '@/hooks/usePremium';
import { useLeaguePrefs } from '@/hooks/useLeaguePrefs';
import { setSpoilerEnabled, useSpoiler } from '@/hooks/useSpoiler';
import { resetWaitlistCache } from '@/hooks/useWaitlist';
import { dataSource } from '@/lib/data';
import { friendlyError } from '@/lib/errors';
import { openManageSubscriptions } from '@/lib/purchases';
import { formatMinute, quietSummary, stepMinute } from '@/lib/quietHours';
import { DEFAULT_PREFS, type NotificationPrefs, type NotificationToggleKey, type Sport } from '@/lib/types';
import { colors, hit, radius, space } from '@/theme';

/**
 * paidOnly: akıllı alarmlar canlı istatistik + dakikalık senkron ister; yalnız O SPORUN API planı ücretliyse
 * üretilir (0018: futbol Pro'ya geçer, NBA ücretsiz kalır → NBA seri alarmı "yakında" kalır).
 */
const ITEMS: { key: NotificationToggleKey; title: string; desc: string; paidOnly?: Sport }[] = [
  { key: 'kickoff', title: '⚽ Maç Başladı', desc: 'Takip ettiğin maç veya takımın maçı başlayınca.' },
  // Döngü 24: rapor yalnız [K-API] halftime_auto açıkken otomatik üretilir → ücretsizde "yakında"
  { key: 'halftime', title: '⏸ Devre Arası AI Raporu', desc: 'İlk yarı bitince “İkinci yarıda ne olmalı?” özeti (yalnız futbol).', paidOnly: 'football' },
  { key: 'pressure', title: '🚨 Baskı Alarmı', desc: 'Bir takım son 10 dakikada net pozisyonlar bulup golü zorladığında.', paidOnly: 'football' },
  { key: 'red_card', title: '⚡ Kırmızı Kart Kırılması', desc: 'Kırmızı kart sonrası dengeler değişince, canlı taktik analizle.', paidOnly: 'football' },
  { key: 'nba_run', title: '🔥 NBA Seri Alarmı', desc: 'Rakip sayı bulamadan 12+ sayılık seri yakalandığında.', paidOnly: 'nba' },
  {
    key: 'nba_digest',
    title: '🌅 Sabah NBA Özeti',
    desc: 'Takip ettiğin NBA takımının gece maçı olduysa sabah 09:00–09:35 arası tek bildirim.',
  },
];

/** Ücretsiz planda çalışmayan alarm açılıp kapanabilir gibi görünmesin */
const SOON = 'Yakında: canlı veri altyapısı genişleyince açılacak.';

/** Bildirim ayarları: alarmlar yalnız takip edilen (🔔) maçlar için ve yalnız açık türlerde gelir */
export default function SettingsScreen() {
  const [prefs, setPrefs] = useState<NotificationPrefs | null>(null);
  // Tercihler okunamadıysa anahtarlar kilitli: varsayılanlarla kaydetmek kayıtlı tercihlerin üzerine yazardı
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const paidBySport: Record<Sport, boolean | null> = { football: useApiPaid('football'), nba: useApiPaid('nba') };
  // Döngü 22: futbol alarm satırları kendi [K-API] bayrağına bakar (app_config.football_features)
  const paidByKey: Partial<Record<NotificationToggleKey, boolean | null>> = {
    pressure: usePaidFeature('smart_alarm'),
    red_card: usePaidFeature('red_card'),
    halftime: usePaidFeature('halftime_auto'),
  };

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setPrefs(await dataSource.getNotificationPrefs());
      setLoadError(null);
    } catch (e) {
      setLoadError(friendlyError(e, 'Ayarlar yüklenemedi.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    Promise.resolve().then(load);
  }, [load]);

  // Döngü 31: kayıtlar sırayla gider (sessiz saat adımlarında hızlı dokunuşlar sunucuda ters sırayla yazılmasın)
  const saveChain = useRef<Promise<void>>(Promise.resolve());
  const save = (patch: Partial<NotificationPrefs>) => {
    if (!prefs || loadError) return;
    const prev = prefs;
    const next = { ...prefs, ...patch };
    setPrefs(next); // iyimser güncelleme
    saveChain.current = saveChain.current.then(async () => {
      try {
        await dataSource.setNotificationPrefs(next);
        setError(null);
      } catch (e) {
        setPrefs(prev);
        setError(friendlyError(e, 'Ayar kaydedilemedi. Tekrar dene.'));
      }
    });
  };
  const toggle = (key: NotificationToggleKey, value: boolean) => save({ [key]: value });

  if (loading && !prefs && !loadError) return <ActivityIndicator color={colors.live} style={{ flex: 1, backgroundColor: colors.bg }} />;
  const locked = !prefs || !!loadError;
  const shown = prefs ?? DEFAULT_PREFS;

  return (
    <ScrollView style={{ backgroundColor: colors.bg }} contentContainerStyle={styles.content}>
      <Text style={styles.intro}>
        Skor+ her kornerde değil, yalnız önemli anlarda bildirim gönderir. Bildirimler yalnız 🔔 ile takip ettiğin maçlar için gelir.
      </Text>
      <HelpButton />
      <FollowErrorNotice />
      {loadError ? (
        // Tasarım tur 2 R-2: ana ekrandaki "Liste yenilenemedi" bandıyla aynı iskelet
        <InfoStrip
          title="Ayarlar yüklenemedi"
          body={loadError === 'Ayarlar yüklenemedi.' ? 'Bağlantını kontrol edip tekrar dene.' : loadError}
          action="Tekrar dene"
          actionLabel="Ayarları yeniden yükle"
          busy={loading}
          onAction={load}
        />
      ) : null}
      {/* Yüklenemeyen ayar "açık" görünmesin: hata varken bildirim kartı çizilmez (tasarım B-3) */}
      {loadError ? null : (
        <Card>
          {ITEMS.map((it, i) => {
            // paid === null (bilinmiyor): anahtar açık kalır, yalnız nötr not gösterilir
            const paid = !it.paidOnly ? null : it.key in paidByKey ? (paidByKey[it.key] ?? null) : paidBySport[it.paidOnly];
            const soon = !!it.paidOnly && paid === false;
            return (
              <View key={it.key} style={[styles.row, i > 0 && styles.divider]}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[styles.title, soon && styles.titleSoon]}>{it.title}</Text>
                  <Text style={styles.desc}>{it.desc}</Text>
                  {soon ? (
                    <Text style={styles.soon}>{SOON}</Text>
                  ) : it.paidOnly && paid === null ? (
                    <Text style={styles.desc}>Canlı veri kapsamına bağlı; her maçta üretilmeyebilir.</Text>
                  ) : null}
                </View>
                <Switch
                  accessibilityLabel={soon ? `${it.title} (yakında)` : it.title}
                  disabled={soon || locked}
                  value={soon ? false : shown[it.key]}
                  onValueChange={(v) => toggle(it.key, v)}
                  trackColor={{ true: colors.live, false: colors.trackOff }}
                  thumbColor={colors.text}
                  ios_backgroundColor={colors.trackOff}
                  // react-native-web açık durumdaki başparmak için ayrı prop kullanır (tipte yok)
                  {...(Platform.OS === 'web' ? ({ activeThumbColor: colors.text } as object) : null)}
                />
              </View>
            );
          })}
          {/* N2 (0030): sunucu desteklemiyorsa (quiet_enabled null) satır çizilmez */}
          {shown.quiet_enabled === null ? null : <QuietHoursRow prefs={shown} locked={locked} onChange={save} />}
        </Card>
      )}
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {/* N5 (Döngü 38): cihazda; sunucu ayarlarından bağımsız → ayarlar yüklenemese de görünür */}
      <SpoilerCard />
      {/* N6 (Döngü 40): cihazda; gizlenen ligler ve geri alma */}
      <HiddenLeaguesCard />
      <FollowedTeams />
      {/* F3: davet kartı ayrı veri kullanır; ayarlar yüklenemese de görünür (tasarım tur 2 §D-2) */}
      <InviteCard />
      {/* F14 (0031): takipleri yeni telefona taşı; başarıda bildirim ayarları yeniden okunur */}
      <TransferCard onRedeemed={load} />
      {/* F2 (0025): Pro bekleme listesi durumu; 0025 yoksa / satın alma açıksa çizilmez */}
      <WaitlistSettingsCard />
      <AccountCard />
    </ScrollView>
  );
}

/** N6 "Lig sabitle / gizle" (Döngü 40): gizlenen ligler listesi; her biri "Geri al" ile listeye döner */
function HiddenLeaguesCard() {
  const { prefs, unhide } = useLeaguePrefs();
  return (
    <Card>
      <View testID="hidden-leagues" style={{ gap: space(2) }}>
        <Text style={styles.title}>🙈 Gizlenen ligler</Text>
        {prefs.hidden.length ? (
          <Text style={styles.desc}>Bu liglerde yalnız takip ettiğin maçlar listede görünür. Arama hepsini bulur.</Text>
        ) : (
          <Text testID="hidden-leagues-empty" style={styles.desc}>
            Gizlenen lig yok. Maç listesinde lig başlığındaki ⋯ ile ligi üste sabitleyebilir ya da gizleyebilirsin.
          </Text>
        )}
        {prefs.hidden.map((l) => (
          <View key={l.id} testID={`hidden-league-${l.name}`} style={[styles.hiddenRow, styles.divider]}>
            <View style={{ flex: 1 }}>
              <Text style={styles.hiddenName}>{l.name}</Text>
              {l.country ? <Text style={styles.desc}>{l.country}</Text> : null}
            </View>
            <Pressable
              testID={`unhide-${l.name}`}
              accessibilityRole="button"
              accessibilityLabel={`${l.name} gizlemesini geri al`}
              onPress={() => unhide(l.id)}
              style={({ pressed }) => [styles.unhideBtn, pressed && { opacity: 0.7 }]}
            >
              <Text style={styles.unhideText}>Geri al</Text>
            </Pressable>
          </View>
        ))}
      </View>
    </Card>
  );
}

/**
 * N5 "Skor gizle" (Döngü 38): yalnız bu cihazda (AsyncStorage). Kilit ekranı push metni sunucuda üretilir —
 * bu ayar onu DEĞİŞTİRMEZ; kullanıcıya açıkça yazılır (yanlış güven vermesin).
 */
function SpoilerCard() {
  const spoiler = useSpoiler();
  return (
    <Card>
      <View testID="spoiler-settings" style={styles.row}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={styles.title}>🙈 Skoru gizle</Text>
          {/* T18-7 (Döngü 39): kısa metin — 360 px x1.3'te açıklama + not toplam ≤ 7 satır */}
          <Text style={styles.desc}>Bu cihazda uygulama içi skorlar gizlenir; maçta “Skoru göster”e dokun.</Text>
          <Text testID="spoiler-push-note" style={[styles.desc, styles.quietSummary]}>
            Kilit ekranı bildirimleri skor içerebilir; bu ayar onları gizlemez.
          </Text>
        </View>
        <Switch
          testID="spoiler-switch"
          accessibilityLabel="Skoru gizle"
          disabled={!spoiler.loaded}
          value={spoiler.enabled}
          onValueChange={(v) => void setSpoilerEnabled(v)}
          trackColor={{ true: colors.live, false: colors.trackOff }}
          thumbColor={colors.text}
          ios_backgroundColor={colors.trackOff}
          {...(Platform.OS === 'web' ? ({ activeThumbColor: colors.text } as object) : null)}
        />
      </View>
    </Card>
  );
}

/**
 * N2 "Sessiz saatler" (Döngü 31): seçilen aralıkta push gönderilmez (maç başladı, alarmlar, sabah özeti).
 * Süzgeç sunucuda (_shared/pushUsers.ts). Native saat seçici eklenmedi: 30 dk adımlı −/+ düğmeleri.
 */
function QuietHoursRow({ prefs, locked, onChange }: { prefs: NotificationPrefs; locked: boolean; onChange: (p: Partial<NotificationPrefs>) => void }) {
  const on = prefs.quiet_enabled === true;
  const stepper = (label: string, which: 'quiet_start' | 'quiet_end') => {
    const other = which === 'quiet_start' ? prefs.quiet_end : prefs.quiet_start;
    const val = prefs[which];
    const id = which === 'quiet_start' ? 'start' : 'end';
    return (
      <View style={styles.stepRow}>
        <Text style={styles.stepLabel}>{label}</Text>
        <Pressable
          testID={`quiet-${id}-minus`}
          accessibilityRole="button"
          accessibilityLabel={`${label} 30 dakika erken`}
          disabled={locked}
          onPress={() => onChange({ [which]: stepMinute(val, -1, other) })}
          style={styles.stepBtn}
        >
          <Text style={styles.stepBtnText}>−</Text>
        </Pressable>
        <Text testID={`quiet-${id}-value`} style={styles.stepValue} accessibilityLabel={`${label} ${formatMinute(val)}`}>
          {formatMinute(val)}
        </Text>
        <Pressable
          testID={`quiet-${id}-plus`}
          accessibilityRole="button"
          accessibilityLabel={`${label} 30 dakika geç`}
          disabled={locked}
          onPress={() => onChange({ [which]: stepMinute(val, 1, other) })}
          style={styles.stepBtn}
        >
          <Text style={styles.stepBtnText}>+</Text>
        </Pressable>
      </View>
    );
  };
  return (
    <View testID="quiet-hours" style={[{ paddingVertical: space(3), gap: space(2) }, styles.divider]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(3) }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={styles.title}>🌙 Sessiz Saatler</Text>
          <Text style={styles.desc}>
            Bu saatler arasında bildirim gelmez: maç başladı, alarmlar ve sabah özeti. Kaçan bildirim sonra gelmez.
          </Text>
          {on ? (
            // Tasarım tur 13 T13-1: özet `text` renginde, üstünde boşluk
            <Text testID="quiet-summary" style={[styles.desc, styles.quietSummary]}>
              {quietSummary(prefs.quiet_start, prefs.quiet_end)} · Türkiye saati
            </Text>
          ) : null}
        </View>
        <Switch
          testID="quiet-switch"
          accessibilityLabel="Sessiz Saatler"
          disabled={locked}
          value={on}
          onValueChange={(v) => onChange({ quiet_enabled: v })}
          trackColor={{ true: colors.live, false: colors.trackOff }}
          thumbColor={colors.text}
          ios_backgroundColor={colors.trackOff}
          {...(Platform.OS === 'web' ? ({ activeThumbColor: colors.text } as object) : null)}
        />
      </View>
      {on ? (
        <View style={{ gap: space(1) }}>
          {stepper('Başlangıç', 'quiet_start')}
          {stepper('Bitiş', 'quiet_end')}
        </View>
      ) : null}
    </View>
  );
}

/**
 * Sürüm/güncelleme bilgisi. expo-updates native modülü eski build'lerde (ör. önceki
 * development build) yoksa import hata fırlatır ve geliştirme modunda kırmızı hata ekranı
 * açılır (try/catch yakalasa bile). Bu yüzden önce hata fırlatmayan kontrol yapılır.
 */
function updateInfo(): string {
  if (!requireOptionalNativeModule('ExpoUpdates')) return '';
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- native modül olmayabilir
    const U = require('expo-updates') as typeof import('expo-updates');
    const when = U.isEmbeddedLaunch || !U.createdAt ? ' · uygulama içi sürüm' : ` · güncelleme ${U.createdAt.toLocaleDateString('tr-TR')}`;
    return `${U.channel ? ` · ${U.channel}` : ''}${when}`;
  } catch {
    return '';
  }
}

/** Onay: native'de Alert, web'de window.confirm */
function confirmAsync(title: string, message: string, ok: string): Promise<boolean> {
  if (Platform.OS === 'web') return Promise.resolve(globalThis.confirm?.(`${title}

${message}`) ?? false);
  return new Promise((resolve) =>
    Alert.alert(title, message, [
      { text: 'Vazgeç', style: 'cancel', onPress: () => resolve(false) },
      { text: ok, style: 'destructive', onPress: () => resolve(true) },
    ]),
  );
}

/** Hesap: kimlik, yasal metinler, hesap silme (Google Play şartı) */
function AccountCard() {
  const { refresh, purchasesEnabled } = usePremium();
  const [accountId, setAccountId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    dataSource
      .getAccountId()
      .then(setAccountId)
      .catch(() => {});
  }, []);

  const remove = async () => {
    const ok = await confirmAsync(
      'Hesabın silinsin mi?',
      "Pro aboneliğin, takiplerin, bildirim ayarların, asistan soruların, davet kodun, davet bilgin, kullanım günlerin ve Pro bekleme listesi kaydın kalıcı olarak silinir. Bu işlem geri alınamaz. Google Play aboneliğin varsa ayrıca Google Play'den iptal etmelisin.",
      'Hesabımı sil',
    );
    if (!ok) return;
    setDeleting(true);
    setMsg(null);
    try {
      await dataSource.deleteAccount();
      await refresh();
      resetInviteCache(); // yeni hesabın davet kodu / sayacı
      resetWaitlistCache(); // 0025: kayıt cascade ile silindi; yeni hesabın durumu
      setAccountId(await dataSource.getAccountId());
      setMsg('Hesabın silindi. Uygulamayı yeni, boş bir hesapla kullanmaya devam edebilirsin.');
    } catch (e) {
      setMsg(friendlyError(e, 'Hesap silinemedi. Tekrar dene.'));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Card>
      <CardTitle kicker="HESAP" title="Gizlilik ve hesap" />
      <Pressable accessibilityRole="link" onPress={() => router.push('/legal/privacy')} style={styles.linkRow}>
        <Text style={styles.title}>Gizlilik Politikası</Text>
        <Text style={styles.chev}>›</Text>
      </Pressable>
      <Pressable accessibilityRole="link" onPress={() => router.push('/legal/kvkk')} style={[styles.linkRow, styles.divider]}>
        <Text style={styles.title}>KVKK Aydınlatma Metni</Text>
        <Text style={styles.chev}>›</Text>
      </Pressable>
      {purchasesEnabled ? (
        // Pazarlama §4.3: "Abonelikleri yönet" Ayarlar'da (Google Play abonelik sayfası)
        <Pressable accessibilityRole="link" onPress={() => void openManageSubscriptions()} style={[styles.linkRow, styles.divider]}>
          <Text style={styles.title}>Abonelikleri yönet</Text>
          <Text style={styles.chev}>›</Text>
        </Pressable>
      ) : null}
      {accountId ? (
        <Text style={[styles.desc, styles.divider, { paddingTop: space(3) }]} selectable>
          Hesap kimliği: {accountId}
        </Text>
      ) : null}
      <Pressable
        accessibilityRole="button"
        disabled={deleting}
        onPress={remove}
        style={({ pressed }) => [styles.deleteBtn, (pressed || deleting) && { opacity: 0.7 }]}
      >
        {deleting ? <ActivityIndicator color={colors.danger} /> : <Text style={styles.deleteText}>Hesabımı sil</Text>}
      </Pressable>
      {msg ? <Text style={styles.desc}>{msg}</Text> : null}
      <Text style={[styles.desc, styles.divider, { paddingTop: space(3) }]}>
        Sürüm {Constants.expoConfig?.version ?? '—'}
        {updateInfo()}
      </Text>
    </Card>
  );
}

/** Takip edilen takımlar: maçları otomatik takibe alınır, "maç başladı" bildirimi gelir */
function FollowedTeams() {
  const { teams, toggleTeam } = useFollows();
  const list = [...teams.values()];
  return (
    <Card>
      <CardTitle kicker="TAKIMLARIM" title="Takip ettiğin takımlar" />
      {list.length ? (
        list.map((t, i) => (
          <View key={`${t.sport_type}:${t.team_id}`} style={[styles.row, i > 0 && styles.divider]}>
            <TeamLogo uri={t.team_logo} name={t.team_name} size={28} />
            <Text style={[styles.title, { flex: 1 }]}>
              {t.team_name} <Text style={styles.desc}>{t.sport_type === 'nba' ? 'NBA' : 'Futbol'}</Text>
            </Text>
            {/* Hata ekranın üstündeki FollowErrorNotice ile gösterilir (useFollows) */}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${t.team_name} takibini bırak`}
              onPress={() => toggleTeam(t).catch(() => {})}
              style={styles.removeBtn}
            >
              <Text style={styles.remove}>Bırak</Text>
            </Pressable>
          </View>
        ))
      ) : (
        <Text style={styles.desc}>Henüz takım takip etmiyorsun. Maç ekranında takım logosunun altındaki ☆ Takip et ile ekleyebilirsin.</Text>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  linkRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48, paddingVertical: space(3) },
  chev: { color: colors.textDim, fontSize: 22, fontWeight: '700' },
  deleteBtn: { marginTop: space(2), minHeight: 48, justifyContent: 'center', borderWidth: 1, borderColor: colors.danger, borderRadius: radius.md, paddingVertical: space(3), alignItems: 'center' },
  deleteText: { color: colors.danger, fontWeight: '800', fontSize: 14 },
  remove: { color: colors.danger, fontWeight: '800', fontSize: 13 },
  removeBtn: { minHeight: hit, minWidth: hit, alignItems: 'center', justifyContent: 'center' },
  content: { padding: space(4), gap: space(4), width: '100%', maxWidth: 720, alignSelf: 'center' },
  intro: { color: colors.textMuted, fontSize: 13, lineHeight: 19 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space(3), minHeight: 64, paddingVertical: space(3) },
  divider: { borderTopWidth: 1, borderTopColor: colors.border },
  title: { color: colors.text, fontWeight: '800', fontSize: 15 },
  desc: { color: colors.textMuted, fontSize: 12, lineHeight: 17 },
  titleSoon: { color: colors.textMuted },
  soon: { color: colors.warning, fontSize: 12, lineHeight: 17, fontWeight: '700' },
  error: { color: colors.danger, fontSize: 12, textAlign: 'center' },
  hiddenRow: { flexDirection: 'row', alignItems: 'center', gap: space(3), paddingTop: space(2) },
  hiddenName: { color: colors.text, fontSize: 15, fontWeight: '700' },
  unhideBtn: { minHeight: hit, minWidth: hit, justifyContent: 'center', paddingHorizontal: space(3), borderRadius: radius.pill, borderWidth: 1, borderColor: colors.borderStrong },
  unhideText: { color: colors.text, fontSize: 14, fontWeight: '700' },
  quietSummary: { color: colors.text, marginTop: space(1) },
  stepRow: { flexDirection: 'row', alignItems: 'center', gap: space(2) },
  stepLabel: { color: colors.textMuted, fontSize: 13, fontWeight: '700', flex: 1 },
  stepBtn: { minHeight: hit, minWidth: hit, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.borderStrong, borderRadius: radius.md },
  stepBtnText: { color: colors.text, fontSize: 18, fontWeight: '800' },
  stepValue: { color: colors.text, fontSize: 16, fontWeight: '800', minWidth: 56, textAlign: 'center', fontVariant: ['tabular-nums'] },
});
