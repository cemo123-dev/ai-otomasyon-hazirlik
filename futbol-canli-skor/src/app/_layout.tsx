import { router, Stack, usePathname } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Platform, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { FollowsProvider } from '@/hooks/useFollows';
import { PremiumProvider } from '@/hooks/usePremium';
import { CONFIG_ERROR } from '@/lib/supabase';
import { dataSource } from '@/lib/data';
import { useNotificationOpen } from '@/lib/notifications';
import { startActivityTracking } from '@/lib/growth';
import { readInstallReferrerOnce } from '@/lib/installReferrer';
import { applyUpdateOnLaunch, markUserNavigated } from '@/lib/updates';
import { colors } from '@/theme';

/** Bildirime dokununca (soğuk açılış dahil) maç ekranı açılır. Yalnız native'de render edilir. */
function NotificationOpener() {
  useNotificationOpen((id, extra) => {
    markUserNavigated(); // OTA güncellemesi bu ekranı sıfırlamasın
    // F1 sabah NBA özeti: Box Score sekmesi; açılma KPI'ı arka planda (bekletmez, hata yutulur)
    router.push(extra.tab === 'box' ? `/match/${id}?tab=box` : `/match/${id}`);
    if (extra.digestDate) void dataSource.markNbaDigestOpened(extra.digestDate).catch(() => {});
  });
  return null;
}

export default function RootLayout() {
  if (!CONFIG_ERROR) return <ConfiguredApp />;
  return (
    <View accessibilityRole="alert" style={{ flex: 1, justifyContent: 'center', padding: 32, backgroundColor: colors.bg }}>
      <StatusBar style="light" />
      <Text style={{ color: colors.text, fontSize: 22, fontWeight: '700' }}>Maç verileri yüklenemiyor</Text>
      <Text style={{ color: colors.text, marginTop: 12, fontSize: 16 }}>
        Bu sürümün sunucu ayarları eksik veya geçersiz. Uygulamayı güncelleyin ya da destek ekibiyle iletişime geçin.
      </Text>
    </View>
  );
}

function ConfiguredApp() {
  // OTA: kullanıcı ana ekrandan ayrıldıysa güncelleme anında değil sonraki açılışta uygulanır
  const pathname = usePathname();
  useEffect(() => {
    if (pathname && pathname !== '/') markUserNavigated();
  }, [pathname]);

  // Yeni OTA güncellemesi açılıştan hemen sonra indiyse uygula (bkz. lib/updates.ts)
  useEffect(() => {
    applyUpdateOnLaunch();
  }, []);

  // F4: aktif gün ölçümü (saatte en fazla 1 RPC; 0017 yoksa / hata olursa akış durmaz)
  useEffect(() => startActivityTracking(), []);

  // Döngü 11: Play Install Referrer bir kez (yalnız Android ilk açılış; önizlemede ?referrer=). Kod yalnız önerilir.
  useEffect(() => {
    void readInstallReferrerOnce();
  }, []);

  return (
    <SafeAreaProvider>
      <PremiumProvider>
        <FollowsProvider>
        <StatusBar style="light" />
        <Stack
          screenOptions={{
            headerStyle: { backgroundColor: colors.bg },
            headerTintColor: colors.text,
            headerTitleStyle: { fontWeight: '800' },
            headerShadowVisible: false,
            contentStyle: { backgroundColor: colors.bg },
          }}
        >
          <Stack.Screen name="index" options={{ headerShown: false }} />
          <Stack.Screen name="archive" options={{ headerShown: false }} />
          <Stack.Screen name="match/[id]" options={{ title: '' }} />
          <Stack.Screen name="paywall" options={{ presentation: 'modal', title: 'Skor+ Pro' }} />
          <Stack.Screen name="settings" options={{ title: 'Ayarlar' }} />
          <Stack.Screen name="legal/[doc]" options={{ title: '' }} />
          {/* F5 ilk açılış takım seçimi: kendi başlığı ve "Atla" düğmesi var */}
          <Stack.Screen name="welcome" options={{ headerShown: false }} />
        </Stack>
        {/* Stack'ten sonra: yönlendirme kök gezgin bağlandıktan sonra çalışsın */}
        {Platform.OS !== 'web' ? <NotificationOpener /> : null}
        </FollowsProvider>
      </PremiumProvider>
    </SafeAreaProvider>
  );
}
