import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, SectionList, StyleSheet, Text, TextInput, View, type ScrollViewInstance } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FollowErrorNotice } from '@/components/FollowErrorNotice';
import { FreshnessBanner } from '@/components/FreshnessBanner';
import { MatchRow } from '@/components/MatchRow';
import { NightRecapCard } from '@/components/nba/NbaRecapCard';
import { TeamWeekCard } from '@/components/TeamWeekCard';
import { ReferrerBanner } from '@/components/ReferrerBanner';
import { SegmentedTabs } from '@/components/SegmentedTabs';
import { SkeletonList } from '@/components/SkeletonList';
import { Badge, InfoStrip, maxFontScale, StateMessage } from '@/components/ui';
import { useApiPaid, useFixtureDaysAhead } from '@/hooks/useApiPaid';
import { usePremium } from '@/hooks/usePremium';
import { useFollows } from '@/hooks/useFollows';
import { useFreshness } from '@/hooks/useFreshness';
import { useMatches, type MatchFilter } from '@/hooks/useMatches';
import { useNightRecap } from '@/hooks/useNbaRecaps';
import { useTeamWeek } from '@/hooks/useTeamWeek';
import { refreshShowcase, useShowcase } from '@/hooks/useShowcase';
import { DAY_OFFSETS, dayLabel, dayOffsetsFor, type DayOffset } from '@/lib/days';
import { cacheLabel } from '@/lib/listCache';
import { filterSections, SEARCH_MAX_LEN, searchTokens } from '@/lib/search';
import { shouldShowOnboarding } from '@/lib/onboarding';
import { bannerBody, dismissKey, pickBannerShowcase } from '@/lib/showcase';
import { maybeAskForReview } from '@/lib/reviewPrompt';
import { STORE_MODE } from '@/lib/storeMode';
import { PREVIEW_MODE } from '@/lib/supabase';
import type { Sport } from '@/lib/types';
import { colors, hit, radius, space } from '@/theme';

const SPORTS: { key: Sport; label: string }[] = [
  { key: 'football', label: '⚽ Futbol' },
  { key: 'nba', label: '🏀 NBA' },
];

const FILTERS: { key: MatchFilter; label: string }[] = [
  { key: 'all', label: 'Tümü' },
  { key: 'live', label: 'Canlı' },
  { key: 'finished', label: 'Biten' },
  { key: 'followed', label: '★ Takip' },
];

/**
 * Başlık tarihi (T5-2). Önizlemede rozetle aynı satırı paylaşır: kısa biçim "Per 10 Ara". Mağaza ve üretim modunda
 * uzun biçim kalır: "10 Aralık Perşembe".
 */
function headerDate(d = new Date()): string {
  if (!PREVIEW_MODE || STORE_MODE) return d.toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' });
  // ICU tr-TR kısa biçimi "10 Ara Per" verir; tasarım sırası gün adı önde: "Per 10 Ara"
  try {
    const parts = new Intl.DateTimeFormat('tr-TR', { weekday: 'short', day: 'numeric', month: 'short' }).formatToParts(d);
    const get = (t: Intl.DateTimeFormatPartTypes) => parts.find((x) => x.type === t)?.value ?? '';
    return `${get('weekday')} ${get('day')} ${get('month')}`.trim();
  } catch {
    // formatToParts yoksa (eski Intl) kısa yerel biçim (Döngü 14 bulgu 3)
    return d.toLocaleDateString('tr-TR', { weekday: 'short', day: 'numeric', month: 'short' });
  }
}

export default function MatchesScreen() {
  const [sport, setSport] = useState<Sport>('football');
  const [filter, setFilter] = useState<MatchFilter>('all');
  // Tarih şeridi: Dün / Bugün / Yarın (ücretsiz API planı ±1 gün verir); ücretli futbol planı doğrulanınca
  // −1…+7 (0018). NBA ücretsiz kalır: hep ±1. Varsayılan Bugün.
  const [pickedDay, setDay] = useState<DayOffset>(0);
  const footballPaid = useApiPaid('football');
  const fixtureDays = useFixtureDaysAhead(footballPaid === true);
  const offsets = sport === 'football' ? dayOffsetsFor(footballPaid, fixtureDays) : DAY_OFFSETS;
  // Spor değişince (ör. futbolda +5 seçiliyken NBA) şeritte olmayan gün Bugün'e döner
  const day: DayOffset = offsets.includes(pickedDay) ? pickedDay : 0;
  const { followed, teams } = useFollows();
  const followSets = useMemo(() => ({ fixtures: followed, teams: new Set(teams.keys()) }), [followed, teams]);
  const { groups, liveCount, loading, error, refreshError, reload, all, cachedAt } = useMatches(
    sport,
    filter,
    followSets,
    day,
    offsets[offsets.length - 1],
  );
  // N1 veri tazelik şeridi: eşik seçili sporun planına göre (NBA ücretsiz; null = bilinmiyor → ücretsiz eşik)
  const nbaPaid = useApiPaid('nba');
  const fresh = useFreshness(all, sport, sport === 'football' ? footballPaid : nbaPaid);
  const { isPremium, isTestUser, purchasesEnabled } = usePremium();
  const canBuy = isTestUser || purchasesEnabled;
  // Pro satışta değil: test kullanıcısı dışında hap "yakında" der (fiyat/satın alma vaadi yok)
  const proLabel = isPremium ? '✦ PRO' : canBuy ? "Pro'ya geç" : '✦ Pro · yakında';
  const [refreshing, setRefreshing] = useState(false);
  // F2 AI vitrini: satır rozeti + ana ekran bandı (tasarım tur 4 C-3 / C-4)
  const showcase = useShowcase();
  // F1 "Gece ne oldu?": takip edilen NBA takımı gece oynadıysa, öğleye kadar listenin üstünde (tasarım tur 7)
  const dismissed = useDismissedShowcases(showcase.items.map((s) => s.fixture_id));
  const banner = pickBannerShowcase(showcase.items, { sport, day, filter, dismissed: dismissed.set, nowMs: showcase.nowMs });

  // F5: ilk açılışta takım seçimi bir kez (yerel bayrak; önizlemede yalnız ?onboarding=1)
  useEffect(() => {
    let alive = true;
    shouldShowOnboarding().then((show) => {
      if (alive && show) router.push('/welcome');
    });
    return () => {
      alive = false;
    };
  }, []);

  // P3 uygulama içi değerlendirme: ana ekran odaklanınca kural (reviewPolicy.ts) değerlendirilir; Android dışı / önizleme no-op
  // F1 "Gece ne oldu?" (Döngü 16 bulgu 3): NBA seçiliyken ekranın yüklü verisi (ek sorgu yok); yenileme ve odak
  // nightRefresh'i artırır → kart da tazelenir
  const [nightRefresh, setNightRefresh] = useState(0);
  const nbaOnScreen = useMemo(() => (sport === 'nba' && all ? [...all.values()] : null), [sport, all]);
  const night = useNightRecap(nbaOnScreen, nightRefresh);
  const showAllNba = useCallback(() => setSport('nba'), []);
  // bulgu 6: başlık öğesi her render'da yeniden kurulmaz; kart yalnız durum değişince çizilir
  // N4 (Döngü 37): liste araması — takım / lig / ülke adı, Türkçe karakter duyarsız; seçili gün + filtre içinde süzer
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const searching = searchOpen && searchTokens(query).length > 0;
  const shown = useMemo(() => (searchOpen ? filterSections(groups, query) : groups), [groups, query, searchOpen]);
  const closeSearch = () => {
    setSearchOpen(false);
    setQuery('');
  };
  // F15 (Döngü 36): "Takımının haftası" — seçili sporda takip edilen takım; yalnız Bugün şeridinde (push yok)
  const teamWeek = useTeamWeek(sport, teams, nightRefresh);
  const nightHeader = useMemo(
    () => (
      <View>
        <NightRecapCard state={night} onShowAll={showAllNba} />
        {day === 0 ? <TeamWeekCard state={teamWeek} /> : null}
      </View>
    ),
    [night, showAllNba, teamWeek, day],
  );

  useFocusEffect(
    useCallback(() => {
      void maybeAskForReview();
      refreshShowcase(); // F2: vitrin listesi (en çok 5 dk'da bir)
      setNightRefresh((n) => n + 1);
    }, []),
  );

  const onRefresh = async () => {
    setRefreshing(true);
    setNightRefresh((n) => n + 1);
    await reload();
    setRefreshing(false);
  };

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      {/* Tasarım tur 5 T5-2: iki satırlı başlık. 1. satır marka (flex: 1) + çark + Pro hapı; 2. satır tarih + ÖNİZLEME
          (flexWrap: büyük yazıda rozet tarihi kırpmak yerine alta iner). */}
      <View style={styles.header}>
        <View style={styles.headerTop}>
          <Text style={styles.brand} numberOfLines={1} {...maxFontScale(1.3)}>
            Skor<Text style={{ color: colors.live }}>+</Text>
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Bildirim ayarları"
            onPress={() => router.push('/settings')}
            style={styles.settingsBtn}
          >
            <Text style={styles.settingsIcon} {...maxFontScale(1.3)}>
              ⚙️
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={isPremium ? 'Pro üyelik: aktif' : canBuy ? "Pro'ya geç" : 'Pro, yakında'}
            hitSlop={4}
            onPress={() => router.push('/paywall')}
            style={[styles.proBtn, isPremium && { backgroundColor: colors.pro }]}
          >
            {/* x2 yazıda hap büyüyüp markayı ezmesin (T5-2): marka ile aynı 1.3 sınırı */}
            <Text style={[styles.proText, isPremium && { color: colors.onFill }]} numberOfLines={1} {...maxFontScale(1.3)}>
              {proLabel}
            </Text>
          </Pressable>
        </View>
        <View style={styles.dateRow}>
          <Text style={styles.date} numberOfLines={1}>
            {headerDate()}
          </Text>
          {/* ?store=1 (mağaza görseli): önizleme izleri gizlenir (bkz. lib/storeMode.ts) */}
          {PREVIEW_MODE && !STORE_MODE ? <Badge label="ÖNİZLEME" color={colors.warning} /> : null}
        </View>
      </View>

      <View style={styles.sport}>
        <SegmentedTabs items={SPORTS} value={sport} onChange={setSport} />
      </View>

      <DayStrip offsets={offsets} day={day} onChange={setDay} />

      <View style={styles.filters} accessibilityRole="tablist">
        {FILTERS.map((f) => {
          const active = f.key === filter;
          return (
            <Pressable
              key={f.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              accessibilityLabel={f.key === 'live' && liveCount ? `Canlı, ${liveCount} maç` : f.label.replace('★ ', '')}
              hitSlop={{ top: 2, bottom: 2 }}
              onPress={() => setFilter(f.key)}
              style={[styles.chip, active && styles.chipActive]}
            >
              {f.key === 'live' ? <View style={styles.chipDot} /> : null}
              <Text style={[styles.chipText, active && { color: colors.onFill }]}>
                {f.label}
                {f.key === 'live' && liveCount ? ` · ${liveCount}` : ''}
              </Text>
            </Pressable>
          );
        })}
        <Pressable
          testID="search-toggle"
          accessibilityRole="button"
          accessibilityLabel={searchOpen ? 'Aramayı kapat' : 'Maç ara'}
          accessibilityState={{ expanded: searchOpen }}
          aria-expanded={searchOpen}
          hitSlop={{ top: 2, bottom: 2 }}
          onPress={() => (searchOpen ? closeSearch() : setSearchOpen(true))}
          style={[styles.chip, styles.searchChip, searchOpen && styles.chipActive]}
        >
          <Text style={[styles.chipText, searchOpen && { color: colors.onFill }]} {...maxFontScale(1.3)}>
            🔍
          </Text>
        </Pressable>
      </View>

      {searchOpen ? (
        <View style={styles.searchRow}>
          <TextInput
            testID="search-input"
            value={query}
            onChangeText={setQuery}
            placeholder="Takım ya da lig ara"
            placeholderTextColor={colors.textDim}
            accessibilityLabel="Takım ya da lig ara"
            autoFocus
            autoCorrect={false}
            autoCapitalize="none"
            returnKeyType="search"
            maxLength={SEARCH_MAX_LEN}
            style={styles.searchInput}
            {...maxFontScale(1.3)}
          />
          {query ? (
            <Pressable
              testID="search-clear"
              accessibilityRole="button"
              accessibilityLabel="Aramayı temizle"
              onPress={() => setQuery('')}
              style={({ pressed }) => [styles.searchClear, pressed && { opacity: 0.7 }]}
            >
              <Text style={styles.searchClearText} {...maxFontScale(1.3)}>
                ✕
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {filter === 'live' ? (
        // Pazarlama Sürüm 3 §7: futbol metni YALNIZ ücretli plan doğrulanınca F1 aşamasına geçer (dakika rakamı yok);
        // NBA ücretsiz kalır (~30 dk). İki spor tek cümlede birleşmez: not seçili sporu anlatır.
        <Text style={styles.freshNote}>
          {sport === 'football' && footballPaid === true
            ? 'ⓘ Futbolda maç sırasında skorlar sık güncellenir; her maçta son güncelleme saati yazar.'
            : 'ⓘ Ücretsiz veri kaynağı nedeniyle canlı skorlar ~30 dk aralıkla güncellenir; her maçta son güncelleme saati yazar.'}
        </Text>
      ) : null}

      {banner ? (
        // Filtre çiplerinin / tazelik notunun altında, önizleme ve hata bantlarından önce (C-3)
        <InfoStrip
          tone="pro"
          style={styles.refreshNotice}
          title="Haftanın açık AI analizi"
          body={bannerBody(banner)}
          pressLabel={`Haftanın açık AI analizi: ${banner.home_team} – ${banner.away_team}, herkese açık. AI analizini aç`}
          onPress={() => router.push({ pathname: '/match/[id]', params: { id: String(banner.fixture_id), tab: 'ai' } })}
          onClose={() => dismissed.dismiss(banner.fixture_id)}
        />
      ) : null}

      {PREVIEW_MODE && !STORE_MODE ? <PreviewBanner /> : null}

      <FollowErrorNotice />

      {/* Döngü 11: Install Referrer davet kodu önerisi (onay Ayarlar'da) */}
      <ReferrerBanner />

      {refreshError && !loading ? (
        // Arka plan yenilemesi başarısız: yüklü liste kalır, üstünde kısa uyarı (sonraki başarılı yüklemede kalkar)
        <InfoStrip
          style={styles.refreshNotice}
          title="Liste yenilenemedi"
          body="Son yüklenen maçlar gösteriliyor. Aşağı çekerek tekrar dene."
        />
      ) : fresh.visible && fresh.freshness && !loading && cachedAt === null ? (
        // N3: önbellekten gösterilirken şerit yok (etiket "eski veri" der; ağ yanıtından sonra N1 yeniden değerlendirilir)
        // N1 (Döngü 27): kaynak gecikince dürüst durum; yenileme hatası varken görünmez (tek şerit kuralı)
        <FreshnessBanner style={styles.refreshNotice} freshness={fresh.freshness} nowMs={fresh.nowMs} onClose={fresh.dismiss} />
      ) : null}

      {cachedAt !== null && !loading ? (
        // N3 (Döngü 28): ağ yanıtı gelene kadar son başarılı liste; ilk başarılı yüklemede kalkar
        <Text
          testID="cache-label"
          style={styles.cacheLabel}
          accessibilityLabel={`Önbellekteki liste gösteriliyor, ${cacheLabel(cachedAt, fresh.nowMs).replace('önbellek · ', '')} kaydı. Güncel liste yükleniyor.`}
          {...maxFontScale(1.3)}
        >
          {cacheLabel(cachedAt, fresh.nowMs)}
        </Text>
      ) : null}

      {loading ? (
        // İlk yükleme / gün-spor değişimi (veri yok): listenin şekli (tasarım tur 3 §D-1). Çekerek yenileme ayrı.
        <SkeletonList sport={sport} />
      ) : error ? (
        // Hata çıkmaz sokak olmasın: buton + çekip yenileme (uygulama öne gelince de otomatik denenir)
        <ScrollView
          contentContainerStyle={styles.errorBox}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.live} />}
        >
          <Text style={styles.errorIcon}>⚠</Text>
          <Text style={styles.errorTitle}>Maçlar yüklenemedi</Text>
          <Text style={styles.errorText} accessibilityRole="alert">
            {error}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Maçları yeniden yükle"
            disabled={refreshing}
            onPress={onRefresh}
            style={({ pressed }) => [styles.retryBtn, (pressed || refreshing) && { opacity: 0.7 }]}
          >
            {refreshing ? <ActivityIndicator color={colors.onFill} size="small" /> : <Text style={styles.retryText}>Tekrar dene</Text>}
          </Pressable>
          <Text style={styles.errorHint}>Aşağı çekerek de yenileyebilirsin.</Text>
        </ScrollView>
      ) : (
        <SectionList
          sections={shown}
          keyExtractor={(m) => String(m.fixture_id)}
          renderItem={({ item }) => <MatchRow match={item} showcase={showcase.ids.has(item.fixture_id)} cached={cachedAt !== null} />}
          renderSectionHeader={({ section }) => (
            <View style={styles.leagueHeader}>
              <Text style={styles.leagueName}>{section.league_name}</Text>
              {section.league_country ? <Text style={styles.leagueCountry}>{section.league_country}</Text> : null}
            </View>
          )}
          ItemSeparatorComponent={() => <View style={styles.sep} />}
          // Lig grubu kartı alt köşelerde de yuvarlak kapanır
          renderSectionFooter={() => <View style={styles.leagueFooter} />}
          stickySectionHeadersEnabled={false}
          ListHeaderComponent={nightHeader}
          contentContainerStyle={styles.list}
          ListEmptyComponent={
            searching ? (
              <StateMessage
                title={`“${query.trim()}” için maç bulunamadı`}
                body={`Takım ya da lig adını kontrol et. Arama yalnız ${dayLabel(day).title.toLocaleLowerCase('tr')} listesinde ve seçili filtrede yapılır.`}
                action="Aramayı temizle"
                primary={false}
                onAction={() => setQuery('')}
              />
            ) : filter === 'followed' ? (
              <StateMessage title="Takip ettiğin maç yok" body="🔔 zil veya ☆ Takip et ile ekleyebilirsin." />
            ) : filter === 'live' && cachedAt !== null ? (
              // Döngü 30 (test-raporu Döngü 22 bulgu 4): önbellekte canlı durum bilinmez → "maç yok" denmez
              <StateMessage title="Güncel durum yükleniyor" body="Canlı maçlar bağlantı kurulunca görünür." />
            ) : filter === 'live' ? (
              <StateMessage
                title={day === 0 ? 'Şu an canlı maç yok' : `${dayLabel(day).title} için canlı maç yok`}
                action="Tüm maçlar"
                primary={false}
                onAction={() => setFilter('all')}
              />
            ) : (
              <StateMessage
                title={`${dayLabel(day).title} için bu filtrede maç yok.`}
                action={filter !== 'all' ? 'Tüm maçlar' : undefined}
                primary={false}
                onAction={filter !== 'all' ? () => setFilter('all') : undefined}
              />
            )
          }
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.live} />}
        />
      )}
    </SafeAreaView>
  );
}

/**
 * Tarih şeridi. 3 gün (ücretsiz plan / NBA): eşit genişlikte tek satır (eskisiyle aynı).
 * 9 gün (ücretli futbol): yatay kaydırılır; seçili gün görünür alana kaydırılır.
 */
function DayStrip({ offsets, day, onChange }: { offsets: DayOffset[]; day: DayOffset; onChange: (d: DayOffset) => void }) {
  const scroll = useRef<ScrollViewInstance>(null);
  const xs = useRef(new Map<DayOffset, number>());
  const wide = offsets.length > 3;
  useEffect(() => {
    if (!wide) return;
    const x = xs.current.get(day);
    if (x != null) scroll.current?.scrollTo({ x: Math.max(0, x - space(4)), animated: true });
  }, [day, wide]);
  const items = offsets.map((d) => {
    const active = d === day;
    const { title, sub } = dayLabel(d);
    return (
      <Pressable
        key={d}
        accessibilityRole="tab"
        accessibilityState={{ selected: active }}
        accessibilityLabel={`${title}, ${sub}`}
        onPress={() => onChange(d)}
        onLayout={wide ? (e) => xs.current.set(d, e.nativeEvent.layout.x) : undefined}
        style={[styles.dayBtn, wide && styles.dayBtnWide, active && styles.dayBtnActive]}
      >
        <Text style={[styles.dayTitle, active && { color: colors.live }]}>{title}</Text>
        <Text style={styles.daySub}>{sub}</Text>
      </Pressable>
    );
  });
  if (!wide) {
    return (
      <View style={styles.days} accessibilityRole="tablist">
        {items}
      </View>
    );
  }
  return (
    <ScrollView
      ref={scroll}
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityRole="tablist"
      style={styles.daysScroll}
      contentContainerStyle={styles.days}
    >
      {items}
    </ScrollView>
  );
}

/** Önizleme kipi uyarısı: tek satır + "Ayrıntı" aç/kapa (tasarım tur 1 madde 21; liste aşağı itilmesin) */
/**
 * F2: kapatılan vitrin bantları (AsyncStorage `skor.showcase.dismissed.<fixture_id>`, maç bazında; try/catch —
 * depolama yoksa bant yalnız bu oturumda kapalı kalır).
 */
function useDismissedShowcases(ids: number[]) {
  const [set, setSet] = useState<ReadonlySet<number>>(new Set());
  const key = ids.join(',');
  useEffect(() => {
    if (!key) return;
    let alive = true;
    const list = key.split(',').map(Number);
    AsyncStorage.multiGet(list.map(dismissKey))
      .then((rows) => {
        const hit = list.filter((_, i) => rows[i]?.[1] === '1');
        if (alive && hit.length) setSet((prev) => new Set([...prev, ...hit]));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [key]);
  const dismiss = useCallback((id: number) => {
    setSet((prev) => new Set([...prev, id]));
    AsyncStorage.setItem(dismissKey(id), '1').catch(() => {});
  }, []);
  return { set, dismiss };
}

function PreviewBanner() {
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.previewBanner}>
      <View style={styles.previewRow}>
        <Text style={styles.previewTitle}>⚠ Örnek veri · gerçek maç değil</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          accessibilityLabel={open ? 'Önizleme açıklamasını gizle' : 'Önizleme açıklamasını göster'}
          hitSlop={{ top: 13, bottom: 13, left: 8, right: 8 }} // 18 pt metin + 26 = 44 pt
          onPress={() => setOpen((v) => !v)}
        >
          <Text style={styles.previewMore}>{open ? 'Gizle' : 'Ayrıntı'}</Text>
        </Pressable>
      </View>
      {open ? (
        <Text style={styles.previewText}>
          Takımlar, skorlar ve dakikalar arayüzü denemek için uydurulmuştur. Gerçek canlı maçlar Supabase ve API-Football
          bağlantısı kurulunca gelir.
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  header: { paddingHorizontal: space(4), paddingTop: space(2), paddingBottom: space(3) },
  headerTop: { flexDirection: 'row', alignItems: 'center', gap: space(2) },
  brand: { flex: 1, color: colors.text, fontSize: 28, fontWeight: '900', letterSpacing: -0.5 },
  dateRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space(2), rowGap: space(1), marginTop: space(1) },
  date: { flexShrink: 0, color: colors.textMuted, fontSize: 13 },
  settingsBtn: { width: hit, height: hit, alignItems: 'center', justifyContent: 'center' },
  settingsIcon: { fontSize: 18 },
  proBtn: {
    minHeight: 36,
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.pro,
    borderRadius: radius.pill,
    paddingHorizontal: space(3),
  },
  proText: { color: colors.pro, fontWeight: '800', fontSize: 13 },
  sport: { paddingHorizontal: space(4), paddingBottom: space(3) },
  days: { flexDirection: 'row', gap: space(2), paddingHorizontal: space(4), paddingBottom: space(3) },
  dayBtn: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', paddingVertical: space(1.5), borderRadius: radius.md, borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.surface },
  // Kaydırılan şerit: sabit genişlik (flex: 1 yatay ScrollView'da çalışmaz); büyük yazıda genişler
  dayBtnWide: { flex: 0, minWidth: 64, paddingHorizontal: space(2) },
  // flexShrink 0: alttaki uzun içerik (iskelet, liste) yatay şeridi sıfır yüksekliğe ezmesin
  daysScroll: { flexGrow: 0, flexShrink: 0 },
  dayBtnActive: { borderColor: colors.live, backgroundColor: colors.liveGlow },
  dayTitle: { color: colors.text, fontWeight: '800', fontSize: 13 },
  daySub: { color: colors.textMuted, fontSize: 11, marginTop: 1 },
  cacheLabel: {
    alignSelf: 'flex-start',
    marginHorizontal: space(4),
    marginBottom: space(2),
    paddingHorizontal: space(2),
    paddingVertical: 2,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.textMuted,
    fontSize: 12,
    lineHeight: 17,
    fontVariant: ['tabular-nums'],
  },
  freshNote: { color: colors.textMuted, fontSize: 12, lineHeight: 17, paddingHorizontal: space(4), paddingBottom: space(3) },
  // Büyük sistem yazı tipinde dar ekranda taşmasın
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: space(2), paddingHorizontal: space(4), paddingBottom: space(3) },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, paddingHorizontal: space(3.5), paddingVertical: space(2), borderRadius: radius.pill, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.borderStrong },
  chipActive: { backgroundColor: colors.text, borderColor: colors.text },
  chipDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.live },
  chipText: { color: colors.text, fontWeight: '700', fontSize: 13 },
  searchChip: { minWidth: hit, justifyContent: 'center', paddingHorizontal: space(3) },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: space(2), marginHorizontal: space(4), marginBottom: space(3), paddingLeft: space(3), minHeight: hit, borderRadius: radius.md, borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.surface },
  searchInput: { flex: 1, minHeight: hit, color: colors.text, fontSize: 15 },
  searchClear: { width: hit, height: hit, alignItems: 'center', justifyContent: 'center' },
  searchClearText: { color: colors.textMuted, fontSize: 16, fontWeight: '700' },
  list: { paddingHorizontal: space(4), paddingBottom: space(10) },
  leagueHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: space(2),
    backgroundColor: colors.surface,
    paddingHorizontal: space(4),
    paddingTop: space(3),
    paddingBottom: space(2),
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  leagueName: { color: colors.text, fontWeight: '800', fontSize: 14 },
  leagueCountry: { color: colors.textMuted, fontSize: 12 },
  sep: { height: 1, backgroundColor: colors.border },
  leagueFooter: {
    height: space(2),
    backgroundColor: colors.surface,
    borderBottomLeftRadius: radius.lg,
    borderBottomRightRadius: radius.lg,
    marginBottom: space(3),
  },
  // Tasarım B-5: önizleme bandından ayrışsın; sol 3 px turuncu şerit, nötr zemin, başlık + açıklama
  refreshNotice: { marginHorizontal: space(4), marginBottom: space(3) },
  errorBox: { alignItems: 'center', gap: space(3), paddingTop: space(10), paddingHorizontal: space(6), paddingBottom: space(10) },
  errorIcon: { fontSize: 28, color: colors.warning },
  errorTitle: { color: colors.text, fontSize: 17, lineHeight: 22, fontWeight: '800', textAlign: 'center' },
  errorText: { color: colors.textMuted, textAlign: 'center', lineHeight: 20, fontSize: 14 },
  errorHint: { color: colors.textDim, textAlign: 'center', lineHeight: 17, fontSize: 12 },
  retryBtn: {
    minWidth: 160,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.live,
    borderRadius: radius.md,
    paddingHorizontal: space(5),
    marginTop: space(1),
  },
  retryText: { color: colors.onFill, fontWeight: '800', fontSize: 15 },
  previewBanner: {
    marginHorizontal: space(4),
    marginBottom: space(3),
    padding: space(3),
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.warning,
    backgroundColor: 'rgba(255,162,58,0.08)',
    gap: 2,
  },
  previewRow: { flexDirection: 'row', alignItems: 'center', gap: space(2), minHeight: 28 },
  previewTitle: { flex: 1, color: colors.warning, fontWeight: '800', fontSize: 13 },
  previewMore: { color: colors.accent, fontWeight: '700', fontSize: 13 },
  previewText: { color: colors.textMuted, fontSize: 12, lineHeight: 17 },
});
