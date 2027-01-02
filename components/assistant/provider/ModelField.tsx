import { commonCopy } from '../../../constants/commonCopy.ts';
import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../../context/ThemeContext';
import { ThemeColors, spacing, type } from '../../../constants/theme';
import { Chip } from '../../ui';
import type { ProviderPreset } from '../../../utils/prefs/assistant';
import { modelDisplayName } from '../../../utils/assistant/models';
import { Field } from './Field';
import { ModelPicker } from './ModelPicker';

const C = commonCopy.assistantUi.provider;
const MODEL_EXAMPLE = 'llama3.1';

/**
 * The model: a short list per provider (marked Free or Paid) plus "Other…" for a typed name.
 * The custom (Ollama) preset has no list, so it keeps the text field.
 */
export function ModelField({
  preset,
  value,
  modelName,
  onChange,
  editable = true,
}: {
  preset: ProviderPreset;
  value: string;
  modelName?: string | null;
  /** `name` is the display name from the provider's list, when it has one. */
  onChange: (id: string, name?: string | null) => void;
  editable?: boolean;
}) {
  const { colors } = useTheme();
  const s = useMemo(() => makeStyles(colors), [colors]);
  const listed = preset.models.some((m) => m.id === value);
  // "Other…" opens the text field. A saved model that is not on the list also shows it.
  const [otherOpen, setOtherOpen] = useState(false);
  const other = otherOpen || (preset.models.length > 0 && !listed);

  if (preset.id === 'openrouter') {
    return (
      <ModelPicker
        value={value}
        displayName={modelDisplayName({ presetId: 'openrouter', model: value, modelName })}
        onChange={(id, name) => onChange(id, name)}
        editable={editable}
      />
    );
  }

  if (preset.models.length === 0) {
    return (
      <Field
        label={C.model}
        value={value}
        onChangeText={onChange}
        editable={editable}
        placeholder={MODEL_EXAMPLE}
        caption={C.exampleModel}
        testID="assistant-model"
      />
    );
  }

  return (
    <View style={s.wrap}>
      <Text style={s.label}>{C.model}</Text>
      <View style={s.chips} accessibilityRole="radiogroup" accessibilityLabel={C.model}>
        {preset.models.map((m) => (
          <Chip
            key={m.id}
            role="radio"
            label={C.modelPrice({ model: m.label, price: m.free ? C.free : C.paid })}
            selected={!other && m.id === value}
            disabled={!editable}
            onPress={() => {
              setOtherOpen(false);
              onChange(m.id);
            }}
            testID={`assistant-model-${m.id}`}
          />
        ))}
        <Chip role="radio" label={C.otherModel} selected={other} disabled={!editable} onPress={() => setOtherOpen(true)} testID="assistant-model-other" />
      </View>
      {other ? (
        <Field label={C.modelName} value={value} onChangeText={onChange} editable={editable} placeholder={C.modelName} testID="assistant-model" />
      ) : null}
      <Text style={s.caption}>{C.pickFirst}</Text>
    </View>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    wrap: { gap: spacing.sm },
    label: { ...type.bodyStrong, fontSize: type.size.base, color: c.text },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    caption: { ...type.body, fontSize: type.size.sm, lineHeight: 17, color: c.textMuted },
  });
