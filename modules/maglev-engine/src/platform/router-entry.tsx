import { AppRegistry } from 'react-native';
import { initNavigation, type NavRules } from './navigationState.ts';
import { NavigationProvider } from './navigation.tsx';
import { RouterHost } from './router.tsx';

/**
 * The app entry that replaces `expo-router/entry`.
 *
 * Guards are enforced by the root layout's Stack.Protected declarations, which the host reads,
 * so the navigation state itself stays permissive: a path the guard blocks is redirected by the
 * stack before it can render.
 */
const RULES: NavRules = { mainOnly: new Set(), onboardingOnly: new Set() };

function App() {
  return (
    <NavigationProvider rules={RULES} initial={initNavigation()}>
      <RouterHost />
    </NavigationProvider>
  );
}

AppRegistry.registerComponent('main', () => App);
