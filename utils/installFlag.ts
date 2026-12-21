import Constants from '../modules/maglev-engine/src/platform/constants.ts';

/**
 * Whether this build can hand an APK to the installer. The manifest holds REQUEST_INSTALL_PACKAGES and a
 * Play build drops it (and sets the `maglev_can_install_apks` resource to false), so the Install label follows
 * the permission. Without it the same tap reads Open and the system decides what to do.
 */
export function canInstallApks(): boolean {
  return Constants.expoConfig.extra.canInstallApks === true;
}
