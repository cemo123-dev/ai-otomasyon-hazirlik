import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { spoilerEnabledNow, spoilerRevealed } from '@/hooks/useSpoiler';
import { dataSource } from './data';
import { STORE_MODE } from './storeMode';

/**
 * Push bildirim kaydı (devre arası raporu için).
 * Kaynak: https://docs.expo.dev/push-notifications/push-notifications-setup.md
 *
 * Kısıtlar:
 *  - Android'de uzak bildirim Expo Go'da ÇALIŞMAZ (SDK 53+): development build gerekir.
 *  - Expo push token'ı için EAS projectId gerekir (eas init / ilk development build).
 */
export type PushRegistration = { ok: true } | { ok: false; reason: string };

let registered: Promise<PushRegistration> | null = null;

// Uygulama ön plandayken gelen bildirimi de göster.
// N5 (Döngü 38): skor gizle açıkken ön planda gelen maç bildirimi (metni skor içerebilir) banner/liste olarak
// gösterilmez, sessiz geçer — maç bu oturumda "Skoru göster" ile açıldıysa gösterilir. Kilit ekranı / arka plan
// push metni sunucuda üretilir: kapsam dışı (Ayarlar'da yazar).
if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async (n) => {
      const id = Number(n.request.content.data?.fixture_id);
      const hide = (await spoilerEnabledNow().catch(() => false)) && !(Number.isFinite(id) && spoilerRevealed(id));
      return {
        shouldShowBanner: !hide,
        shouldShowList: !hide,
        shouldPlaySound: !hide,
        shouldSetBadge: false,
      };
    },
  });
}

async function register(): Promise<PushRegistration> {
  // Mağaza görseli çekimi (?store=1, yalnız önizleme): web'e özgü not karede görünmesin
  if (Platform.OS === 'web') return STORE_MODE ? { ok: true } : { ok: false, reason: 'Web sürümünde bildirim desteklenmiyor.' };
  if (!Device.isDevice) return { ok: false, reason: 'Bildirimler yalnız gerçek cihazda çalışır.' };

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Maç bildirimleri',
      // eslint-disable-next-line import/namespace -- yanlış alarm: enum, tsc ile doğrulanıyor
      importance: Notifications.AndroidImportance.HIGH,
    });
  }

  const current = await Notifications.getPermissionsAsync();
  const status = current.status === 'granted' ? current.status : (await Notifications.requestPermissionsAsync()).status;
  if (status !== 'granted') return { ok: false, reason: 'Bildirim izni verilmedi.' };

  const projectId = Constants?.expoConfig?.extra?.eas?.projectId ?? Constants?.easConfig?.projectId;
  if (!projectId) return { ok: false, reason: 'Bildirimler için uygulamanın EAS sürümü gerekiyor (projectId yok).' };

  try {
    const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
    await dataSource.registerPushToken(token, Platform.OS);
    return { ok: true };
  } catch (e) {
    const msg = (e as { message?: string } | null)?.message ?? 'bilinmeyen hata';
    // Expo Go (Android) bu noktada hata verir: development build gerekir
    return { ok: false, reason: `Bildirim kaydı yapılamadı: ${msg}` };
  }
}

/**
 * F2 bekleme listesi metni için: bildirim izni verilmiş mi (izin İSTEMEZ). Web'de false (mağaza görselinde true).
 */
export async function hasPushPermission(): Promise<boolean> {
  if (Platform.OS === 'web') return STORE_MODE;
  try {
    return (await Notifications.getPermissionsAsync()).status === 'granted';
  } catch {
    return false;
  }
}

/** Oturum başına bir kez dener; sonucu önbelleğe alır */
export function ensurePushRegistration(): Promise<PushRegistration> {
  if (!registered) registered = register();
  return registered;
}

/** Bildirim yanıtından maç kimliği (yoksa null) */
function fixtureIdOf(resp: Notifications.NotificationResponse): number | null {
  const id = Number(resp.notification.request.content.data?.fixture_id);
  return Number.isFinite(id) && id > 0 ? id : null;
}

/**
 * Bildirime dokununca ilgili maç açılır (bkz. app/_layout.tsx). Yalnız native'de çağrılır
 * (web'de getLastNotificationResponse desteklenmez ve hata fırlatır).
 * useLastNotificationResponse hem soğuk açılıştaki (uygulamayı bildirim başlattı) hem de açıkken
 * gelen dokunuşu verir; işlenen yanıt temizlenir ki ekran yeniden açılınca tekrar yönlendirmesin.
 * Kaynak: https://docs.expo.dev/versions/v58.0.0/sdk/notifications/
 */
/** F1 sabah NBA özeti: `tab: 'box'` ve `digest_date` (YYYY-MM-DD) bildirim verisinde gelir */
export type NotificationExtra = { tab?: 'box'; digestDate?: string };
function extraOf(resp: Notifications.NotificationResponse): NotificationExtra {
  const d = resp.notification.request.content.data ?? {};
  const out: NotificationExtra = {};
  if (d.tab === 'box') out.tab = 'box';
  if (typeof d.digest_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.digest_date)) out.digestDate = d.digest_date;
  return out;
}

export function useNotificationOpen(handler: (fixtureId: number, extra: NotificationExtra) => void): void {
  const resp = Notifications.useLastNotificationResponse();
  const handlerRef = useRef(handler);
  useEffect(() => {
    handlerRef.current = handler;
  }, [handler]);
  useEffect(() => {
    if (!resp || resp.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const id = fixtureIdOf(resp);
    const extra = extraOf(resp);
    try {
      Notifications.clearLastNotificationResponse();
    } catch {
      // eski native modülde yoksa: yanıt yine yalnız bir kez işlenir (hook aynı kimliği tekrar vermez)
    }
    if (id != null) handlerRef.current(id, extra);
  }, [resp]);
}
