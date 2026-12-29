import { proxyUnavailable as copy } from '../../constants/copy';
import { browserProxyAddress } from '../../modules/maglev-engine/src/toNativeConfig';
import React, { useEffect, useState } from 'react';
import { requireOptionalNativeModule } from 'expo-modules-core';
import { useRouter } from 'expo-router';
import { useSettings } from '../../context/SettingsContext';
import { EmptyBlock, Screen } from '../ui';

const engine = requireOptionalNativeModule<{ browserProxy(address: string | null): Promise<boolean> }>('MaglevEngine');
// ProxyController is process-wide. Let one change finish before the next can start.
let changes = Promise.resolve(true);

export function ProxyGate({ children }: React.PropsWithChildren) {
  const { settings: { network: { proxy } } } = useSettings();
  const router = useRouter();
  const auth = !!(proxy.username || proxy.password);
  const address = browserProxyAddress(proxy);
  const [ready, setReady] = useState<{ address: typeof address; ok: boolean }>();
  useEffect(() => {
    let current = true;
    setReady(undefined);
    changes = changes.then(async () => {
      if (!current || address === false) return false;
      if (!engine?.browserProxy) return address === null;
      return engine.browserProxy(address);
    }).catch(() => false);
    const timeout = setTimeout(() => { if (current) setReady({ address, ok: false }); }, 15000);
    void changes.then(ok => { clearTimeout(timeout); if (current) setReady({ address, ok }); });
    return () => { current = false; clearTimeout(timeout); };
  }, [address]);
  if (ready?.address !== address) return null;
  if (ready.ok) return <>{children}</>;
  return <Screen><EmptyBlock icon="warning" title={copy.title}
    body={auth ? copy.login : copy.setup}
    primary={{ label: copy.settings, onPress: () => router.push('/settings/network-advanced') }} /></Screen>;
}
