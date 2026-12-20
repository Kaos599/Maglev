module.exports = {
  presets: ['module:@react-native/babel-preset'],
  plugins: [
    // `export * as X from` is used by the engine facade, and the CommonJS
    // module transform needs it lowered first.
    '@babel/plugin-transform-export-namespace-from',
    // Reanimated 4 worklets: must stay last. The Expo preset added this
    // automatically; the React Native preset does not.
    'react-native-worklets/plugin',
  ],
};
