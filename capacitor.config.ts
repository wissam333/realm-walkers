import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.realmwalkers.app",
  appName: "RealmWalkers",
  webDir: ".output/public",
  plugins: {
    SplashScreen: {
      launchAutoHide: false,
      backgroundColor: "#12100e",
      androidSplashResourceName: "splash",
      showSpinner: false,
      splashFullScreen: true,
      splashImmersive: false,
    },
  },
  android: {
    backgroundColor: "#12100e",
    allowMixedContent: false,
  },
};

export default config;
