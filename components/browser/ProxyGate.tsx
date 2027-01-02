import { proxyUnavailable as copy } from '../../constants/copy';
import { browserProxyAddress } from '../../modules/maglev-engine/src/toNativeConfig';
import React, { useEffect, useState } from 'react';
import { requireOptionalNativeModule } from 'expo-modules-core';
import { useRouter } from 'expo-router';
import { useSettings } from '../../context/SettingsContext';
import { StyleSheet, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { watchBrowserProxy, type ProxyResult } from './watchBrowserProxy';
import { EDGES_NO_BOTTOM, EmptyBlock, LoadingDots, Screen } from '../ui';

const engine = requireOptionalNativeModule<{ browserProxy(address: string | null): Promise<boolean> }>('MaglevEngine');

export function ProxyGate({ children, inTab = false }: React.PropsWithChildren<{ inTab?: boolean }>) {
  const { colors } = useTheme();
  const [attempt, setAttempt] = useState(0);
  const { settings: { network: { proxy } } } = useSettings();
  const router = useRouter();
  const auth = !!(proxy.username || proxy.password);
  const address = browserProxyAddress(proxy);
  const [ready, setReady] = useState<{ address: typeof address; state: ProxyResult }>();
  useEffect(() => {
    setReady(undefined);
    return watchBrowserProxy(async () => {
      if (address === false) return false;
      if (!engine?.browserProxy) return address === null;
      return engine.browserProxy(address);
    }, state => setReady({ address, state }));
  }, [address, attempt]);
  const pending = ready?.address !== address;
  if (!pending && ready?.state === 'ready') return <>{children}</>;
  const timedOut = ready?.state === 'timeout';
  const retry = () => {
    setReady(undefined);
    setAttempt(n => n + 1);
  };
  return (
    <Screen scroll title={copy.browser} contentStyle={styles.center} edges={inTab ? EDGES_NO_BOTTOM : undefined}
      onBack={!inTab && router.canGoBack() ? () => router.back() : undefined}>
      {pending ? (
        <View accessible accessibilityRole="progressbar" accessibilityLabel={copy.checking} style={styles.loading}>
          <LoadingDots color={colors.textMuted} />
        </View>
      ) : (
        <EmptyBlock error icon="warning" title={copy.title}
          body={timedOut ? copy.timedOut : proxy.enabled && auth ? copy.login : copy.setup}
          primary={{ label: copy.settings, onPress: () => router.push('/settings/network-advanced') }}
          secondary={address === false || timedOut ? undefined : { label: copy.retry, onPress: retry }} />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { flexGrow: 1, justifyContent: 'center' },
  loading: { alignItems: 'center' },
});
