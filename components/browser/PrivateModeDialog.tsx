import React, { useEffect, useSyncExternalStore } from 'react';
import { useIsFocused, useRouter } from 'expo-router';
import { Text } from 'react-native';
import { maglevEngine } from 'maglev-engine';
import { privateModeCopy as c } from '../../constants/copy';
import { haptic } from '../../constants/haptics';
import { type } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import { getBrowserPrefs, updateBrowserPrefs } from '../../utils/prefs/browser';
import { createModeChange } from '../../utils/browser/modeChange';
import { endPrivateSiteChoices } from '../../utils/browser/privateSession';
import { prepareTabSwitch } from './useTabs';
import { Banner, Button, ButtonPair, Dialog, LoadingDots } from '../ui';

export const modeChange = createModeChange({
  warnBeforeEnd: () => haptic('warn'),
  current: () => getBrowserPrefs().privateBrowsing,
  ready: async retry => {
    const result = await maglevEngine.browserPrivateIsolation(retry);
    return result.ok && result.ready === true;
  },
  cleanup: async () => {
    endPrivateSiteChoices();
  },
  checkWipe: prepareTabSwitch,
  apply: privateBrowsing => updateBrowserPrefs({ privateBrowsing }),
  delay: () => new Promise(resolve => setTimeout(resolve, 100)),
});

/** All browser instances detach their pages while Android clears the old session. */
export function useModePhase() {
  const phase = useSyncExternalStore(modeChange.subscribe, modeChange.snapshot, modeChange.snapshot);
  useEffect(() => {
    if (phase === 'restore') void modeChange.restore();
  }, [phase]);
  return phase;
}

/** Settings and the switcher request the same browser-wide change. */
export function PrivateModeDialog() {
  const { colors } = useTheme();
  const phase = useModePhase();
  const focused = useIsFocused();
  const router = useRouter();
  const leave = () => router.dismissTo('/');
  const leaving = getBrowserPrefs().privateBrowsing;
  const blocked = phase === 'blocked';
  const failed = phase === 'failed' || blocked;
  const busy = phase === 'reset' || phase === 'ready';
  const title = blocked ? c.blocked : failed ? c.failed : busy ? c.switching : leaving ? c.end : c.start;
  const body = busy ? c.waiting : leaving ? c.endBody : c.startBody;
  if (!focused || phase === 'restore' || phase === 'recovering') return null;
  return (
    <Dialog visible={phase !== 'open'} title={title} phaseKey={busy ? 'busy' : phase} onClose={failed ? leave : modeChange.cancel}
      actions={busy ? null : failed ? (
        <ButtonPair>
          <Button label={c.retry} fullWidth onPress={() => void (blocked ? modeChange.restore() : modeChange.confirm())} />
          <Button label={c.transfers} fullWidth variant="secondary" onPress={leave} />
        </ButtonPair>
      ) : (
        <ButtonPair>
          <Button label={leaving ? c.endAction : c.startAction} guardKey={leaving ? 'end' : undefined}
            variant={leaving ? 'dangerFilled' : 'primary'} fullWidth onPress={() => void modeChange.confirm()} />
          <Button label={c.cancel} variant="secondary" fullWidth onPress={modeChange.cancel} />
        </ButtonPair>
      )}>
      {failed ? <Banner tone="danger" title={c.recovery} /> : (
        <>
          {busy ? <LoadingDots color={colors.download} /> : null}
          <Text accessibilityLiveRegion={busy ? 'polite' : 'none'} style={{ ...type.body, fontSize: type.size.md, color: colors.textMuted }}>{body}</Text>
        </>
      )}
    </Dialog>
  );
}
