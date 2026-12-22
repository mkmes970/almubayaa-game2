import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.mkmes.almubayaa',
  appName: 'المبايعة',
  webDir: 'dist',
  android: { backgroundColor: '#111512' },
  plugins: { SystemBars: { style: 'DARK' } },
};

export default config;
