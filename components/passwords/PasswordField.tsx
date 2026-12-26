import React, { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { passwordCopy as c } from '../../constants/passwordCopy';
import { onLeave } from '../../utils/passwords/front';
import { onWindowFocus } from '../../utils/passwords/windowFocus';
import { IconButton, TextField, type TextFieldProps } from '../ui';

type Props = Omit<TextFieldProps, 'secureTextEntry' | 'trailing'> & {
  /** For a box the phone's password app fills in (a site's own question, while that app is in charge). */
  phoneFills?: boolean;
  onReadable?(readable: boolean): void;
};

/**
 * The one box a password is typed in. Dots at first; the eye shows it, and it turns back to dots when Maglev is
 * left. It always sits inside a PasswordBox, which keeps the phone's password app out of it and, with `secure`, screenshots.
 */
export function PasswordField({ phoneFills = false, onReadable, ...rest }: Props) {
  const [readable, setReadable] = useState(false);
  const set = (on: boolean) => {
    setReadable(on);
    onReadable?.(on);
  };
  const report = React.useRef(onReadable);
  report.current = onReadable;
  useEffect(() => {
    const stop = onLeave(AppState, () => {
      setReadable(false);
      report.current?.(false);
    }, onWindowFocus);
    return () => {
      stop();
      // A box that comes back later starts with dots, so its window must not stay closed to screenshots.
      report.current?.(false);
    };
  }, []);
  return (
    <TextField
      label={c.password}
      autoCapitalize="none"
      autoCorrect={false}
      spellCheck={false}
      autoComplete={phoneFills ? 'current-password' : 'off'}
      importantForAutofill={phoneFills ? 'yes' : 'no'}
      {...rest}
      secureTextEntry={!readable}
      trailing={<IconButton icon={readable ? 'eye-off' : 'eye'} size={20} selected={readable} accessibilityLabel={readable ? c.hideLabel : c.showLabel} onPress={() => set(!readable)} />}
    />
  );
}

/** A name typed beside a password. The keyboard learns nothing from it and the phone's app is asked only when it fills. */
export function NameField({ phoneFills = false, ...rest }: Omit<Props, 'onReadable'>) {
  return (
    <TextField
      label={c.username}
      autoCapitalize="none"
      autoCorrect={false}
      spellCheck={false}
      autoComplete={phoneFills ? 'username' : 'off'}
      importantForAutofill={phoneFills ? 'yes' : 'no'}
      {...rest}
    />
  );
}
