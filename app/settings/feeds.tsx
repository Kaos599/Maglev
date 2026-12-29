import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { settingsACopy } from '../../constants/settingsACopy';
import { AppState, StyleSheet, Text, View } from 'react-native';
import { Stack, useIsFocused, useRouter } from 'expo-router';
import { maglevEngine } from 'maglev-engine';
import type { FeedAutomationStatus, FeedRule } from 'maglev-engine';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, spacing, type } from '../../constants/theme';
import { empty } from '../../constants/copy';
import { discoveryCopy } from '../../constants/discoveryCopy';
import { feedStatusErrorText } from '../../constants/resultsCopy';
import { Button, EmptyBlock, ListRow, SectionHeader, Toggle } from '../../components/ui';
import { Card, ChipGroup, SettingsPage } from '../../components/settings/SettingsParts';
import { RuleEditorSheet } from '../../components/feeds/RuleEditorSheet';
import { sameFields } from '../../components/transfers/snapshots';
import { Feed, FeedItem, fetchFeed, loadFeeds, relativeTime } from '../../utils/feeds';
import { INTERVALS, newFeedRule, updateFeedAutomation, useFeedAutomation } from '../../utils/prefs/feedAutomation';
import { useForegroundPoll } from '../../utils/useForegroundPoll';
import { useOpenFeeds } from '../../components/tabs/useOpenFeeds';
const STATUS_REFRESH_MS = 20_000;
/** Let the push transition finish before reading storage or calling native (InteractionManager is gone from RN 0.88). */
const SETTLE_MS = 250;

function ruleSubtitle(r: FeedRule, feeds: Feed[]): string {
  const where = r.feedIds.length === 0 ? discoveryCopy.feeds.allFeeds : feeds.filter((f) => r.feedIds.includes(f.id)).map((f) => f.name).join(', ') || settingsACopy.feeds.feedRemoved;
  return settingsACopy.feeds.ruleSubtitle({ include: r.include.trim() || settingsACopy.feeds.anyTitle, feeds: where });
}

export default function AutoDownloadSettings() {
  const router = useRouter();
  const focused = useIsFocused();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [auto] = useFeedAutomation();
  const { open: openFeeds, dialog: openFeedsDialog } = useOpenFeeds();
  // The saved feed list is read after the transition, not during the first render.
  const [loadedFeeds, setFeeds] = useState<Feed[] | null>(null);
  const feeds = useMemo(() => loadedFeeds ?? [], [loadedFeeds]);
  const [itemsByFeed, setItemsByFeed] = useState<Record<string, FeedItem[] | undefined>>({});
  const [status, setStatus] = useState<FeedAutomationStatus | null>(null);
  const [checking, setChecking] = useState(false);
  const [editing, setEditing] = useState<{ rule: FeedRule; isNew: boolean } | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setFeeds(loadFeeds()), SETTLE_MS);
    return () => clearTimeout(t);
  }, []);

  // Load the feeds once so the rule editor can preview matches.
  useEffect(() => {
    let alive = true;
    for (const f of feeds) {
      fetchFeed(f.url, { allowOwnStart: true })
        .then((p) => {
          if (alive) setItemsByFeed((prev) => ({ ...prev, [f.id]: p.items.map((i) => ({ ...i, feedId: f.id })) }));
        })
        .catch(() => {
          if (alive) setItemsByFeed((prev) => ({ ...prev, [f.id]: [] }));
        });
    }
    return () => {
      alive = false;
    };
  }, [feeds]);

  const checkTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const focusedRef = useRef(focused);
  focusedRef.current = focused;

  const refresh = useCallback(async (isAlive: () => boolean = () => true) => {
    try {
      const next = await maglevEngine.getFeedAutomationStatus();
      if (!isAlive()) return;
      setStatus((prev) => (prev && sameFields(prev, next) ? prev : next));
    } catch {
      if (!isAlive()) return;
      setStatus((prev) => (prev === null ? prev : null));
    }
  }, []);

  useForegroundPoll(refresh, {
    enabled: focused,
    intervalMs: STATUS_REFRESH_MS,
    initialDelayMs: SETTLE_MS,
  });

  useEffect(() => {
    if (!focused && checkTimerRef.current !== null) {
      clearTimeout(checkTimerRef.current);
      checkTimerRef.current = null;
    }
  }, [focused]);

  useEffect(() => {
    return () => {
      if (checkTimerRef.current !== null) {
        clearTimeout(checkTimerRef.current);
        checkTimerRef.current = null;
      }
    };
  }, []);

  const checkNow = async () => {
    setChecking(true);
    try {
      await maglevEngine.runFeedCheckNow();
      // The check runs in the background; look again once it has had time to start.
      if (checkTimerRef.current !== null) clearTimeout(checkTimerRef.current);
      checkTimerRef.current = setTimeout(() => {
        checkTimerRef.current = null;
        if (focusedRef.current && AppState.currentState === 'active') void refresh();
      }, 2500);
    } catch {
      // Status below keeps showing the last known state.
    } finally {
      setChecking(false);
    }
  };

  const saveRule = (rule: FeedRule) => {
    updateFeedAutomation((p) => ({
      rules: p.rules.some((r) => r.id === rule.id) ? p.rules.map((r) => (r.id === rule.id ? rule : r)) : [...p.rules, rule],
    }));
    setEditing(null);
  };

  const deleteRule = (id: string) => {
    updateFeedAutomation((p) => ({ rules: p.rules.filter((r) => r.id !== id) }));
    setEditing(null);
  };

  return (
    <SettingsPage title={settingsACopy.feeds.autoDownload}>
      <Stack.Screen options={{ headerShown: false }} />
      <Card>
        <ListRow
          icon="feeds"
          title={settingsACopy.feeds.downloadNewItemsAutomatically}
          subtitle={settingsACopy.feeds.autoDownloadHint}
          accessory={
            <Toggle
              value={auto.enabled}
              onValueChange={(enabled) => updateFeedAutomation({ enabled })}
              accessibilityLabel={settingsACopy.feeds.downloadNewItemsAutomatically}
            />
          }
        />
      </Card>

      <ChipGroup
        label={settingsACopy.feeds.checkEvery}
        options={INTERVALS.map((m) => ({ value: m, label: settingsACopy.feeds.checkIntervalMinutes({ minutes: m }) }))}
        value={auto.intervalMins}
        onChange={(intervalMins) => updateFeedAutomation({ intervalMins })}
      />

      <View style={styles.section}>
        <SectionHeader title={settingsACopy.feeds.rules} />
        {loadedFeeds !== null && feeds.length === 0 ? (
          <EmptyBlock icon="feeds" title={empty.settingsFeedRulesNoFeeds.title} body={empty.settingsFeedRulesNoFeeds.body} />
        ) : null}
        {auto.rules.length === 0 ? (
          feeds.length > 0 ? <EmptyBlock icon="feeds" title={empty.settingsFeedRules.title} body={empty.settingsFeedRules.body} /> : null
        ) : (
          <Card>
            {auto.rules.map((r) => (
              <ListRow
                key={r.id}
                title={r.name || settingsACopy.feeds.untitledRule}
                subtitle={ruleSubtitle(r, feeds)}
                value={r.enabled ? undefined : settingsACopy.feeds.off}
                onPress={() => setEditing({ rule: r, isNew: false })}
              />
            ))}
          </Card>
        )}
        {feeds.length > 0 ? (
          <Button label={settingsACopy.feeds.addRule} icon="plus" variant="secondary" onPress={() => setEditing({ rule: newFeedRule(), isNew: true })} />
        ) : (
          <Button label={settingsACopy.feeds.openFeeds} icon="feeds" variant="secondary" onPress={openFeeds} />
        )}
      </View>

      <View style={styles.section}>
        <SectionHeader title={settingsACopy.feeds.status} />
        <Card>
          <ListRow title={settingsACopy.feeds.lastChecked} value={status?.lastRunAt ? relativeTime(status.lastRunAt) : settingsACopy.feeds.notYet} />
          <ListRow title={settingsACopy.feeds.addedSoFar} value={String(status?.addedTotal ?? 0)} />
          <ListRow title={settingsACopy.feeds.waitingToBeAdded} value={String(status?.pending ?? 0)} />
        </Card>
        {status?.lastError ? (
          <Text style={styles.error} accessibilityRole="alert">
            {feedStatusErrorText(status.lastError)}
          </Text>
        ) : null}
        <Button label={settingsACopy.feeds.checkNow} icon="recheck" variant="secondary" loading={checking} onPress={checkNow} />
      </View>

      {editing ? (
        <RuleEditorSheet
          visible
          rule={editing.rule}
          isNew={editing.isNew}
          feeds={feeds}
          itemsByFeed={itemsByFeed}
          onClose={() => setEditing(null)}
          onSave={saveRule}
          onDelete={() => deleteRule(editing.rule.id)}
        />
      ) : null}
      {openFeedsDialog}
    </SettingsPage>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    section: { gap: spacing.sm },
    error: { ...type.body, fontSize: type.size.md, color: c.danger },
  });
