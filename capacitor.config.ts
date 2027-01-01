import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "ir.scrub.study",
  appName: "Scrub",
  webDir: "dist-apk",
  backgroundColor: "#f6f4ef",
  server: {
    androidScheme: "https"
  },
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false
  }
};

export default config;
