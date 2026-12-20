// Tells React Native's autolinking where the engine's native package lives. Expo prebuild runs
// `expo-modules-autolinking react-native-config`, which reads this file, so MaglevEnginePackage is
// added to MainApplication's PackageList without a hand edit of the generated android/ tree.
module.exports = {
  dependency: {
    platforms: {
      android: {
        packageImportPath: 'import com.maglev.engine.MaglevEnginePackage;',
        packageInstance: 'new MaglevEnginePackage()',
      },
    },
  },
};
