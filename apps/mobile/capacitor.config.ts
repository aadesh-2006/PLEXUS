import type { CapacitorConfig } from '@capacitor/cli';

const allowCleartextDev = process.env.CAPACITOR_ALLOW_CLEARTEXT === 'true';

const config: CapacitorConfig = {
  appId: 'com.plexus.attendee',
  appName: 'PLEXUS Attendee',
  webDir: 'dist',
  server: allowCleartextDev
    ? {
        androidScheme: 'http',
        cleartext: true,
      }
    : {
        androidScheme: 'https',
        cleartext: false,
      },
};

export default config;
