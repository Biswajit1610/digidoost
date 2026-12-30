import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.digidoost.app',
  appName: 'Digidoost',
  webDir: 'dist',
  server: {
    // Serve bundled web assets securely from https://localhost inside Android/iOS WebView
    androidScheme: 'https',
    iosScheme: 'capacitor',
    allowNavigation: ['digidoost.com', '*.digidoost.com', 'wa.me', 'api.whatsapp.com'],
  },
  plugins: {
    LocalNotifications: {
      iconColor: '#4F46E5',
    },
  },
};

export default config;
