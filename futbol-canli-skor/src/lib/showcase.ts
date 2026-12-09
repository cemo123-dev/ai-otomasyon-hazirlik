/**
 * F2 AI vitrini + Pro bekleme listesi (GELISTIRMELER 3.43; docs/inovasyon-onerileri.md §4.2, docs/tasarim-rehberi.md
 * tur 4 §C, pazarlama Sürüm 3). SAF modül: React / RN içe aktarmaz; Deno testi
 * `supabase/functions/tests/showcase.test.ts` doğrudan okur.
 *
 * Sunucu kuralı (0025): kayan 7 günde en fazla 3 vitrin; vitrin raporu 7 gün herkese açık. İstemci aynı pencereyi
 * kullanır (bant, rozet, AI sekmesi); RLS asıl bekçidir.
 */
// Deno testi yalnız bu dosyayı okur: lib/types.ts'teki Sport ile aynı (içe aktarma zinciri kurulmasın)
type Sport = 'football' | 'nba';

/** Sunucu penceresi (0025 is_ai_showcase) ile aynı */
export const SHOWCASE_WINDOW_MS = 7 * 86_400_000;
/** Kayan 7 günde en fazla vitrin (0025 ai_showcase_guard) */
export const SHOWCASE_WEEKLY_CAP = 3;

/**
 * Vitrin etiketi TEK sabit (tasarım C-0). `soon`: Pro satışta değil ("Pro (yakında) örneği"; Pro 8 hafta içinde
 * çıkmazsa yalnız burası 'Pro önizlemesi' olur). `live`: satın alma açık (RevenueCat bayrağı) → "yakında" yazmaz
 * (mağaza görsellerinde "PRO · YAKINDA" / "PRO" kuralıyla aynı). `kicker` kaynakta BÜYÜK HARF (textTransform
 * Türkçe i/İ'yi bozar; bkz. ui.tsx CardTitle).
 */
export const SHOWCASE_LABEL = {
  soon: { text: 'Pro (yakında) örneği', kicker: 'PRO (YAKINDA) ÖRNEĞİ' },
  live: { text: 'Pro örneği', kicker: 'PRO ÖRNEĞİ' },
} as const;

export function showcaseLabel(billingLive: boolean): { text: string; kicker: string } {
  return billingLive ? SHOWCASE_LABEL.live : SHOWCASE_LABEL.soon;
}

/** Vitrin kaydı (0025 ai_showcase + maçın takım adları; bant metni için) */
export type ShowcaseItem = {
  fixture_id: number;
  sport_type: Sport;
  showcased_at: string;
  home_team: string;
  away_team: string;
};

/** Saat kayması toleransı: sunucu (0025 is_ai_showcase) `showcased_at <= now() + 5 dk` ile aynı */
export const SHOWCASE_SKEW_MS = 5 * 60_000;

/**
 * Vitrin 7 gün içinde mi. Gelecek zaman damgası yalnız 5 dk saat kayması toleransı içinde açık sayılır
 * (Döngü 12 bulgu 2: ileri tarihli kayıt 7 günden uzun açık kalmasın).
 */
export function isShowcaseActive(item: { showcased_at: string | null | undefined } | null | undefined, nowMs: number): boolean {
  if (!item?.showcased_at) return false;
  const at = Date.parse(item.showcased_at);
  return Number.isFinite(at) && nowMs - at < SHOWCASE_WINDOW_MS && at - nowMs <= SHOWCASE_SKEW_MS;
}

/** Etkin vitrinlerin maç kimlikleri (MatchRow rozeti, AI sekmesi) */
export function activeShowcaseIds(items: readonly ShowcaseItem[], nowMs: number): Set<number> {
  return new Set(items.filter((s) => isShowcaseActive(s, nowMs)).map((s) => s.fixture_id));
}

/** Ana ekran bandı kapatma anahtarı (AsyncStorage, maç bazında; tasarım C-3) */
export const dismissKey = (fixtureId: number) => `skor.showcase.dismissed.${fixtureId}`;

/**
 * Ana ekran bandı (tasarım C-3): yalnız "Bugün" + "Tümü" + maçın sporu seçiliyken; en fazla bir bant (en yeni
 * etkin vitrin); kapatılan maç yeniden çıkmaz. Yoksa null.
 */
export function pickBannerShowcase(
  items: readonly ShowcaseItem[],
  opts: { sport: Sport; day: number; filter: string; dismissed: ReadonlySet<number>; nowMs: number },
): ShowcaseItem | null {
  if (opts.day !== 0 || opts.filter !== 'all') return null;
  let best: ShowcaseItem | null = null;
  for (const s of items) {
    if (s.sport_type !== opts.sport || opts.dismissed.has(s.fixture_id) || !isShowcaseActive(s, opts.nowMs)) continue;
    if (!best || Date.parse(s.showcased_at) > Date.parse(best.showcased_at)) best = s;
  }
  return best;
}

/** Bant gövdesi: "<Ev> – <Deplasman> · herkese açık" */
export const bannerBody = (s: Pick<ShowcaseItem, 'home_team' | 'away_team'>) => `${s.home_team} – ${s.away_team} · herkese açık`;

/** Bekleme listesi durumu (get_waitlist_status). null = 0025 kurulmadı / bilinmiyor → F2 yüzeyleri gizli */
export type WaitlistStatus = { joined: boolean; founder: boolean };
export type WaitlistSource = 'showcase' | 'paywall' | 'ai_tab' | 'settings';

/**
 * Pro çağrısının hedefi:
 *  - 'store'    → satın alma açık (RevenueCat): paywall = StorePaywall (fiyat yalnız orada; pazarlama §8)
 *  - 'waitlist' → satış yok: "Pro çıkınca haber ver" / Kurucu Destekçi ön kaydı (ödeme yok, e-posta yok)
 *  - 'simulate' → satış yok, test hesabı: bugünkü simülasyon düğmesi (tasarım C-6: test kullanıcısında değişmez)
 *  - 'none'     → satış yok ve 0025 kurulmadı: bugünkü "çok yakında" hâli, CTA gizli
 */
export type ProCta = 'store' | 'waitlist' | 'simulate' | 'none';

export function proCta(p: { purchasesEnabled: boolean; isTestUser: boolean; waitlistAvailable: boolean }): ProCta {
  if (p.purchasesEnabled) return 'store';
  if (p.isTestUser) return 'simulate';
  return p.waitlistAvailable ? 'waitlist' : 'none';
}

/** Tüm bekleme listesi metinleri tek yerde (Deno testi yasaklı ifadeleri bunlar üzerinde arar) */
export const WAITLIST_TEXT = {
  join: 'Pro çıkınca bana haber ver',
  joinList: 'Listeye katıl',
  joinFounder: 'Ön kayıt ol',
  leave: 'Listeden çık',
  left: 'Listeden çıktın.',
  makeFounder: 'Kurucu Destekçi ön kaydı yap',
  dropFounder: 'Yalnız haber almak istiyorum',
  founderAbout: 'Kurucu Destekçi ön kaydı hakkında →',
  optionNotifyTitle: 'Pro çıkınca haber ver',
  optionNotifyBody: 'Satış açıldığında uygulamada duyururuz.',
  optionFounderTitle: 'Kurucu Destekçi ön kaydı',
  optionFounderBody:
    'Pro satışa açıldığında ilk teklif sana gelir. Ödeme yok; şimdi bir şey satın almıyorsun. Koşullar satış açılmadan önce burada açıkça yazılır.',
  founderBadge: 'ÖN KAYIT',
  choiceTitle: 'Nasıl haber almak istersin?',
  privacy: 'E-posta istenmez. Hesap kimliğin ve seçimin kaydedilir; listeden istediğin zaman çıkabilirsin.',
  saveFailed: 'Kaydedilemedi',
  ctaTitle: 'Pro çıkınca haber al',
  ctaBody: "Her maçın AI analizi, maç önü eşleşme ve taktik asistan Pro'da olacak.",
  storeCta: "Pro'yu incele",
  storeBody: "Her maçın AI analizi, maç önü eşleşme ve taktik asistan Pro'da.",
  gateSoon: "Pro'yu yakından gör",
} as const;

/** Kayıtlı durum satırları (tasarım C-2): başlık, açıklama, bildirim satırı */
export function waitlistCopy(state: WaitlistStatus, hasPush: boolean): { title: string; body: string; push: string } {
  return {
    title: state.founder ? '✓ Kurucu Destekçi ön kaydın alındı' : '✓ Listedesin',
    body: 'Pro satışa açıldığında uygulamada duyuracağız.',
    push: hasPush ? 'Bildirimle de haber vereceğiz.' : 'Bildirim iznin kapalı. Duyuruyu Telegram kanalından da takip edebilirsin.',
  };
}

/** Ayarlar kartı durum metni (tasarım C-7) */
export function waitlistStatusLine(state: WaitlistStatus): string {
  if (!state.joined) return 'Listede değilsin';
  return state.founder ? 'Kurucu Destekçi ön kaydın var' : 'Listedesin';
}

/**
 * Satış yokken F2 yüzeylerinde geçmemesi gereken ifadeler (tasarım C-0, pazarlama Sürüm 3 §8: fiyat yalnız mağaza
 * ve paywall'da). Büyük/küçük harf duyarsız. "satın almıyorsun" olumsuz açıklamadır, "satın al" çağrısı sayılmaz.
 */
const BANNED = [/₺/, /\bTL\b/, /abone ol/i, /satın al(?!mıyorsun)/i, /(^|\s)öde(?!me yok)/i, /indirim/i, /ücretsiz pro/i, /ömür boyu/i, /fiyat/i, /garanti/i, /kesin/i];

/**
 * Yalnız satış KAPALIYKEN yasak (pazarlama §8.1 geçiş kapısı; §8 "kapı geçilmeden 'Pro'ya geç', 'abone ol', '7 gün
 * ücretsiz dene'"). Satış açılınca (RevenueCat bayrağı) paywall / mağaza dili olarak serbest. Döngü 12 bulgu 8.
 * Düz (') ve tipografik (’) kesme işareti; "Tekrar dene" yakalanmaz ("deneme" / "ücretsiz dene" değil).
 */
const BANNED_PRESALE = [/pro\s*['’]?\s*ya\s+geç/i, /ücretsiz\s+dene/i, /deneme/i];

/** Yasaklı ifadeler. `purchasesEnabled` false (varsayılan, satış yok) iken §8.1 kapısına bağlı ek liste de aranır */
export function bannedClaims(text: string, opts: { purchasesEnabled?: boolean } = {}): string[] {
  const list = opts.purchasesEnabled ? BANNED : [...BANNED, ...BANNED_PRESALE];
  // /i Türkçe İ/ı'yı eşlemez ("ÜCRETSİZ DENE"): Türkçe küçük harfli kopya da aranır
  const t = `${text}\n${text.toLocaleLowerCase('tr-TR')}`;
  return list.filter((r) => r.test(t)).map((r) => r.source);
}
