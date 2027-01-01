const { getDefaultConfig } = require('expo/metro-config');

const { isPrBuild } = require('./plugins/withPrBuild');
const config = getDefaultConfig(__dirname);

// Keep Weblate drafts outside the release dependency graph. Only the PR app
// resolves this module to loaders for unreviewed translations.
// https://docs.expo.dev/guides/customizing-metro/#aliases
if (isPrBuild()) {
  config.resolver.resolveRequest = (context, name, platform) =>
    context.resolveRequest(context, name === './draftCatalogs.ts' ? './draftCatalogs.pr.ts' : name, platform);
}

// expo-sqlite's web worker imports a .wasm file (web dev preview only).
config.resolver.assetExts.push('wasm');

module.exports = config;
