import { maglevEngine } from 'maglev-engine';
import { settingsBCopy } from '../../constants/settingsBCopy.ts';
import React, { useEffect, useMemo, useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { SvgXml } from 'react-native-svg';
import { haptic } from '../../constants/haptics';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, radius, spacing, type } from '../../constants/theme';
import { KOFI_URL, SPONSORS_URL, UPI_ID, aboutExtrasCopy } from '../../constants/aboutCopy';
import { UPI_QR_TILE, UPI_QR_XML } from '../../constants/upiQr';
import { inLanguageOf } from '../../utils/i18n/defineCopy';
import { Banner, Button, ButtonPair, IconButton, ListRow, Sheet } from '../ui';
import { useCopied } from '../motion';
import { PixelIcon } from '../PixelIcon';

const copy = aboutExtrasCopy.support;
const upi = copy.upi;
const QR_SIZE = 200;

async function copyText(text: string): Promise<boolean> {
  try {
    await Clipboard.setStringAsync(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * The ways to support Maglev. One sheet with two views: the list of options, and one step in, the UPI code with the
 * ID to copy. There is no button that opens a payment app: the link did not complete a payment on real phones. Back (hardware or the on-screen control) leaves the
 * UPI view first and only then closes the sheet.
 */
export function SupportSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { colors } = useTheme();
  const s = useMemo(() => makeStyles(colors), [colors]);
  const [view, setView] = useState<'pick' | 'upi'>('pick');
  const [idCopied, flashIdCopied] = useCopied();
  const [feedback, setFeedback] = useState<{ tone: 'info' | 'danger'; message: string } | null>(null);

  // Every open starts on the list with no stale message.
  useEffect(() => {
    if (visible) {
      setView('pick');
      setFeedback(null);
    }
  }, [visible]);

  const goBackToPick = () => {
    setFeedback(null);
    setView('pick');
  };

  // A phone with no browser to take the link must not leave a dead tap: copy the link, or show it if copying fails too.
  const openSponsors = () => {
    void maglevEngine.noteNewsUse('support');
    setFeedback(null);
    Linking.openURL(SPONSORS_URL).catch(async () => {
      const sp = copy.sponsors;
      const ok = await copyText(SPONSORS_URL);
      haptic(ok ? 'done' : 'fail');
      setFeedback({ tone: ok ? 'info' : 'danger', message: ok ? sp.linkCopied : sp.linkFailed(SPONSORS_URL) });
    });
  };
  const openKofi = () => {
    setFeedback(null);
    Linking.openURL(KOFI_URL).catch(async () => {
      const k = copy.kofi;
      const ok = await copyText(KOFI_URL);
      haptic(ok ? 'done' : 'fail');
      setFeedback({ tone: ok ? 'info' : 'danger', message: ok ? k.linkCopied : k.linkFailed(KOFI_URL) });
    });
  };
  const onCopy = async () => {
    const ok = await copyText(UPI_ID);
    if (ok) {
      haptic('done');
      setFeedback(null);
      flashIdCopied(upi.copied);
    } else {
      haptic('fail');
      setFeedback({ tone: 'danger', message: upi.copyFailed });
    }
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      onBack={() => {
        if (view !== 'upi') return false;
        goBackToPick();
        return true;
      }}
      title={view === 'upi' ? upi.title : copy.sheetTitle}
    >
      {view === 'pick' ? (
        <View style={s.body}>
          <Text style={s.intro}>{copy.intro}</Text>
          <View style={s.options}>
            <ListRow
              title={copy.sponsors.title}
              subtitle={copy.sponsors.subtitle}
              icon="heart"
              iconTone="accent"
              accessory={<PixelIcon name="external" size={16} color={colors.textMuted} />}
              onPress={openSponsors}
              accessibilityHint={copy.sponsors.hint}
            />
            <ListRow
              title={copy.kofi.title}
              subtitle={copy.kofi.subtitle}
              icon="coffee"
              accessory={<PixelIcon name="external" size={16} color={colors.textMuted} />}
              onPress={openKofi}
              accessibilityHint={copy.kofi.hint}
            />
            <ListRow
              title={upi.title}
              subtitle={upi.subtitle}
              icon="upi"
              onPress={() => {
                setFeedback(null);
                setView('upi');
              }}
              accessibilityHint={upi.hint}
            />
          </View>
          {feedback ? <Banner compact tone={feedback.tone} title={feedback.message} onDismiss={() => setFeedback(null)} /> : null}
        </View>
      ) : (
        <View style={s.body}>
          <IconButton
            icon="back"
            size={20}
            onPress={goBackToPick}
            accessibilityLabel={upi.back}
            accessibilityHint={upi.backHint}
          />
          <View style={s.tile} accessible accessibilityRole="image" accessibilityLabel={upi.qrLabel}>
            <SvgXml xml={UPI_QR_XML} width={QR_SIZE} height={QR_SIZE} />
          </View>
          <Text style={s.id} selectable>
            {UPI_ID}
          </Text>
          <Text style={s.note}>{upi.note}</Text>
          {feedback ? <Banner compact tone={feedback.tone} title={feedback.message} onDismiss={() => setFeedback(null)} /> : null}
          <ButtonPair>
            <Button label={idCopied ? upi.copied : upi.copy} icon={idCopied ? 'check' : 'copy'} fullWidth onPress={() => void onCopy()} />
            <Button label={inLanguageOf('aboutExtras.support.sheetTitle', settingsBCopy.actions).back} variant="secondary" fullWidth onPress={goBackToPick} />
          </ButtonPair>
        </View>
      )}
    </Sheet>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    body: { gap: spacing.md, alignItems: 'stretch' },
    intro: { ...type.body, fontSize: type.size.sm, lineHeight: 20, color: c.textMuted },
    options: { borderWidth: 1, borderColor: c.border, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: c.bg },
    tile: { alignSelf: 'center', backgroundColor: UPI_QR_TILE, borderRadius: radius.md, overflow: 'hidden' },
    id: { ...type.mono, fontSize: type.size.md, color: c.text, textAlign: 'center' },
    note: { ...type.body, fontSize: type.size.sm, lineHeight: 17, color: c.textMuted, textAlign: 'center' },
  });
