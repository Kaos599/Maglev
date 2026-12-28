import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, radius, spacing, type } from '../../constants/theme';
import { browserTabs } from '../../constants/copy';
import { getGroup, groupTabs, nextGroupColor, pickerGroups, type GroupMeta, type Tab, type TabsState } from '../../utils/browser/tabs';
import { Button, IconButton, PressableScale } from '../ui';
import { afterSheetCloses } from './FloatingSheet';
import { GroupPicker } from './GroupPicker';
import { GroupSheet } from './GroupSheet';
import { TabPreviewContent, previewTitle, tabGrid } from './TabPreviewCard';
import type { GroupActions } from './useGroupActions';

const S = browserTabs.switcher;

interface TabSelectionProps {
  state: TabsState;
  /** All eligible tabs in this scope, in display order. Search never limits this list. */
  tabs: Tab[];
  groups: Pick<GroupActions, 'closeSelected' | 'moveSelected'>;
  renderTabIcon: (tab: Tab) => React.ReactNode;
  previewFor: (tab: Tab) => React.ReactNode;
  onFinish: (destination?: string) => void;
}

type Choice = Pick<Tab, 'id' | 'group' | 'private'>;
const choice = ({ id, group, private: priv }: Tab): Choice => ({ id, group, private: priv });
const sameKind = (a: Choice, b: Choice) => (a.private === true) === (b.private === true);

/** A selection holds membership and kind only. A moved, closed or newly ineligible tab invalidates the action. */
export function TabSelection({ state, tabs, groups, renderTabIcon, previewFor, onFinish }: TabSelectionProps) {
  const { colors } = useTheme();
  const s = useMemo(() => makeStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const { width, fontScale } = useWindowDimensions();
  const { columns, cardWidth, rowHeight } = tabGrid(width - insets.left - insets.right, fontScale);
  const [picked, setPicked] = useState<Choice[]>([]);
  const [overlay, setOverlay] = useState<'picker' | 'pending' | 'create' | null>(null);
  const [changed, setChanged] = useState(false);
  const trigger = useRef<any>(null);
  const stale = picked.some(p => !tabs.some(t => t.id === p.id && t.group === p.group && sameKind(t, p)));
  const selected = stale ? [] : picked;
  const ids = selected.map(t => t.id);
  const count = ids.length;
  const first = selected[0];
  const kind = first ?? tabs.find(t => t.id === state.activeId) ?? tabs[0];
  const eligible = tabs.filter(t => sameKind(t, kind));
  const all = count > 0 && count === eligible.length;
  const canUngroup = selected.some(t => getGroup(state, t.group));
  const reset = () => {
    setOverlay(null);
    setPicked([]);
    setChanged(true);
  };
  useEffect(() => {
    if (!tabs.length) onFinish();
    else if (stale) reset();
  }, [tabs.length, stale, onFinish]);
  const update = (items: Choice[]) => {
    setOverlay(null);
    setChanged(false);
    setPicked(items);
  };
  const targets = first ? pickerGroups(state, first.id).filter(g => selected.some(t => t.group !== g.id)) : [];
  const move = (target: string | GroupMeta | null) => {
    if (!count || (typeof target === 'string' && !targets.some(g => g.id === target))) return reset();
    const destination = groups.moveSelected(ids, target);
    if (destination === false) return reset();
    onFinish(destination ?? undefined);
  };
  const close = () => {
    if (!count || !groups.closeSelected(ids)) return reset();
    onFinish();
  };

  return (
    <View style={[s.root, { paddingTop: insets.top, paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right }]} accessibilityViewIsModal>
      <View style={s.bar}>
        <IconButton icon="back" accessibilityLabel={S.cancelSelection} onPress={() => onFinish()} />
        <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={s.heading}>{S.selected(count)}</Text>
        <IconButton icon={all ? 'checkbox-empty' : 'select'} accessibilityLabel={all ? S.deselectAll : S.selectAll}
          onPress={() => update(all ? [] : eligible.map(choice))} />
      </View>
      {changed || eligible.length < tabs.length ? (
        <Text style={s.hint} accessibilityLiveRegion="polite">{changed ? S.selectAgain : S.oneKind}</Text>
      ) : null}
      {count > 0 && (
        <View style={s.actions}>
          <Button label={S.group} accessibilityLabel={S.groupSelected} variant="secondary" compact buttonRef={trigger} onPress={() => setOverlay('picker')} />
          {canUngroup && <Button label={browserTabs.groups.ungroup} accessibilityLabel={S.ungroupSelected} variant="secondary" compact onPress={() => move(null)} />}
          <Button label={S.close} accessibilityLabel={S.closeSelected} variant="danger" guardKey={JSON.stringify(ids)} compact onPress={close} />
        </View>
      )}
      <FlatList
        key={columns} data={tabs} keyExtractor={item => item.id} numColumns={columns}
        columnWrapperStyle={columns > 1 ? s.pair : undefined} contentContainerStyle={s.list}
        renderItem={({ item }) => {
          const checked = ids.includes(item.id);
          const disabled = !!first && !sameKind(first, item);
          return (
            <View style={[s.card, { width: cardWidth, height: rowHeight }, checked && s.checked, disabled && s.disabled]}>
              <PressableScale
                style={s.main} disabled={disabled} accessibilityRole="checkbox"
                accessibilityLabel={S.selectTab(previewTitle(item))} accessibilityState={{ checked, disabled }}
                onPress={() => {
                  if (disabled) return;
                  update(checked ? selected.filter(t => t.id !== item.id) : [...selected, choice(item)]);
                }}
              >
                <TabPreviewContent tab={item} checked={checked} compact={columns === 1}
                  icon={renderTabIcon(item)} preview={previewFor(item)} />
              </PressableScale>
            </View>
          );
        }}
      />
      <GroupPicker visible={count > 0 && overlay === 'picker'} title={S.groupSelected}
        tabTitle={S.selected(count)} returnFocusRef={trigger} currentId={null}
        groups={targets.map(group => ({ group, count: groupTabs(state, group.id).length }))}
        onPick={move} onClose={() => setOverlay(null)}
        onNewGroup={() => {
          setOverlay('pending');
          afterSheetCloses(() => setOverlay(current => current === 'pending' ? 'create' : current));
        }}
      />
      <GroupSheet visible={count > 0 && overlay === 'create'} mode="create" focus="name"
        initial={{ name: '', color: nextGroupColor(state) }} returnFocusRef={trigger}
        onSubmit={move} onClose={() => setOverlay(null)} />
    </View>
  );
}

const makeStyles = (c: ThemeColors) => StyleSheet.create({
  root: { ...StyleSheet.absoluteFill, backgroundColor: c.bg, zIndex: 11 },
  bar: { flexDirection: 'row', alignItems: 'center', minHeight: 56, paddingHorizontal: spacing.xs, gap: spacing.sm },
  heading: { flex: 1, ...type.heading, fontSize: type.size.lg, color: c.text },
  hint: { ...type.body, fontSize: type.size.md, color: c.textMuted, paddingHorizontal: spacing.md, paddingBottom: spacing.sm },
  actions: { flexDirection: 'row', gap: spacing.sm, paddingHorizontal: spacing.md, flexWrap: 'wrap' },
  list: { padding: spacing.md, gap: spacing.sm },
  pair: { gap: spacing.sm },
  card: { backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, borderRadius: radius.md, overflow: 'hidden' },
  checked: { borderWidth: 2, borderColor: c.accent },
  disabled: { opacity: 0.5 },
  main: { flex: 1 },
});
