import React, { useSyncExternalStore } from 'react';
import { Text } from 'react-native';
import { maglevEngine } from 'maglev-engine';
import { type } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import { getBrowserPrefs, updateBrowserPrefs } from '../../utils/prefs/browser';
import { createModeChange } from '../../utils/browser/modeChange';
import { endPrivateSiteChoices, privateSession } from '../../utils/browser/privateSession';
import { prepareTabSwitch } from './useTabs';
import { Button, ButtonPair, Dialog } from '../ui';

export const modeChange = createModeChange({
  current: () => getBrowserPrefs().privateBrowsing,
  ready: async retry => {
    const result = await maglevEngine.browserPrivateIsolation(retry);
    return result.ok && result.ready === true;
  },
  cleanup: async () => {
    await privateSession.wipe();
    if (privateSession.pending().length) throw new Error('Private cookies still pending');
    endPrivateSiteChoices();
  },
  checkWipe: prepareTabSwitch,
  apply: privateBrowsing => updateBrowserPrefs({ privateBrowsing }),
  delay: () => new Promise(resolve => setTimeout(resolve, 100)),
});

/** All browser instances detach their pages while Android clears the old session. */
export function useModePhase() {
  return useSyncExternalStore(modeChange.subscribe, modeChange.snapshot, modeChange.snapshot);
}

/** Settings and the switcher request the same browser-wide change. */
export function PrivateModeDialog() {
  const { colors } = useTheme();
  const phase = useModePhase();
  const leaving = getBrowserPrefs().privateBrowsing;
  const failed = phase === 'failed';
  const busy = phase === 'reset' || phase === 'ready';
  const title = failed ? 'Couldn’t switch tabs' : busy ? 'Switching tabs…'
    : leaving ? 'End private browsing?' : 'Start private browsing?';
  const body = failed ? 'Your tabs are hidden until cleanup finishes. Retry, or restart Maglev if the browser stops responding.'
    : busy ? 'Waiting for the browser to finish.'
    : leaving ? 'This closes all private tabs and groups. On some phones this signs you out of all sites. Downloaded files stay on this device.'
    : 'New tabs will be private. Regular tabs stay in memory until Maglev restarts or you clear history. Sign-in tabs close. Some phones share site cookies.';
  return (
    <Dialog visible={phase !== 'open'} title={title} onClose={modeChange.cancel}
      actions={busy ? null : failed ? <Button label="Retry" fullWidth onPress={() => void modeChange.confirm()} /> : (
        <ButtonPair>
          <Button label={leaving ? 'End session' : 'Start'}
            variant={leaving ? 'dangerFilled' : 'primary'} fullWidth onPress={() => void modeChange.confirm()} />
          <Button label="Cancel" variant="secondary" fullWidth onPress={modeChange.cancel} />
        </ButtonPair>
      )}>
      <Text style={{ ...type.body, fontSize: type.size.md, color: colors.textMuted }}>{body}</Text>
    </Dialog>
  );
}
