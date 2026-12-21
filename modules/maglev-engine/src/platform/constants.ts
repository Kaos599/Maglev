import { callNativeSync } from './bridge.ts';

export interface ExpoConfig {
  version: string;
  extra: Record<string, unknown>;
}

interface AppConfig {
  version: string;
  extra: Record<string, unknown>;
}

// The app's version and manifest extras do not change while it runs: ask Kotlin once.
const config = callNativeSync<AppConfig>('appConfig');

/**
 * The subset of expo-constants the app reads, in the same shape, so call sites only change
 * their import. Kotlin reads the version and the install permission from the package manager,
 * and the extras from string resources (see platform/PlatformModulePart.kt).
 */
export const Constants: { expoConfig: ExpoConfig } = {
  expoConfig: {
    version: config?.version ?? '',
    extra: config?.extra ?? {},
  },
};

export default Constants;
