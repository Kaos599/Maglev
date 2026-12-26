import { maglevEngine, settingsStore } from 'maglev-engine';
import { adListAllowed, type ListsNet } from './machine.ts';

export const rules = () => {
  const n = settingsStore.getSettings().network;
  return { wifiOnly: n.wifiOnly, vpnOnly: n.vpnOnly };
};

export async function readNet(): Promise<ListsNet | null> {
  try {
    const r = await maglevEngine.getUpdateNetwork();
    return r.ok ? { connected: r.connected, metered: r.metered, wifiOrEthernet: r.wifiOrEthernet, vpn: r.vpn } : null;
  } catch {
    return null;
  }
}

export async function catalogAllowed(manual: boolean): Promise<boolean> {
  return adListAllowed(await readNet(), rules(), manual);
}
