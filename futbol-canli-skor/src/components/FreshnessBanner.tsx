import { View, type StyleProp, type ViewStyle } from 'react-native';
import { HelpButton } from '@/components/HelpButton';
import { InfoStrip } from '@/components/ui';
import { freshnessBody, type Freshness } from '@/lib/freshness';

/**
 * N1 veri tazelik şeridi (docs/inovasyon-onerileri.md §0.11.5). Nedeni (askı, kota) söylenmez; suçlama, teknik ayrıntı,
 * "anlık/garanti" iddiası yok. Kapatılabilir (useFreshness: lastSyncMs ilerlemedikçe gizli). Ekran okuyucu: uyarı.
 */
export function FreshnessBanner({
  backup = false,
  freshness,
  nowMs,
  onClose,
  style,
}: {
  backup?: boolean;
  freshness: Freshness;
  nowMs: number;
  onClose: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={style}>
      <InfoStrip
        title="Skorlar gecikmiş olabilir"
        body={backup ? 'Ana kaynak gecikiyor. Yedek kaynaktan gelen maçlar ayrıca etiketlendi.' : freshnessBody(freshness, nowMs)}
        onClose={onClose}
        tone="info"
        testID="freshness-banner"
      />
      <HelpButton banner />
    </View>
  );
}
