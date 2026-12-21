// Tells React Native's autolinking where the engine's native package lives. The package is
// "type": "module", so this file is .cjs: the CLI reads CommonJS config from
// react-native.config.cjs, while a .js file here would load as ESM and export nothing.
// Gradle's `autolinkLibrariesFromCommand()` runs that CLI, so MaglevEnginePackage is added to
// MainApplication's PackageList without a hand edit of the generated android/ tree.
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
