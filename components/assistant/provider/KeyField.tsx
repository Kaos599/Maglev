import { commonCopy } from '../../../constants/commonCopy.ts';
import React from 'react';
import { Field } from './Field';

/** API key. Hidden as you type. It is saved in the phone's secure storage only after the model test passes. */
export function KeyField({ value, onChange, editable = true }: { value: string; onChange: (t: string) => void; editable?: boolean }) {
  return (
    <Field
      label={commonCopy.assistantUi.provider.apiKey}
      value={value}
      onChangeText={onChange}
      secure
      editable={editable}
      placeholder={commonCopy.assistantUi.provider.pasteKey}
      caption={commonCopy.assistantUi.provider.keyPrivacy}
      testID="assistant-key"
    />
  );
}
