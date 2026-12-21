export interface ExpoConfig {
  version: string;
  extra: Record<string, unknown>;
}

interface AppConfig {
  version: string;
  extra: Record<string, unknown>;
}

// The app's version and manifest extras do not change while it runs: ask Kotlin once, on first read.
// The bridge is loaded lazily because it imports react-native, which plain Node (the test scripts)
// cannot load; there the config is empty and callers use their defaults.
let config: AppConfig | undefined;

function appConfig(): AppConfig {
  if (config === undefined) {
    try {
      const { callNativeSync } = require('./bridge.ts') as typeof import('./bridge.ts');
      config = callNativeSync<AppConfig>('appConfig') ?? { version: '', extra: {} };
    } catch {
      config = { version: '', extra: {} };
    }
  }
  return config;
}

/**
 * The subset of expo-constants the app reads, in the same shape, so call sites only change
 * their import. Kotlin reads the version and the install permission from the package manager,
 * and the extras from string resources (see platform/PlatformModulePart.kt).
 */
export const Constants: { readonly expoConfig: ExpoConfig } = {
  get expoConfig(): ExpoConfig {
    const c = appConfig();
    return { version: c.version, extra: c.extra };
  },
};

export default Constants;
