import type { StyleProp, ViewStyle } from 'react-native';
import { InfoStrip } from '@/components/ui';
import { freshnessBody, type Freshness } from '@/lib/freshness';

/**
 * N1 veri tazelik şeridi (docs/inovasyon-onerileri.md §0.11.5). Nedeni (askı, kota) söylenmez; suçlama, teknik ayrıntı,
 * "anlık/garanti" iddiası yok. Kapatılabilir (useFreshness: lastSyncMs ilerlemedikçe gizli). Ekran okuyucu: uyarı.
 */
export function FreshnessBanner({
  freshness,
  nowMs,
  onClose,
  style,
}: {
  freshness: Freshness;
  nowMs: number;
  onClose: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <InfoStrip
      style={style}
      title="Skorlar gecikmiş olabilir"
      body={freshnessBody(freshness, nowMs)}
      onClose={onClose}
      // Tasarım tur 12 T12-2: nötr şerit + 🕒 ("Liste yenilenemedi" turuncu ⚠ bandından ayrışsın)
      tone="info"
      testID="freshness-banner"
    />
  );
}
