import { PREVIEW_MODE, supabase } from '../supabase';
import { createSupabaseSource } from './supabaseSource';
import type { DataSource } from './types';

// RootLayout blocks navigation in this mode. Reject accidental access outside the tree.
const unavailable = () => new Proxy<DataSource>({} as DataSource, {
  get() {
    throw new Error('Veri bağlantısı yapılandırılmadı.');
  },
});

export const dataSource: DataSource =
  __DEV__ && PREVIEW_MODE
    ? // eslint-disable-next-line @typescript-eslint/no-require-imports -- koşullu yükleme için bilinçli
      (require('./mockSource') as typeof import('./mockSource')).createMockSource()
    : supabase ? createSupabaseSource(supabase) : unavailable();

export type { DataSource };
