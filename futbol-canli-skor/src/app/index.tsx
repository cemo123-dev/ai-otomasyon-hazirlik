import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, useFocusEffect } from 'expo-router';
import { Linking } from 'react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, SectionList, StyleSheet, Text, TextInput, type TextStyle, View, type ScrollViewInstance } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FollowErrorNotice } from '@/components/FollowErrorNotice';
import { FreshnessBanner } from '@/components/FreshnessBanner';
import { LeagueHeader, LeagueMenu, type LeagueMenuTarget } from '@/components/LeagueHeader';
import { MatchRow } from '@/components/MatchRow';
import { BackupInfo } from '@/components/BackupInfo';
import { dataSource } from '@/lib/data';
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
import { useLeaguePrefs } from '@/hooks/useLeaguePrefs';
import { useMatches, type MatchFilter } from '@/hooks/useMatches';
import { useNightRecap } from '@/hooks/useNbaRecaps';
import { useTeamWeek } from '@/hooks/useTeamWeek';
import { refreshShowcase, useShowcase } from '@/hooks/useShowcase';
import { clockTime, DAY_OFFSETS, dayKeyFromToday, dayLabel, dayOffsetsFor, istanbulDayKey, type DayOffset } from '@/lib/days';
import { followsMatch, nearestFollow } from '@/lib/followSchedule';
import { applyLeaguePrefs, leagueId, type LeagueRef } from '@/lib/leaguePrefs';
import { cacheLabel } from '@/lib/listCache';
import { filterSections, SEARCH_MAX_LEN, searchCounts, searchTokens } from '@/lib/search';
import { shouldShowOnboarding } from '@/lib/onboarding';
import { mergeCentre } from '@/lib/centreFeed';
import { bannerBody, dismissKey, pickBannerShowcase } from '@/lib/showcase';
import { maybeAskForReview } from '@/lib/reviewPrompt';
import { STORE_MODE } from '@/lib/storeMode';
import { PREVIEW_MODE } from '@/lib/supabase';
import { isLive, type Match, type Sport } from '@/lib/types';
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
  const centre = process.env.EXPO_PUBLIC_LIVE_CENTRE_URL;
  const liveUrl = centre?.startsWith('https://') ? centre : 'https://skorplus-canli.expo.app/';
  function selectDay(next: DayOffset) {
    setDay(next);
    if ((next !== 0 && filter === 'live') || (next > 0 && filter === 'finished')) {
      setFilter('all');
    }
  }
  const footballPaid = useApiPaid('football');
  const fixtureDays = useFixtureDaysAhead(footballPaid === true);
  const offsets = sport === 'football' ? dayOffsetsFor(footballPaid, fixtureDays) : DAY_OFFSETS;
  // Spor değişince (ör. futbolda +5 seçiliyken NBA) şeritte olmayan gün Bugün'e döner
  const day: DayOffset = offsets.includes(pickedDay) ? pickedDay : 0;
  const { followed, teams } = useFollows();
  const followSets = useMemo(() => ({ fixtures: followed, teams: new Set(teams.keys()) }), [followed, teams]);
  const { groups, liveCount, loading, error, refreshError, reload, all, cachedAt, today } = useMatches(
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
  const canPickTeams = PREVIEW_MODE || (sport === 'football' && !!all &&
    [...all.values()].some(m => m.home_team_id != null || m.away_team_id != null));
  useEffect(() => {
    if (!canPickTeams) return;
    let alive = true;
    shouldShowOnboarding().then((show) => {
      if (alive && show) router.push('/welcome');
    });
    return () => {
      alive = false;
    };
  }, [canPickTeams]);

  // P3 uygulama içi değerlendirme: ana ekran odaklanınca kural (reviewPolicy.ts) değerlendirilir; Android dışı / önizleme no-op
  // F1 "Gece ne oldu?" (Döngü 16 bulgu 3): NBA seçiliyken ekranın yüklü verisi (ek sorgu yok); yenileme ve odak
  // nightRefresh'i artırır → kart da tazelenir
  const [nightRefresh, setNightRefresh] = useState(0);
  const nbaOnScreen = useMemo(() => (sport === 'nba' && all ? [...all.values()] : null), [sport, all]);
  const night = useNightRecap(nbaOnScreen, nightRefresh);

  // bulgu 6: başlık öğesi her render'da yeniden kurulmaz; kart yalnız durum değişince çizilir
  // N4 (Döngü 37): liste araması — takım / lig / ülke adı, Türkçe karakter duyarsız; seçili gün + filtre içinde süzer
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const searching = searchOpen && searchTokens(query).length > 0;
  // N6 (Döngü 40): lig sabitle / gizle. Sabit / gizli yoksa aynı dizi (varsayılan sıra). Gizli ligde takip edilen maç
  // yine görünür; arama gizli ligleri de bulur ("gizli lig" etiketi). Kararlar: lib/leaguePrefs.ts
  const leagues = useLeaguePrefs();
  const arranged = useMemo(() => {
    return applyLeaguePrefs(groups, leagues.prefs, sport, (m: (typeof groups)[number]['data'][number]) => followsMatch(m, followSets), searching);
  }, [groups, leagues.prefs, sport, followSets, searching]);
  const shown = useMemo(() => (searchOpen ? filterSections(arranged.groups, query) : arranged.groups), [arranged, query, searchOpen]);
  const nextFollow = useMemo(() => {
    if (filter !== 'followed' || searching || shown.length || !all) return null;
    const days = new Map(offsets.map(d => [dayKeyFromToday(d, fresh.nowMs), d]));
    return nearestFollow(all.values(), followSets, days, istanbulDayKey, fresh.nowMs);
  }, [filter, searching, shown.length, all, offsets, followSets, fresh.nowMs]);
  const hasTeam = [...teams.values()].some(t => t.sport_type === sport);
  const alternatives = useMemo(() => {
    if (!searching || shown.length || !all) return [];
    const counts = searchCounts(all.values(), query, today, istanbulDayKey, isLive);
    const noon = Date.parse(`${today}T12:00:00+03:00`);
    return [day, ...offsets.filter(d => d !== day)].flatMap(d => {
      if (day === d && filter === 'all') return [];
      const n = counts.get(dayKeyFromToday(d, noon));
      if (!n) return [];
      const label = dayLabel(d, noon);
      return [{ d, n, title: d > 1 ? label.sub : label.title }];
    });
  }, [searching, shown.length, all, query, today, day, offsets, filter]);
  const [menu, setMenu] = useState<LeagueMenuTarget | null>(null);
  const [backupId, setBackupId] = useState<number | null>(null);
  const backupMatch = backupId == null ? null : all?.get(backupId);
  const [justHidden, setJustHidden] = useState<LeagueRef | null>(null);
  const closeSearch = useCallback(() => {
    setSearchOpen(false);
    setQuery('');
  }, [setSearchOpen, setQuery]);
  const showAllNba = useCallback(() => {
    setSport('nba');
    setDay(0);
    setFilter('all');
    closeSearch();
  }, [closeSearch]);
  // F15 (Döngü 36): "Takımının haftası" — seçili sporda takip edilen takım; yalnız Bugün şeridinde (push yok)
  const teamWeek = useTeamWeek(sport, teams, nightRefresh);
  const nightHeader = useMemo(
    () => searching ? undefined : (
      <View>
        <NightRecapCard state={night} onShowAll={showAllNba} />
        {day === 0 ? <TeamWeekCard state={teamWeek} /> : null}
      </View>
    ),
    [night, showAllNba, teamWeek, day, searching],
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
        <View testID="header-top" style={styles.headerTop}>
          {/* T17-1 (Döngü 38): 🔍 başlığa gelince 320 px x1.3'te marka "S…" kırpılıyordu → marka yazısı logo gibi sabit (x1) */}
          <Text testID="brand" style={styles.brand} numberOfLines={1} {...maxFontScale(1)}>
            Skor<Text style={{ color: colors.live }}>+</Text>
          </Text>
          {/* T17-1 (Döngü 38): 🔍 filtre satırından başlığa taşındı (320/360 px'te filtre satırı tek satır kalsın) */}
          <Pressable
            testID="search-toggle"
            accessibilityRole="button"
            accessibilityLabel={searchOpen ? 'Aramayı kapat' : 'Maç ara'}
            accessibilityState={{ expanded: searchOpen }}
            aria-expanded={searchOpen}
            onPress={() => (searchOpen ? closeSearch() : setSearchOpen(true))}
            style={[styles.settingsBtn, searchOpen && styles.searchBtnActive]}
          >
            {/* T18-2 (Döngü 39): ✕ emoji değil düz glif → renk verilmezse koyu dairede siyah kalıyordu; text rengi */}
            <Text testID="search-toggle-icon" style={[styles.settingsIcon, searchOpen && styles.searchCloseIcon]} {...maxFontScale(1.3)}>
              {searchOpen ? '✕' : '🔍'}
            </Text>
          </Pressable>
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
            {/* x2 yazıda hap büyüyüp markayı ezmesin (T5-2). T17-1 (Döngü 38): 🔍 eklenince sınır 1.15 (320 px x1.3'te marka sığsın) */}
            <Text style={[styles.proText, isPremium && { color: colors.onFill }]} numberOfLines={1} {...maxFontScale(1.15)}>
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

      {/* T17-3 (Döngü 38): arama açıkken gün şeridi ve filtre çipleri gizlenir (klavye açıkken sonuç alanı büyür);
          arama seçili gün + filtre içinde sürer, kutunun altındaki not bunu söyler */}
      {searchOpen ? null : <DayStrip offsets={offsets} day={day} onChange={selectDay} />}

      {searchOpen ? null : (
        <View testID="filter-row" style={styles.filters} accessibilityRole="tablist">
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
                <Text style={[styles.chipText, active && { color: colors.onFill }]} {...maxFontScale(1.1)}>
                  {f.label}
                  {f.key === 'live' && liveCount ? ` · ${liveCount}` : ''}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}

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

      {searchOpen ? (
        <Text testID="search-scope" style={styles.searchScope} {...maxFontScale(1.3)}>
          {dayLabel(day).title} · {FILTERS.find((f) => f.key === filter)?.label.replace('★ ', '') ?? ''} listesinde aranıyor
        </Text>
      ) : null}

      {!searchOpen ? (
        <Pressable testID="archive-open" accessibilityRole="button" style={styles.archive}
          onPress={() => router.push({ pathname: '/archive', params: { sport } })}>
          <Text style={styles.undoBtnText}>Geçmiş maç sonuçları →</Text>
        </Pressable>
      ) : null}
      {liveUrl && sport === 'football' && filter === 'live' && !searchOpen && day === 0 ? (
        <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(liveUrl)}
          style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: space(4) }}>
          <Text style={{ color: colors.live, fontWeight: '700' }}>Canlı maç merkezini aç ↗</Text>
        </Pressable>
      ) : null}
      {filter === 'live' && !searchOpen ? (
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
        <FreshnessBanner backup={shown.some(group => group.data.some(m => !!m.backup_source))}
          style={styles.refreshNotice} freshness={fresh.freshness} nowMs={fresh.nowMs} onClose={fresh.dismiss} />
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
        <>
          {justHidden ? (
            <View testID="league-hidden-undo" style={styles.undo}>
              <Text style={styles.undoText} numberOfLines={2} {...maxFontScale(1.3)}>
                “{justHidden.name}” gizlendi. Takip ettiğin maçlar yine görünür.
              </Text>
              <Pressable
                testID="league-hidden-undo-btn"
                accessibilityRole="button"
                accessibilityLabel={`${justHidden.name} gizlemesini geri al`}
                onPress={() => {
                  leagues.unhide(justHidden.id);
                  setJustHidden(null);
                }}
                style={({ pressed }) => [styles.undoBtn, pressed && { opacity: 0.7 }]}
              >
                <Text style={styles.undoBtnText} {...maxFontScale(1.3)}>
                  Geri al
                </Text>
              </Pressable>
            </View>
          ) : null}
          {menu ? (
            <LeagueMenu
              target={menu}
              onClose={() => setMenu(null)}
              onPin={() => {
                leagues.togglePin(menu);
                setMenu(null);
              }}
              onHide={() => {
                leagues.hide(menu);
                setJustHidden(menu);
                setMenu(null);
              }}
              onUnhide={() => {
                leagues.unhide(menu.id);
                if (justHidden?.id === menu.id) setJustHidden(null);
                setMenu(null);
              }}
            />
          ) : null}
          <SectionList
            keyboardShouldPersistTaps="handled"
            sections={shown}
            keyExtractor={(m) => String(m.fixture_id)}
            renderItem={({ item }) => <MatchRow match={item} onBackup={setBackupId} showcase={showcase.ids.has(item.fixture_id)} cached={cachedAt !== null} />}
            renderSectionHeader={({ section }) => (
              <LeagueHeader
                name={section.league_name}
                country={section.league_country}
                pinned={section.pinned}
                hiddenLeague={section.hiddenLeague}
                onMenu={() =>
                  setMenu({
                    id: leagueId(sport, section.league_country, section.league_name),
                    name: section.league_name,
                    country: section.league_country,
                    pinned: !!section.pinned,
                    hidden: !!section.hiddenLeague,
                  })
                }
              />
            )}
            ItemSeparatorComponent={() => <View style={styles.sep} />}
            // Lig grubu kartı alt köşelerde de yuvarlak kapanır
            renderSectionFooter={() => <View style={styles.leagueFooter} />}
            stickySectionHeadersEnabled={false}
            ListHeaderComponent={nightHeader}
            ListFooterComponent={
              arranged.hiddenCount > 0 ? (
                <Pressable
                  testID="hidden-leagues-note"
                  accessibilityRole="button"
                  accessibilityHint="Ayarları açar; gizlenen ligleri geri alabilirsin"
                  onPress={() => router.push('/settings')}
                  style={({ pressed }) => [styles.hiddenNote, pressed && { opacity: 0.7 }]}
                >
                  <Text style={styles.hiddenNoteText} {...maxFontScale(1.3)}>
                    {arranged.hiddenCount} lig gizli · Ayarlar’da geri alabilirsin
                  </Text>
                </Pressable>
              ) : undefined
            }
            contentContainerStyle={styles.list}
            ListEmptyComponent={
              alternatives.length ? (
                <View style={styles.suggestions}>
                  <Text style={styles.suggestionTitle} accessibilityLiveRegion="polite">
                    Seçili listede sonuç yok. Tüm maçlarda bulduk.
                  </Text>
                  {alternatives.map(({ d, n, title }) => (
                    <Pressable key={d} testID={`search-day-${d}`} accessibilityRole="button"
                      accessibilityLabel={`${title}, ${n} maç. Tümü filtresinde göster`}
                      onPress={() => { setDay(d); setFilter('all'); }}
                      style={({ pressed }) => [styles.suggestion, pressed && { opacity: 0.7 }]}>
                      <Text style={styles.suggestionText}>{title} · {n} maç</Text>
                      <Text style={styles.undoBtnText}>Göster →</Text>
                    </Pressable>
                  ))}
                </View>
              ) : searching ? (
                <StateMessage
                  title={`“${query.trim()}” için maç bulunamadı`}
                  body="Yüklü günlerde eşleşme yok. Takım ya da lig adını kontrol et."
                  action="Aramayı temizle"
                  primary={false}
                  onAction={() => setQuery('')}
                />
              ) : !searchOpen && !groups.length && !loading && !error && cachedAt === null && filter !== 'followed' &&
                  (day === -1 || (day === 0 && fresh.freshness?.stale)) ? (
                <LatestResults key={sport} sport={sport} day={day} now={fresh.nowMs} matches={all}
                  onAll={filter === 'all' ? undefined : () => setFilter('all')} />
              ) : filter === 'followed' ? (
                nextFollow ? (
                  <StateMessage
                    title="Sıradaki takip ettiğin maç"
                    body={`${nextFollow.match.home_team} – ${nextFollow.match.away_team}\n${dayLabel(nextFollow.day, fresh.nowMs).sub} · ${clockTime(nextFollow.match.kickoff_at)}${cachedAt ? ' · önbellekten' : ''}`}
                    action="Maç gününe git"
                    onAction={() => setDay(nextFollow.day)}
                  />
                ) : (
                  <StateMessage
                    title={hasTeam ? 'Bu gün için listede maç görünmüyor' : 'Takip ettiğin maç yok'}
                    body={hasTeam ? 'Takımların takipte. Diğer günlere de bakabilirsin.' : 'Takımını seçerek maçlarını burada görebilirsin.'}
                    action={hasTeam ? 'Başka takım seç' : 'Takım seç'}
                    onAction={() => router.push({ pathname: '/welcome', params: { sport, entry: 'follow' } })}
                  />
                )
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
        </>
      )}
      {backupMatch?.backup_source ? <BackupInfo match={backupMatch} onClose={() => setBackupId(null)} /> : null}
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

function LatestResults({ sport, day, now, onAll, matches }: {
  matches: Map<number, Match> | null;
  sport: Sport; day: DayOffset; now: number; onAll?: () => void;
}) {
  const [archive, setRows] = useState<Match[] | null>(null);
  const [source, setSource] = useState<Match | null>(null);
  const selected = dayKeyFromToday(day, now);
  useEffect(() => {
    let active = true;
    dataSource.listArchive(sport, 0, 6).then(page => {
      if (active) setRows(page);
    }).catch(() => { if (active) setRows([]); });
    return () => { active = false; };
  }, [sport, selected]);
  const centre = [...(matches?.values() ?? [])].filter(m=>m.backup_source==='centre' && m.status_short==='FT');
  if (!archive && !centre.length) return <ActivityIndicator color={colors.live} />;
  const rows = [...mergeCentre(new Map((archive ?? []).map(m=>[m.fixture_id,m])),centre,now).values()]
    .sort((a,b)=>Date.parse(b.kickoff_at)-Date.parse(a.kickoff_at)).slice(0,6);
  if (!rows.length) return <StateMessage title="Sonuçlar şu anda gösterilemiyor."
    action={onAll ? 'Tüm maçlar' : undefined} onAction={onAll} />;
  const sameDay = rows.filter(m => istanbulDayKey(m.kickoff_at) === selected);
  const results = sameDay.length ? sameDay : rows;
  return (
    <View testID="last-results" style={styles.suggestions}>
      <Text style={styles.suggestionTitle} accessibilityLiveRegion="polite">
        {sameDay.length ? (onAll ? 'Seçili filtrede maç yok. Biten maçlar' : 'Biten maçlar') :
          'Son ' + rows.length + ' sonuç arasında ' + dayLabel(day, now).sub + ' tarihli maç yok.'}
      </Text>
      {results.map(m => <View key={m.fixture_id}>
        <Text style={{ color: colors.text }}>{istanbulDayKey(m.kickoff_at).split('-').reverse().join('.')} · {m.league_name}</Text>
        <MatchRow match={m} onBackup={() => setSource(m)} />
      </View>)}
      {!sameDay.length && <Pressable accessibilityRole="button" style={styles.archive}
        onPress={() => router.push({ pathname: '/archive', params: { sport } })}>
        <Text style={styles.undoBtnText}>Sonuç arşivini aç</Text>
      </Pressable>}
      {onAll && <Pressable accessibilityRole="button" style={styles.archive} onPress={onAll}>
        <Text style={styles.undoBtnText}>Tüm maçlar</Text>
      </Pressable>}
      {source && <BackupInfo match={source} onClose={() => setSource(null)} />}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  header: { paddingHorizontal: space(4), paddingTop: space(2), paddingBottom: space(3) },
  headerTop: { flexDirection: 'row', alignItems: 'center', gap: space(1) },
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
  // Büyük sistem yazı tipinde dar ekranda taşmasın. T17-1 (Döngü 38): 320 px x1.3'te dört çip tek satır — iç boşluk 8,
  // aralık 6, çip yazısı en çok x1.1 (wrap yalnız aşırı büyük yazı / iki basamaklı canlı sayısı için yedek)
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: space(1.5), paddingHorizontal: space(4), paddingBottom: space(3) },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, paddingHorizontal: space(2), paddingVertical: space(2), borderRadius: radius.pill, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.borderStrong },
  chipActive: { backgroundColor: colors.text, borderColor: colors.text },
  chipDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.live },
  chipText: { color: colors.text, fontWeight: '700', fontSize: 13 },
  searchCloseIcon: { color: colors.text, fontWeight: '800' },
  suggestions: { padding: space(4), gap: space(2) },
  suggestionTitle: { color: colors.text, fontSize: 16, fontWeight: '700', marginBottom: space(1) },
  suggestion: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', minHeight: hit, gap: space(2), padding: space(3), backgroundColor: colors.surfaceAlt, borderRadius: radius.md },
  suggestionText: { color: colors.text, fontSize: 15, fontWeight: '600' },
  searchBtnActive: { backgroundColor: colors.surfaceAlt, borderRadius: radius.pill },
  searchScope: { color: colors.textMuted, fontSize: 12, marginHorizontal: space(4), marginTop: -space(2), marginBottom: space(2) },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: space(2), marginHorizontal: space(4), marginBottom: space(3), paddingLeft: space(3), minHeight: hit, borderRadius: radius.md, borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.surface },
  // T17-2: web'de tarayıcı odak çerçevesi kutunun kendi kenarıyla çift görünüyordu (RN tipinde 'none' yok)
  searchInput: { flex: 1, minHeight: hit, color: colors.text, fontSize: 15, outlineStyle: 'none' } as unknown as TextStyle,
  searchClear: { width: hit, height: hit, alignItems: 'center', justifyContent: 'center' },
  searchClearText: { color: colors.textMuted, fontSize: 16, fontWeight: '700' },
  list: { paddingHorizontal: space(4), paddingBottom: space(10) },
  hiddenNote: { minHeight: hit, justifyContent: 'center', alignItems: 'center', marginTop: space(2) },
  hiddenNoteText: { color: colors.textMuted, fontSize: 13, textDecorationLine: 'underline' },
  undo: { flexDirection: 'row', alignItems: 'center', gap: space(2), marginHorizontal: space(4), marginBottom: space(2), paddingLeft: space(3), borderRadius: radius.md, borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.surface },
  undoText: { flex: 1, color: colors.text, fontSize: 13, paddingVertical: space(2) },
  undoBtn: { minHeight: hit, minWidth: hit, justifyContent: 'center', paddingHorizontal: space(3) },
  undoBtnText: { color: colors.accent, fontSize: 14, fontWeight: '800' },
  archive: { minHeight: hit, justifyContent: 'center', paddingHorizontal: space(4), backgroundColor: colors.surfaceAlt },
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
