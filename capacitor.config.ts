import type { CapacitorConfig } from '@capacitor/cli';

// The Android app (and later the iPhone app) wraps the same Nour web build.
// appId is fixed forever once the first version is uploaded to Google Play.
const config: CapacitorConfig = {
  appId: 'amira.cre8s',
  appName: 'Nour',
  webDir: 'dist',
  backgroundColor: '#f8f5ef',
  android: { allowMixedContent: false },
};

export default config;
