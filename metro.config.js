const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const config = getDefaultConfig(__dirname);

// expo-sqlite's web worker imports a .wasm file (web dev preview only).
config.resolver.assetExts.push('wasm');

// The router port: expo-router's imports resolve to the Kotlin-backed host instead.
const previousResolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  const source = (target) => ({ filePath: path.resolve(__dirname, target), type: 'sourceFile' });
  if (moduleName === 'expo-router') return source('modules/maglev-engine/src/platform/router.tsx');
  if (moduleName === 'expo-router/entry') return source('modules/maglev-engine/src/platform/router-entry.tsx');
  if (previousResolveRequest) return previousResolveRequest(context, moduleName, platform);
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
