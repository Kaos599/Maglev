/**
 * Whether this build can hand an APK to the installer. The manifest's REQUEST_INSTALL_PACKAGES
 * is the permission that lets Maglev pass a downloaded APK to PackageInstaller; a build that
 * drops it (a Play build must) reads Open instead. appConfig() reports it from the package
 * manager (see platform/PlatformModulePart.kt).
 * The unit scripts run in Node, where the native module cannot load: they see the full build.
 */
export function canInstallApks(): boolean {
  let constants: { expoConfig?: { extra?: { canInstallApks?: unknown } } | null } | undefined;
  try {
    constants = require('../modules/maglev-engine/src/platform/constants.ts').default;
  } catch {
    return true;
  }
  // Only a build that says false loses Install: no value is the Node/web fallback.
  return constants?.expoConfig?.extra?.canInstallApks !== false;
}
