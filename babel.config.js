/**
 * `process.env.EXPO_OS` was defined per platform by the Expo preset. The React
 * Native preset leaves it alone, so the web check in the engine bridge would no
 * longer fold and the mock engine would ship in release bundles. Define it here,
 * with the platform Metro is building for.
 */
function defineExpoOs({ types: t, caller }) {
  const platform = caller((c) => c && c.platform) || 'android';
  return {
    visitor: {
      MemberExpression(path) {
        const { node } = path;
        if (node.computed || node.property.name !== 'EXPO_OS') return;
        const env = node.object;
        if (!env || env.type !== 'MemberExpression' || env.computed) return;
        if (env.property.name !== 'env') return;
        if (!env.object || env.object.type !== 'Identifier' || env.object.name !== 'process') return;
        path.replaceWith(t.stringLiteral(platform));
      },
    },
  };
}

module.exports = {
  presets: ['module:@react-native/babel-preset'],
  plugins: [
    defineExpoOs,
    // `export * as X from` is used by the engine facade, and the CommonJS
    // module transform needs it lowered first.
    '@babel/plugin-transform-export-namespace-from',
    // Reanimated 4 worklets: must stay last. The Expo preset added this
    // automatically; the React Native preset does not.
    'react-native-worklets/plugin',
  ],
};
