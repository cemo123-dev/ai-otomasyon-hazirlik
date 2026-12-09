import { useEffect, useMemo, useState } from 'react';
import { dataSource } from '@/lib/data';
import { activeShowcaseIds, type ShowcaseItem } from '@/lib/showcase';

/**
 * F2 AI vitrini (0025): son 7 günün vitrin maçları. Oturum başına bir kez + `refreshShowcase()` (ana ekran
 * odaklanınca). Ana ekran bandı, MatchRow rozeti ve maç ekranı AI sekmesi aynı önbelleği paylaşır.
 * 0025 yoksa / hata → [] (hiçbir F2 yüzeyi çizilmez; dataSource fırlatmaz).
 */
type Snap = { items: ShowcaseItem[]; at: number };
let snap: Snap = { items: [], at: 0 };
let pending: Promise<void> | null = null;
let loaded = false;
const listeners = new Set<() => void>();

function load(force = false): Promise<void> {
  if (pending) return pending;
  if (loaded && !force) return Promise.resolve();
  pending = dataSource
    .getShowcase()
    .then((items) => {
      loaded = true;
      snap = { items, at: Date.now() };
      listeners.forEach((l) => l());
    })
    .catch(() => {})
    .finally(() => {
      pending = null;
    });
  return pending;
}

/** Ana ekran odaklanınca (en çok 5 dakikada bir) yeniden okunur */
export function refreshShowcase(): void {
  if (Date.now() - snap.at > 5 * 60_000) void load(true);
}

export function useShowcase(): { items: ShowcaseItem[]; ids: Set<number>; nowMs: number } {
  const [s, setS] = useState<Snap>(snap);
  useEffect(() => {
    const l = () => setS(snap);
    listeners.add(l);
    void load();
    return () => {
      listeners.delete(l);
    };
  }, []);
  // Etkinlik, yükleme anına göre hesaplanır (render sırasında Date.now() çağrılmaz)
  const ids = useMemo(() => activeShowcaseIds(s.items, s.at), [s]);
  return { items: s.items, ids, nowMs: s.at };
}
