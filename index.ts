// Registers the Kotlin key-value store before any screen reads a saved setting. Must stay first.
import './modules/maglev-engine/src/platform/kv-install.ts';
import './modules/maglev-engine/src/platform/securestore-install.ts';
// App entry. The watch task must be defined in the global scope, before the router starts, so Android can run it
// in a background (headless) JS run where no screen is ever rendered. docs/contracts-0.19/watch.md section 2.
import './utils/watch/task';
import { AppRegistry } from 'react-native';
import { App } from './modules/maglev-engine/src/platform/router-entry.tsx';

// Registered after every import above has run, so Expo's dev-tooling default registration
// ("App entry not found") cannot replace the ported host.
AppRegistry.registerComponent('main', () => App);
