import React, { useEffect, useMemo, useState } from 'react';
import { settingsACopy } from '../../constants/settingsACopy';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { Stack, useRouter, type Href } from 'expo-router';
import Constants from 'expo-constants';
import { maglevEngine } from 'maglev-engine';
import { ThemeColors, spacing, touch, type } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import { Button, ButtonPair, Dialog, ListRow, PressableScale } from '../../components/ui';
import { useEngineActions } from '../../context/EngineContext';
import { Card, Section, SettingsPage } from '../../components/settings/SettingsParts';
import { Wordmark } from '../../components/settings/Wordmark';
import { MaglevMark } from '../../components/brand/MaglevMark';
import { errorScreenCopy, updateCopy } from '../../constants/copy';
import { clearCrashLog, copyCrashReport, getCrashLog, isCrash } from '../../utils/crashLog';
import * as Clipboard from 'expo-clipboard';
import { REPO_URL } from '../../components/settings/StarTicket';
import { AboutCarousel } from '../../components/settings/AboutCarousel';
import { SupportSheet } from '../../components/settings/SupportSheet';
import { PixelIcon } from '../../components/PixelIcon';
import { REDDIT_URL, aboutExtrasCopy } from '../../constants/aboutCopy';
import { HELP_LINKS } from '../../utils/helpLinks';
import { openBugReport } from '../../utils/update/reportBug';
import { useHasUpdate } from '../../components/settings/updates/useHasUpdate';

type Extra = { homepage?: string; privacyUrl?: string };

export default function AboutSettings() {
  const { colors } = useTheme();
  const router = useRouter();
  const s = useMemo(() => makeStyles(colors), [colors]);
  const [crashLog, setCrashLog] = useState(() => getCrashLog());
  const crashCount = crashLog.filter(isCrash).length;
  const [engine, setEngine] = useState<string>('—');
  const appVersion = Constants.expoConfig?.version ?? '—';
  const extra = (Constants.expoConfig?.extra ?? {}) as Extra;
  const { hasUpdate, version } = useHasUpdate();

  useEffect(() => {
    let alive = true;
    maglevEngine
      .version()
      .then((v) => {
        if (!alive) return;
        setEngine(v.engine === 'unavailable' || !v.version ? settingsACopy.about.engineUnavailable : `${v.engine} ${v.version}`);
      })
      .catch(() => alive && setEngine(settingsACopy.about.engineUnavailable));
    return () => {
      alive = false;
    };
  }, []);

  const openUpdates = () => router.push('/settings/updates');

  const { showNotice } = useEngineActions();
  const [logWarning, setLogWarning] = useState(false);
  const [sharing, setSharing] = useState(false);
  const shareLog = async () => {
    if (sharing) return;
    setSharing(true);
    try {
      const made = await maglevEngine.exportDebugLog();
      if (!made.ok) throw new Error(made.code);
      const shared = await maglevEngine.shareDebugLog(made.uri);
      if (!shared.ok) throw new Error(shared.code);
    } catch {
      showNotice({ message: aboutExtrasCopy.debugLog.failed });
    } finally {
      setSharing(false);
      setLogWarning(false);
    }
  };

  const [supportOpen, setSupportOpen] = useState(false);
  const failedOpen = () => showNotice({ message: aboutExtrasCopy.openFailed });
  const openLink = (url: string) => {
    if (url === REDDIT_URL) void maglevEngine.noteNewsUse('community');
    if (url === REPO_URL) void maglevEngine.noteNewsUse('support');
    void Linking.openURL(url).catch(failedOpen);
  };
  const external = <PixelIcon name="external" size={16} color={colors.textFaint} />;

  return (
    <SettingsPage title={settingsACopy.about.about}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={s.brand}>
        <MaglevMark height={64} cruising tappable />
        <Wordmark />
        <Text style={s.tagline}>{aboutExtrasCopy.tagline}</Text>
      </View>
      <AboutCarousel onSupport={() => setSupportOpen(true)} />
      <Card>
        <ListRow
          title={aboutExtrasCopy.support.row.title}
          subtitle={aboutExtrasCopy.support.row.subtitle}
          icon="heart"
          iconTone="accent"
          onPress={() => setSupportOpen(true)}
          accessibilityHint={aboutExtrasCopy.support.row.hint}
        />
        {hasUpdate && version ? (
          <ListRow title={updateCopy.available(version)} icon="download" onPress={openUpdates} />
        ) : null}
      </Card>
      <Section title={aboutExtrasCopy.sections.help}>
        <Card>
          <ListRow
            title={aboutExtrasCopy.help.title}
            subtitle={aboutExtrasCopy.help.subtitle}
            icon="file-doc"
            onPress={() => openLink(HELP_LINKS.home)}
            accessibilityHint={aboutExtrasCopy.help.hint}
          />
          <ListRow
            title={aboutExtrasCopy.releaseNotes}
            value={appVersion}
            icon="clock"
            onPress={() => router.push('/settings/whats-new' as Href)}
          />
          <ListRow title={updateCopy.report.title} subtitle={updateCopy.report.subtitle} icon="github" onPress={() => void openBugReport().catch(failedOpen)} />
          <ListRow
            title={aboutExtrasCopy.debugLog.title}
            subtitle={aboutExtrasCopy.debugLog.subtitle}
            icon="copy"
            onPress={() => setLogWarning(true)}
          />
          {crashLog.length > 0 ? (
            <>
              {crashCount > 0 ? (
                <ListRow
                  title={errorScreenCopy.copy}
                  subtitle={errorScreenCopy.about.subtitle}
                  icon="copy"
                  onPress={() => void copyCrashReport()}
                />
              ) : (
                <ListRow
                  title={errorScreenCopy.about.copySlowStart}
                  subtitle={errorScreenCopy.about.subtitle}
                  icon="copy"
                  onPress={() => void copyCrashReport()}
                />
              )}
              {crashCount > 0 ? (
                <ListRow
                  title={errorScreenCopy.about.clear}
                  icon="trash"
                  onPress={() => {
                    clearCrashLog();
                    setCrashLog([]);
                  }}
                />
              ) : (
                <ListRow
                  title={errorScreenCopy.about.clearSlowStart}
                  icon="trash"
                  onPress={() => {
                    clearCrashLog();
                    setCrashLog([]);
                  }}
                />
              )}
            </>
          ) : null}
        </Card>
      </Section>
      <Section title={aboutExtrasCopy.sections.community}>
        <Card>
          {extra.homepage ? (
            <ListRow
              title={aboutExtrasCopy.website.title}
              icon="network"
              accessory={external}
              onPress={() => openLink(extra.homepage!)}
              accessibilityHint={aboutExtrasCopy.website.hint}
            />
          ) : null}
          <ListRow
            title={aboutExtrasCopy.reddit.title}
            subtitle={aboutExtrasCopy.reddit.subtitle}
            icon="peers"
            accessory={external}
            onPress={() => openLink(REDDIT_URL)}
            accessibilityHint={aboutExtrasCopy.reddit.hint}
          />
          <ListRow
            title={settingsACopy.about.builtByKaos}
            subtitle={settingsACopy.about.sourceCodeOnGitHub}
            icon="code"
            onPress={() => openLink(REPO_URL)}
            accessibilityHint={settingsACopy.about.sourceCodeHint}
          />
        </Card>
      </Section>
      <Section title={aboutExtrasCopy.sections.legal}>
        <Card>
          {extra.privacyUrl ? (
            <ListRow
              title={aboutExtrasCopy.privacy.title}
              icon="shield"
              accessory={external}
              onPress={() => openLink(extra.privacyUrl!)}
              accessibilityHint={aboutExtrasCopy.privacy.hint}
            />
          ) : null}
          <ListRow
            title={aboutExtrasCopy.licence.title}
            value={aboutExtrasCopy.licence.value}
            icon="file"
            onPress={() => router.push('/settings/licenses' as Href)}
            accessibilityHint={aboutExtrasCopy.licence.hint}
          />
        </Card>
      </Section>
      <PressableScale
        onPress={openUpdates}
        style={s.footer}
        accessibilityRole="button"
        accessibilityLabel={settingsACopy.about.versionAnnouncement({ version: appVersion })}
      >
        <Text style={s.footerText}>{settingsACopy.about.versionSummary({ version: appVersion, engine })}</Text>
      </PressableScale>
      <SupportSheet visible={supportOpen} onClose={() => setSupportOpen(false)} />
      <Dialog
        visible={logWarning}
        onClose={() => setLogWarning(false)}
        title={aboutExtrasCopy.debugLog.dialogTitle}
        actions={
          <ButtonPair>
            <Button label={aboutExtrasCopy.debugLog.share} fullWidth loading={sharing} onPress={() => void shareLog()} />
            <Button
              label={aboutExtrasCopy.debugLog.cancel}
              variant="secondary"
              fullWidth
              onPress={() => setLogWarning(false)}
            />
          </ButtonPair>
        }
      >
        <Text style={s.dialogBody}>{aboutExtrasCopy.debugLog.dialogBody}</Text>
      </Dialog>
    </SettingsPage>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    brand: { alignItems: 'center', gap: spacing.lg, paddingVertical: spacing.xxl },
    tagline: { ...type.body, fontSize: type.size.base, color: c.textMuted, textAlign: 'center', paddingHorizontal: spacing.lg },
    footer: { minHeight: touch.min, alignItems: 'center', justifyContent: 'center', paddingVertical: spacing.md },
    dialogBody: { ...type.body, color: c.textMuted },
    footerText: { ...type.mono, fontSize: type.size.md, color: c.textMuted, textAlign: 'center' },
  });
