import AsyncStorage from '@react-native-async-storage/async-storage';
import { dataSource } from './data';
import { STORE_MODE } from './storeMode';
import { PREVIEW_MODE } from './supabase';

/**
 * F5 ilk açılış takım seçimi (docs/inovasyon-onerileri.md F5). Yerel bayrak: ekran bir kez gösterilir
 * (gösterildiği an yazılır; "Atla", geri tuşu ve uygulamayı kapatmak da "görüldü" sayılır).
 * Migration / sunucu değişikliği yok.
 */
const KEY = 'skor.onboarding.seen';
// growth.ts aktif gün anahtarı: OTA ile gelen mevcut kullanıcı (dünden önce açmış) seçimi görmez
const ACTIVITY_KEY = 'skor.activity.lastDay';
// reviewPrompt.ts durum anahtarı (aktif gün listesi)
const REVIEW_KEY = 'skor.review.v1';
// İlk açılışta da yazılabilen anahtarlar: "eski kurulum" kanıtı sayılmaz (gün karşılaştırmasıyla ayrıca bakılır)
const FIRST_RUN_PREFIXES = ['skor.onboarding.', 'skor.referrer.', ACTIVITY_KEY, REVIEW_KEY];
const NET_TIMEOUT_MS = 2500;
// Türkiye sabit UTC+3 (bkz. growth.ts, days.ts)
const istanbulToday = () => new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);

const withTimeout = <T,>(p: Promise<T>, fallback: T): Promise<T> =>
  Promise.race([p.catch(() => fallback), new Promise<T>((r) => setTimeout(() => r(fallback), NET_TIMEOUT_MS))]);

/**
 * Mevcut kurulum mu (Döngü 10 #10)? Herhangi biri yeterli:
 *  1) aktif gün anahtarı bugünden önceki bir gün (growth.ts),
 *  2) değerlendirme durumunda bugünden önce bir aktif gün (reviewPrompt.ts),
 *  3) ilk açılışta yazılmayan başka bir `skor.*` anahtarı (eski sürümlerden kalan),
 *  4) hesapta takip edilen takım ya da maç var (push kaydı da yalnız takip edilince yapılır; F4 RPC'si hiç
 *     çalışmamış eski kullanıcı da burada yakalanır). Ağ yavaşsa / hata verirse bu sinyal yok sayılır.
 */
async function isExistingInstall(): Promise<boolean> {
  const today = istanbulToday();
  const [lastDay, review, keys] = await Promise.all([
    AsyncStorage.getItem(ACTIVITY_KEY),
    AsyncStorage.getItem(REVIEW_KEY),
    AsyncStorage.getAllKeys().catch(() => [] as readonly string[]),
  ]);
  if (lastDay && lastDay !== today) return true;
  try {
    const days = (JSON.parse(review ?? 'null') as { activeDays?: unknown } | null)?.activeDays;
    if (Array.isArray(days) && days.some((d) => typeof d === 'string' && d !== today)) return true;
  } catch {
    /* bozuk değer: sinyal yok */
  }
  if (keys.some((k) => k.startsWith('skor.') && !FIRST_RUN_PREFIXES.some((p) => k.startsWith(p)))) return true;
  const [teams, ids] = await Promise.all([
    withTimeout(dataSource.listFollowedTeams(), []),
    withTimeout(dataSource.listFollowedIds(), []),
  ]);
  return teams.length > 0 || ids.length > 0;
}

export async function shouldShowOnboarding(): Promise<boolean> {
  if (STORE_MODE) return false;
  // Önizleme (web e2e): yalnız ?onboarding=1 ile; diğer e2e testleri her açılışta temiz tarayıcıyla başlar
  if (PREVIEW_MODE && !/[?&]onboarding=1(?:&|$)/.test(globalThis.location?.search ?? '')) return false;
  try {
    if ((await AsyncStorage.getItem(KEY)) != null) return false;
    if (await isExistingInstall()) {
      await markOnboardingSeen(); // eski kurulum: sorma
      return false;
    }
    return true;
  } catch {
    return false; // depolama okunamıyorsa kullanıcıyı ekranla bekletme
  }
}

export async function markOnboardingSeen(): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY, '1');
  } catch {
    /* bir sonraki açılışta yeniden gösterilebilir; akış durmaz */
  }
}
