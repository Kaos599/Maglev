import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { FeedRule } from 'maglev-engine';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, radius, spacing, type } from '../../constants/theme';
import { RuleRemoval } from '../settings/RuleRemoval';
import { haptic } from '../../constants/haptics';
import { Button, ButtonPair, Chip, ListRow, LoadingDots, Sheet, TextField, Toggle } from '../ui';
import type { Feed, FeedItem } from '../../utils/feeds';
import { isInvalidPattern, matchItem } from '../../utils/feedRules';
import { discoveryCopy } from '../../constants/discoveryCopy.ts';

const PREVIEW_MAX = 8;

export interface RuleEditorSheetProps {
  visible: boolean;
  rule: FeedRule;
  isNew: boolean;
  feeds: Feed[];
  /** Items from the feeds as currently loaded, by feed id. Missing means not loaded yet. */
  itemsByFeed: Record<string, FeedItem[] | undefined>;
  onClose: () => void;
  onSave: (rule: FeedRule) => void;
  onDelete?: () => void;
}

export function RuleEditorSheet({ visible, rule, isNew, feeds, itemsByFeed, onClose, onSave, onDelete }: RuleEditorSheetProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [draft, setDraft] = useState<FeedRule>(rule);
  const [page, setPage] = useState<'editor' | 'delete'>('editor');

  useEffect(() => {
    if (visible) {
      setDraft(rule);
      setPage('editor');
    }
  }, [visible, rule]);

  const set = (patch: Partial<FeedRule>) => setDraft((d) => ({ ...d, ...patch }));
  const allFeeds = draft.feedIds.length === 0;
  const toggleFeed = (id: string) =>
    set({ feedIds: draft.feedIds.includes(id) ? draft.feedIds.filter((f) => f !== id) : [...draft.feedIds, id] });

  const watched = allFeeds ? feeds : feeds.filter((f) => draft.feedIds.includes(f.id));
  const loaded = watched.some((f) => itemsByFeed[f.id]);
  const matches = useMemo(() => {
    const out: FeedItem[] = [];
    for (const f of watched) {
      for (const item of itemsByFeed[f.id] ?? []) if (matchItem(draft, item.title).match) out.push(item);
    }
    return out;
  }, [watched, itemsByFeed, draft]);

  const badInclude = isInvalidPattern(draft.include);
  const badExclude = isInvalidPattern(draft.exclude);
  const noInclude = draft.include.trim() === '';
  const canSave = !noInclude && !badInclude && !badExclude;

  const edit = () => setPage('editor');
  const deleting = page === 'delete' && !isNew && onDelete;

  return (
    <Sheet
      visible={visible}
      title={deleting ? discoveryCopy.feeds.ruleDeleteTitle : isNew ? discoveryCopy.feeds.ruleNew : discoveryCopy.feeds.ruleEdit}
      onClose={page === 'editor' ? onClose : edit}
    >
      {deleting ? (
        <RuleRemoval
          target={rule.name || rule.include}
          onCancel={edit}
          onConfirm={deleting}
        />
      ) : (
        <>
          <View style={styles.field}>
            <TextField
              onSurface
              label={discoveryCopy.feeds.ruleName}
              value={draft.name}
              onChangeText={(name) => set({ name })}
              placeholder={discoveryCopy.feeds.ruleNameExample({ name: 'My show in 1080p' /* i18n-ok: fixed example rule name */ })}
              size="lg"
              accessibilityLabel={discoveryCopy.feeds.ruleNameLabel}
            />
          </View>

          <Text style={styles.label}>{discoveryCopy.feeds.feedsToWatch}</Text>
          <View style={styles.wrap}>
            <Chip label={discoveryCopy.feeds.allFeeds} role="checkbox" selected={allFeeds} onPress={() => set({ feedIds: [] })} />
            {feeds.map((f) => (
              <Chip key={f.id} label={f.name} role="checkbox" selected={draft.feedIds.includes(f.id)} onPress={() => toggleFeed(f.id)} />
            ))}
          </View>

          <View style={styles.field}>
            <TextField
              onSurface
              label={discoveryCopy.feeds.includeLabel}
              value={draft.include}
              onChangeText={(include) => set({ include })}
              placeholder={"show name 1080p" /* i18n-ok: example title terms */}
              mono
              size="lg"
              help={discoveryCopy.feeds.includeHelp}
              error={badInclude ? discoveryCopy.feeds.invalidInclude : noInclude && draft.include !== '' ? discoveryCopy.feeds.enterWord : undefined}
              accessibilityLabel={discoveryCopy.feeds.includeAccessibility}
            />
          </View>

          <View style={styles.field}>
            <TextField
              onSurface
              label={discoveryCopy.feeds.skipLabel}
              value={draft.exclude}
              onChangeText={(exclude) => set({ exclude })}
              placeholder={"cam hdts" /* i18n-ok: example title terms */}
              mono
              size="lg"
              help={discoveryCopy.feeds.excludeHelp}
              error={badExclude ? discoveryCopy.feeds.invalidExclude : undefined}
              accessibilityLabel={discoveryCopy.feeds.skipLabel}
            />
          </View>

          <View style={styles.toggles}>
            <ListRow
              title={discoveryCopy.feeds.skipExistingTitle}
              subtitle={discoveryCopy.feeds.skipExistingSubtitle}
              accessory={
                <Toggle
                  value={draft.episodes === 'new_only'}
                  onValueChange={(on) => set({ episodes: on ? 'new_only' : 'all' })}
                  accessibilityLabel={discoveryCopy.feeds.skipExistingTitle}
                />
              }
            />
            <ListRow
              title={discoveryCopy.feeds.startPaused}
              subtitle={discoveryCopy.feeds.startPausedSubtitle}
              accessory={<Toggle value={draft.startPaused} onValueChange={(startPaused) => set({ startPaused })} accessibilityLabel={discoveryCopy.feeds.startPaused} />}
            />
            <ListRow
              title={discoveryCopy.feeds.ruleEnabled}
              accessory={<Toggle value={draft.enabled} onValueChange={(enabled) => set({ enabled })} accessibilityLabel={discoveryCopy.feeds.ruleEnabled} />}
            />
          </View>

          <Text style={styles.label}>{discoveryCopy.feeds.preview}</Text>
          {watched.length === 0 ? (
            <Text style={styles.hint}>{discoveryCopy.feeds.addFeedForPreview}</Text>
          ) : !loaded ? (
            <View style={styles.loading} accessible accessibilityRole="progressbar" accessibilityLabel={discoveryCopy.feeds.loadingFeeds} accessibilityState={{ busy: true }}>
              <LoadingDots color={colors.textMuted} />
              <Text style={styles.loadingText}>{discoveryCopy.feeds.loadingFeeds}</Text>
            </View>
          ) : noInclude ? (
            <Text style={styles.hint}>{discoveryCopy.feeds.addWordForPreview}</Text>
          ) : matches.length === 0 ? (
            <Text style={styles.hint}>{discoveryCopy.feeds.noPreviewMatches}</Text>
          ) : (
            <View style={styles.preview} accessibilityLiveRegion="polite">
              <Text style={styles.previewCount}>{discoveryCopy.feeds.previewCount(matches.length)}</Text>
              {matches.slice(0, PREVIEW_MAX).map((m) => (
                <Text key={`${m.feedId}:${m.id}`} style={styles.previewItem} numberOfLines={2}>
                  {m.title}
                </Text>
              ))}
              {matches.length > PREVIEW_MAX ? <Text style={styles.hint}>{discoveryCopy.feeds.moreMatches({ count: matches.length - PREVIEW_MAX })}</Text> : null}
            </View>
          )}
          <Text style={styles.hint}>{discoveryCopy.feeds.ruleHelp}</Text>

          <View style={styles.actions}>
            {onDelete && !isNew ? (
              <Button label={discoveryCopy.feeds.deleteRule} variant="danger" fullWidth onPress={() => {
                haptic('warn');
                setPage('delete');
              }} />
            ) : null}
            <ButtonPair>
              <Button
                label={discoveryCopy.feeds.save}
                guardKey="save-rule"
                fullWidth
                disabled={!canSave}
                onPress={() => onSave({ ...draft, name: draft.name.trim() || draft.include.trim().slice(0, 40) })}
              />
              <Button label={discoveryCopy.feeds.cancel} variant="secondary" guardKey="cancel-rule" fullWidth onPress={onClose} />
            </ButtonPair>
          </View>
        </>
      )}
    </Sheet>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    label: { ...type.body, fontSize: type.size.md, color: c.textMuted, marginTop: spacing.md, marginBottom: spacing.sm },
    wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    field: { marginTop: spacing.md },
    hint: { ...type.body, fontSize: type.size.sm, color: c.textMuted, marginTop: spacing.xs },
    loading: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    loadingText: { ...type.body, fontSize: type.size.sm, color: c.textMuted, flexShrink: 1 },
    toggles: { marginTop: spacing.md },
    preview: { gap: spacing.xs, padding: spacing.md, borderRadius: radius.md, borderWidth: 1, borderColor: c.border, backgroundColor: c.bg },
    previewCount: { ...type.bodyStrong, fontSize: type.size.md, color: c.accentText },
    previewItem: { ...type.mono, fontSize: type.size.sm, color: c.text },
    actions: { gap: spacing.sm, marginTop: spacing.xl },
  });
