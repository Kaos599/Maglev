import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import * as DocumentPicker from 'expo-document-picker';
import { maglevEngine, type CookiesFileInfo, type SignInSite, type SignInStatusWord } from 'maglev-engine';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, radius, spacing, type } from '../../constants/theme';
import { signInCopy } from '../../constants/copy';
import { settingsBCopy } from '../../constants/settingsBCopy.ts';
import { haptic } from '../../constants/haptics';
import { Banner, Button, ButtonPair, Dialog, ListRow, PressableScale } from '../../components/ui';
import { PixelIcon } from '../../components/PixelIcon';
import { Caption, Card, SettingsPage } from '../../components/settings/SettingsParts';
import { SiteStatusLine } from '../../components/settings/SiteStatusLine';
import { SignInSiteSheet } from '../../components/settings/SignInSiteSheet';
import { AddSiteSheet } from '../../components/settings/AddSiteSheet';
import { FocusAnchor, rowKey } from '../../components/settings/settingsFocus';
import { signInStatusLabel } from '../../utils/signIn';
import { coveredList, importErrorLine, isSignInWarning, shortDate } from '../../utils/signInSettings';
import { decisionCopy } from '../../constants/decisionCopy';

interface ImportResult {
  sites: number;
  coversYouTube: boolean;
}

/**
 * Settings, Video sites, Sites that use your account. One row per site with its status word, Add a site, and the
 * Use a cookies file block (a cookies.txt file from a computer). It opens expanded with `?other=1`, which the error
 * screens' Use a cookies file and Open cookies file buttons use, and when a search result points at it.
 */
export default function VideoSitesSignIn() {
  const { colors } = useTheme();
  const s = useMemo(() => makeStyles(colors), [colors]);
  const { other, focus } = useLocalSearchParams<{ other?: string; focus?: string }>();
  const wantsOther = other === '1' || focus === 'video-sites-sign-in-other';

  const [sites, setSites] = useState<SignInSite[]>([]);
  const [file, setFile] = useState<CookiesFileInfo | null>(null);
  const [expanded, setExpanded] = useState(wantsOther);
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [pendingRemoval, setPendingRemoval] = useState<number | null>(null);
  const [removing, setRemoving] = useState(false);
  const reading = useRef(0);
  const [importErr, setImportErr] = useState<string | null>(null);
  const [imported, setImported] = useState<ImportResult | null>(null);

  useEffect(() => {
    if (wantsOther) setExpanded(true);
  }, [wantsOther]);

  const load = useCallback(() => {
    const request = ++reading.current;
    maglevEngine
      .signInSites()
      .then((r) => {
        if (!r.ok || request !== reading.current) return;
        setPendingRemoval((target) => target === r.file?.importedAt ? target : null);
        setSites(r.sites);
        setFile(r.file);
      })
      .catch(() => {});
  }, []);
  // The sign-in tab and the browser's private cleanup change the words, so read again on every return.
  useFocusEffect(load);

  const pickFile = async () => {
    if (importing || removing || pendingRemoval !== null) return;
    haptic('tap');
    setImporting(true);
    setImportErr(null);
    setImported(null);
    try {
      // No copy in the app's cache: the engine reads the content address itself and keeps only its encrypted store.
      const picked = await DocumentPicker.getDocumentAsync({ type: ['text/plain', 'text/*', 'application/octet-stream', '*/*'], copyToCacheDirectory: false });
      if (!picked.canceled && picked.assets?.length) {
        const r = await maglevEngine.signInImportCookies(picked.assets[0].uri);
        if (r.ok) {
          haptic('done');
          // A failed refresh must not leave Remove attached to the previous file.
          setPendingRemoval(null);
          setFile(null);
          setImported({ sites: r.sites.length, coversYouTube: r.sites.includes('youtube.com') });
          load();
        } else {
          haptic('fail');
          setImportErr(importErrorLine(r.code));
        }
      }
    } catch {
      haptic('fail');
      setImportErr(importErrorLine(undefined));
    }
    setImporting(false);
  };

  const cancelRemoval = () => {
    if (!removing) setPendingRemoval(null);
  };

  const removeFile = async () => {
    if (importing || removing || !file || file.importedAt !== pendingRemoval) return;
    setRemoving(true);
    setImported(null);
    setImportErr(null);
    const removed = await maglevEngine.signInRemoveCookies().then((r) => r.ok, () => false);
    if (removed) {
      setFile(null);
      haptic('done');
    } else {
      haptic('fail');
      setImportErr(signInCopy.removeFileError);
    }
    setRemoving(false);
    setPendingRemoval(null);
    load();
  };

  const openStatus: SignInStatusWord | null = sites.find((x) => x.site === open)?.status ?? null;

  return (
    <SettingsPage title={signInCopy.settingsRow}>
      <Stack.Screen options={{ headerShown: false }} />
      <FocusAnchor anchorKey={rowKey(signInCopy.playlistFirst)}>
        <Text style={s.intro}>{signInCopy.pageIntro}</Text>
      </FocusAnchor>

      <Card>
        {sites.map((site) => (
          <PressableScale
            key={site.site}
            onPress={() => setOpen(site.site)}
            accessibilityRole="button"
            accessibilityLabel={`${site.site}, ${signInStatusLabel(site.status)}`}
            style={(pressed) => [s.siteRow, pressed && s.pressed]}
          >
            <View style={s.siteText}>
              <Text style={s.siteName} numberOfLines={1}>
                {site.site}
              </Text>
              <SiteStatusLine label={signInStatusLabel(site.status)} warning={isSignInWarning(site.status)} />
            </View>
            <PixelIcon name="chevron-right" size={16} color={colors.textFaint} />
          </PressableScale>
        ))}
        <ListRow icon="plus" title={signInCopy.addSite} onPress={() => setAdding(true)} accessory={<View />} />
      </Card>

      <Card>
        <ListRow
          title={signInCopy.otherWays}
          expanded={expanded}
          subtitle={expanded ? undefined : signInCopy.otherWaysCaption}
          onPress={() => setExpanded((v) => !v)}
          accessory={
            <View style={expanded ? s.flipped : undefined}>
              <PixelIcon name="chevron-down" size={16} color={colors.textFaint} />
            </View>
          }
          accessibilityHint={expanded ? settingsBCopy.videoSites.collapse : settingsBCopy.videoSites.expand}
        />
        {expanded ? (
          <View style={s.other}>
            <Text style={s.body}>{signInCopy.otherIntro}</Text>
            {[signInCopy.otherStep1, signInCopy.otherStep2, signInCopy.otherStep3].map((step, i) => (
              <View key={step} style={s.step}>
                <View style={s.stepNumber}>
                  <Text style={s.stepNumberText}>{i + 1}</Text>
                </View>
                <Text style={[s.body, s.stepText]}>{step}</Text>
              </View>
            ))}
            {file ? (
              <View style={s.fileBlock}>
                <ListRow
                  title={signInCopy.fileRow}
                  subtitle={file.unreadable ? undefined : signInCopy.fileCovers(coveredList(file.sites), shortDate(file.importedAt))}
                />
                {file.unreadable ? <Banner tone="warning" title={signInCopy.fileUnreadable} /> : null}
                <ButtonPair keepOrder>
                  <Button label={signInCopy.replace} variant="secondary" fullWidth loading={importing} disabled={removing} onPress={pickFile} />
                  <Button
                    label={signInCopy.removeFile}
                    variant="dangerFilled"
                    guardKey={String(file.importedAt)}
                    fullWidth
                    disabled={importing || removing}
                    onPress={() => {
                      haptic('warn');
                      setPendingRemoval(file.importedAt);
                    }}
                  />
                </ButtonPair>
              </View>
            ) : (
              <>
                <Button label={signInCopy.importRow} icon="file" variant="secondary" fullWidth loading={importing} onPress={pickFile} />
                <Caption>{signInCopy.importCaption}</Caption>
              </>
            )}
            {importErr ? <Banner tone="danger" title={importErr} /> : null}
            {imported ? (
              <View style={s.result} accessibilityLiveRegion="polite">
                <Text style={s.body}>{signInCopy.imported(imported.sites)}</Text>
                {imported.coversYouTube ? <Caption>{signInCopy.ytRotation}</Caption> : null}
              </View>
            ) : null}
          </View>
        ) : null}
      </Card>

      <Dialog
        visible={pendingRemoval !== null && file?.importedAt === pendingRemoval}
        title={signInCopy.removeFileTitle}
        icon="warning"
        onClose={cancelRemoval}
        actions={
          <ButtonPair>
            <Button label={decisionCopy.confirm.cookiesFile} variant="dangerFilled" guardKey="remove-cookies" fullWidth loading={removing} onPress={removeFile} />
            <Button label={decisionCopy.cancel.cookiesFile} variant="secondary" fullWidth disabled={removing} onPress={cancelRemoval} />
          </ButtonPair>
        }
      >
        <Text style={s.body}>{signInCopy.removeFileBody}</Text>
      </Dialog>
      <SignInSiteSheet site={open} status={openStatus} onClose={() => setOpen(null)} onChanged={load} />
      <AddSiteSheet
        visible={adding}
        onClose={() => setAdding(false)}
        listed={sites.map((x) => x.site)}
        onAdded={load}
        onOpenExisting={(site) => setOpen(site)}
      />
    </SettingsPage>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    intro: { ...type.body, fontSize: type.size.md, color: c.textMuted },
    siteRow: {
      minHeight: 56,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.sm,
      borderRadius: radius.md,
    },
    pressed: { backgroundColor: c.surfaceRaised },
    siteText: { flex: 1 },
    siteName: { ...type.body, fontSize: type.size.lg, color: c.text },
    flipped: { transform: [{ rotate: '180deg' }] },
    other: { gap: spacing.md, paddingHorizontal: spacing.lg, paddingBottom: spacing.lg },
    body: { ...type.body, fontSize: type.size.md, color: c.textMuted },
    step: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
    stepNumber: {
      minWidth: 24,
      minHeight: 24,
      borderRadius: radius.sm,
      borderWidth: 1,
      borderColor: c.borderStrong,
      alignItems: 'center',
      justifyContent: 'center',
    },
    stepNumberText: { ...type.mono, fontSize: type.size.sm, color: c.text },
    stepText: { flex: 1, color: c.text },
    fileBlock: { gap: spacing.sm },
    result: { gap: spacing.sm },
  });
