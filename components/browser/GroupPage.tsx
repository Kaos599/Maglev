import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, I18nManager, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { decisionCopy } from '../../constants/decisionCopy';
import { browserCopy as bc } from '../../constants/browserCopy';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, motion, radius, spacing, touch, type } from '../../constants/theme';
import { browserTabs } from '../../constants/copy';
import { haptic } from '../../constants/haptics';
import { GROUP_COLORS, GROUP_NAME_MAX, type GroupMeta, type Tab, type TabGroup } from '../../utils/browser/tabs';
import { notePressed, overlayOpened, returnFocusTo } from '../../utils/lastPressed';
import { NEVER_DP, useReduceMotion } from '../motion';
import { PixelIcon } from '../PixelIcon';
import { Button, ButtonPair, IconButton, ListRow, PressableScale, Sheet, TextField } from '../ui';
import { afterSheetCloses } from './FloatingSheet';
import { GroupDot, colourName, groupTitle } from './groupParts';
import { TabPreviewCard, previewTitle, tabGrid } from './TabPreviewCard';

const G = browserTabs.groups;
const LONG_PRESS_MS = 300;
/** A lift that moves less than this is a long-press: it opens the tab's menu instead of moving the tab. */
const STILL_DP = 8;

export interface GroupPageProps {
  group: TabGroup;
  /** The group's tabs, in group order. */
  tabs: Tab[];
  renderTabIcon: (tab: Tab) => React.ReactNode;
  previewFor?: (tab: Tab) => React.ReactNode;
  activeId: string;
  onBack: () => void;
  onSelect: (id: string) => void;
  onCloseTab: (id: string) => void;
  onNewTab: () => void;
  onSelectTabs?: () => void;
  onUpdateGroup: (meta: GroupMeta) => void;
  /** Gives the owning switcher's Back handler first refusal while the header is editing. */
  editorBackRef?: React.RefObject<(() => boolean) | null>;
  onUngroup: () => void;
  onDelete: () => void;
  onCloseGroup: () => void;
  /** Long-press a row (or lift it without moving), its ⋮, or the screen reader's action: the tab's menu. `from` is the control. */
  onTabMenu: (id: string, from: TabRowPart) => void;
  onMove: (id: string, to: number) => void;
  onRemove: (id: string) => void;
  /** The colour dot and the title: the sheet hands focus back to them. */
  dotRef?: React.RefObject<any>;
  titleRef?: React.RefObject<any>;
  /** Each row's main button and ⋮ by tab id, so focus can be handed back to the row as it is after a re-render. */
  onRowNode?: (id: string, part: TabRowPart, node: any) => void;
}

/** The two controls of a tab row that open its menu. */
export type TabRowPart = 'row' | 'more';

interface DragState {
  /** Index of the lifted row, or -1. */
  active: SharedValue<number>;
  /** Slot the lifted row would drop into. */
  target: SharedValue<number>;
  dragY: SharedValue<number>;
  dragX: SharedValue<number>;
}

interface RowProps {
  tab: Tab;
  renderTabIcon: GroupPageProps['renderTabIcon'];
  previewFor?: GroupPageProps['previewFor'];
  rowHeight: number;
  cardWidth: number;
  columns: number;
  index: number;
  count: number;
  active: boolean;
  drag: DragState;
  removeTop: React.RefObject<number>;
  onLift: (lifted: boolean) => void;
  onOverRemove: (over: boolean) => void;
  onSelect: (id: string) => void;
  onCloseTab: (id: string) => void;
  onTabMenu: (id: string, from: TabRowPart) => void;
  onMove: (id: string, to: number) => void;
  onRemove: (id: string) => void;
  onRowNode?: (id: string, part: TabRowPart, node: any) => void;
}

function GroupTabRow({ tab, renderTabIcon, previewFor, rowHeight, cardWidth, columns, index, count, active, drag, removeTop, onLift, onOverRemove, onSelect, onCloseTab, onTabMenu, onMove, onRemove, onRowNode }: RowProps) {
  const reduceMotion = useReduceMotion();
  const step = rowHeight + spacing.sm;
  const stepX = cardWidth + spacing.sm;
  const direction = I18nManager?.isRTL ? -1 : 1;
  // The pan callbacks run on the JS thread (runOnJS), so they read the latest props through a ref.
  const live = useRef({ index, count, tab, onMove, onRemove, onTabMenu, onLift, onOverRemove });
  live.current = { index, count, tab, onMove, onRemove, onTabMenu, onLift, onOverRemove };
  const lifted = useRef(false);
  // The main button: the screen reader's "Add to group" action opens the menu from it, so it counts as the opener.
  const mainRef = useRef<any>(null);
  const moved = useRef(0);
  const over = useRef(false);

  const pan = usePanGesture({
    activateAfterLongPress: LONG_PRESS_MS,
    minDistance: NEVER_DP,
    runOnJS: true,
    onActivate: () => {
      lifted.current = true;
      moved.current = 0;
      over.current = false;
      drag.dragY.value = 0;
      drag.dragX.value = 0;
      drag.target.value = live.current.index;
      drag.active.value = live.current.index;
      live.current.onLift(true);
      haptic('tap');
    },
    onUpdate: (e) => {
      if (!lifted.current) return;
      const { index: at, count: n } = live.current;
      moved.current = Math.max(moved.current, Math.abs(e.translationY), Math.abs(e.translationX));
      const isOver = removeTop.current > 0 && e.absoluteY >= removeTop.current;
      if (isOver !== over.current) {
        over.current = isOver;
        live.current.onOverRemove(isOver);
        haptic('select');
      }
      const x = columns === 1 ? 0 : e.translationX;
      drag.dragY.value = e.translationY;
      drag.dragX.value = x;
      const row = Math.round(Math.floor(at / columns) + e.translationY / step);
      const col = Math.max(0, Math.min(columns - 1, Math.round(at % columns + direction * x / stepX)));
      const slot = Math.max(0, Math.min(n - 1, row * columns + col));
      if (!isOver && slot !== drag.target.value) {
        drag.target.value = slot;
        haptic('select');
      }
    },
    onFinalize: (e) => {
      if (!lifted.current) return;
      lifted.current = false;
      const { index: at, tab: t, onMove: move, onRemove: remove, onTabMenu: menu, onLift: lift, onOverRemove: overRemove } = live.current;
      const slot = drag.target.value;
      const wasOver = over.current;
      over.current = false;
      lift(false);
      overRemove(false);
      const reset = () => {
        drag.active.value = -1;
        drag.dragY.value = 0;
        drag.dragX.value = 0;
        drag.target.value = -1;
      };
      if (e.canceled) {
        // The system took the gesture away (a call, a back swipe): nothing was dropped, so put the row back.
        reset();
      } else if (moved.current < STILL_DP) {
        reset();
        menu(t.id, 'row');
      } else if (wasOver) {
        reset();
        remove(t.id);
      } else if (slot !== at) {
        // The shared values reset once the new order has rendered (see GroupPage), so the row never jumps.
        move(t.id, slot);
      } else reset();
    },
  });

  const rowStyle = useAnimatedStyle(() => {
    const a = drag.active.value;
    const t = drag.target.value;
    if (a === index) return { transform: [{ translateX: drag.dragX.value }, { translateY: drag.dragY.value }], zIndex: 10 };
    let destination = index;
    if (a >= 0) {
      if (a < t && index > a && index <= t) destination = index - 1;
      else if (a > t && index >= t && index < a) destination = index + 1;
    }
    const dx = direction * ((destination % columns) - (index % columns)) * stepX;
    const dy = (Math.floor(destination / columns) - Math.floor(index / columns)) * step;
    return { transform: [
      { translateX: reduceMotion ? dx : withTiming(dx, { duration: motion.duration.fast }) },
      { translateY: reduceMotion ? dy : withTiming(dy, { duration: motion.duration.fast }) },
    ], zIndex: 0 };
  });

  const title = previewTitle(tab);
  return (
    <GestureDetector gesture={pan}>
      <Animated.View style={[{ width: cardWidth, height: rowHeight }, rowStyle]}>
        <TabPreviewCard tab={tab} icon={renderTabIcon(tab)} preview={previewFor?.(tab)} compact={columns === 1} active={active}
          onSelect={() => { haptic('select'); onSelect(tab.id); }}
          onClose={() => { haptic('tap'); onCloseTab(tab.id); }}
          onMore={() => onTabMenu(tab.id, 'more')} moreLabel={G.tabMenuLabel(title, index + 1, count)}
          onLongPress={() => {}} delayLongPress={LONG_PRESS_MS - 50}
          mainRef={(node: any) => { mainRef.current = node; onRowNode?.(tab.id, 'row', node); }}
          moreRef={(node: any) => onRowNode?.(tab.id, 'more', node)}
          accessibilityActions={[
            ...(index > 0 ? [{ name: 'moveUp', label: G.moveUp }] : []),
            ...(index < count - 1 ? [{ name: 'moveDown', label: G.moveDown }] : []),
            { name: 'remove', label: G.removeFromGroup }, { name: 'longpress', label: G.addToGroup },
          ]}
          onAccessibilityAction={(e) => {
            const name = e.nativeEvent.actionName;
            if (name === 'moveUp' || name === 'moveDown') {
              const to = name === 'moveUp' ? index - 1 : index + 1;
              onMove(tab.id, to);
              AccessibilityInfo.announceForAccessibility(bc.tabs.position({ title, position: to + 1, count }));
            } else if (name === 'remove') onRemove(tab.id);
            else if (name === 'longpress') { notePressed(mainRef); onTabMenu(tab.id, 'row'); }
          }} />
      </Animated.View>
    </GestureDetector>
  );
}

type Editor = { groupId: string; field: 'name' | 'colour' };

/** Keep draft keystrokes local so they never refresh or move the grid underneath. */
function InlineName({ name, finish }: { name: string; finish: (meta?: GroupMeta) => void }) {
  const [draft, setDraft] = useState(name);
  const save = () => finish({ name: draft.trim() });
  return (
    <TextField
      accessibilityLabel={bc.group.name} value={draft} onChangeText={setDraft}
      autoFocus selectTextOnFocus maxLength={GROUP_NAME_MAX} placeholder={G.namePlaceholder}
      autoCapitalize="sentences" autoComplete="off" importantForAutofill="no" returnKeyType="done"
      onSubmitEditing={save} onBlur={save}
      onKeyPress={event => { if (event.nativeEvent.key === 'Escape') finish(); }}
      onAccessibilityEscape={() => finish()}
    />
  );
}

/** One group, full screen: its tabs in group order, "+" for a new tab in it, and a menu. Hold a row and drag to reorder, or use its ⋮ menu. */
export function GroupPage(props: GroupPageProps) {
  const { group, tabs, activeId, onBack, onNewTab, onUngroup, onDelete, dotRef, titleRef } = props;
  const { colors } = useTheme();
  const s = useMemo(() => makeStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  // Every drop slot must grow with the two lines inside it at larger text sizes.
  const { width, fontScale } = useWindowDimensions();
  const { columns, rowHeight, cardWidth } = tabGrid(width - insets.left - insets.right, fontScale);
  const [menuOpen, setMenuOpen] = useState(false);
  const [editor, setEditor] = useState<Editor | null>(null);
  const session = useRef<Editor | null>(null);
  const checkedSwatch = useRef<any>(null);
  const editing = editor?.groupId === group.id ? editor : null;
  const palette = editing?.field === 'colour';
  const begin = (field: Editor['field'], fromMenu = false) => {
    const token = { groupId: group.id, field };
    session.current = token;
    const show = () => { if (session.current === token) setEditor(token); };
    if (fromMenu) afterSheetCloses(show);
    else show();
  };
  // Submit and blur can fire together. Only the current editor can write, once.
  const finish = (meta?: GroupMeta) => {
    if (!editing || session.current !== editing) return;
    session.current = null;
    setEditor(null);
    if ((meta?.name !== undefined && meta.name !== group.name) || (meta?.color && meta.color !== group.color)) {
      haptic('select');
      props.onUpdateGroup(meta);
    }
  };
  useLayoutEffect(() => () => { session.current = null; }, [group.id]);
  useLayoutEffect(() => {
    if (editor && !editing) setEditor(null);
    if (!editing) return;
    const overlay = overlayOpened();
    if (palette) returnFocusTo(checkedSwatch);
    return () => returnFocusTo(palette ? dotRef : titleRef, overlay);
  }, [editor, editing, palette, dotRef, titleRef]);
  const editorBackRef = props.editorBackRef;
  useLayoutEffect(() => {
    if (!editorBackRef) return;
    editorBackRef.current = () => {
      if (!session.current) return false;
      session.current = null;
      setEditor(null);
      return true;
    };
    return () => { editorBackRef.current = null; };
  }, [editorBackRef]);
  const [dragging, setDragging] = useState(false);
  const [overRemove, setOverRemove] = useState(false);
  const removeRef = useRef<React.ComponentRef<typeof View>>(null);
  /** The top of the "Remove from group" target on screen, measured when it appears; 0 while there is none. */
  const removeTop = useRef(0);

  const active = useSharedValue(-1);
  const target = useSharedValue(-1);
  const dragY = useSharedValue(0);
  const dragX = useSharedValue(0);
  const drag = useMemo<DragState>(() => ({ active, target, dragY, dragX }), [active, target, dragY, dragX]);
  const orderKey = tabs.map((t) => t.id).join(',');
  // Reset before paint once the new order has rendered, so the dropped row lands without a jump.
  useLayoutEffect(() => {
    active.value = -1;
    target.value = -1;
    dragY.value = 0;
    dragX.value = 0;
  }, [orderKey, active, target, dragY, dragX]);

  const onLift = useCallback((lifted: boolean) => {
    setDragging(lifted);
    if (!lifted) removeTop.current = 0;
  }, []);

  const title = groupTitle(group, tabs.length);
  const colour = colourName(group);
  const underPalette = palette ? ({
    pointerEvents: 'none', accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants',
  } as const) : undefined;
  return (
    // iOS only: on Android the tab list under this page hides itself with importantForAccessibility.
    <View style={[s.root, { paddingTop: insets.top, paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right }]} accessibilityViewIsModal>
      <View style={s.header} {...underPalette}>
        <IconButton icon="back" accessibilityLabel={editing ? browserTabs.switcher.cancel : bc.address.back} onPress={editing ? () => finish() : onBack} />
        <PressableScale pressableRef={dotRef} onPress={() => begin('colour')} accessibilityRole="button"
          accessibilityLabel={G.colourDotLabel(colour)} accessibilityState={{ expanded: palette }} style={s.dotButton}>
          <GroupDot group={group} />
        </PressableScale>
        {editing?.field === 'name' ? (
          <View style={s.titleButton}>
            <InlineName name={group.name} finish={finish} />
          </View>
        ) : (
          <PressableScale pressableRef={titleRef} onPress={() => begin('name')} accessibilityRole="button"
            accessibilityLabel={G.titleLabel(title)} style={s.titleButton}>
            <Text style={s.heading} numberOfLines={1} accessibilityRole="header">{title}</Text>
          </PressableScale>
        )}
        <IconButton icon="plus" accessibilityLabel={G.newTabInLabel(group.name)} onPress={onNewTab} />
        <IconButton icon="more" accessibilityLabel={G.menuLabel} onPress={() => setMenuOpen(true)} />
      </View>
      <ScrollView {...underPalette} contentContainerStyle={s.list} scrollEnabled={!dragging}>
        {tabs.map((t, i) => (
          <GroupTabRow
            key={t.id}
            tab={t}
            renderTabIcon={props.renderTabIcon}
            previewFor={props.previewFor}
            rowHeight={rowHeight}
            cardWidth={cardWidth}
            columns={columns}
            index={i}
            count={tabs.length}
            active={t.id === activeId}
            drag={drag}
            removeTop={removeTop}
            onLift={onLift}
            onOverRemove={setOverRemove}
            onSelect={props.onSelect}
            onCloseTab={props.onCloseTab}
            onTabMenu={props.onTabMenu}
            onMove={props.onMove}
            onRemove={props.onRemove}
            onRowNode={props.onRowNode}
          />
        ))}
      </ScrollView>
      {/* Shown only during a drag. Measured once it is laid out, so a drop below its top edge removes the tab. */}
      {dragging ? (
        <View
          ref={removeRef}
          onLayout={() => removeRef.current?.measureInWindow((_x: number, y: number) => (removeTop.current = y))}
          style={[s.remove, overRemove && s.removeOver]}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <PixelIcon name="minus" size={20} color={overRemove ? colors.text : colors.textMuted} />
          <Text style={[s.removeText, overRemove && { color: colors.text }]}>{G.removeFromGroup}</Text>
        </View>
      ) : null}
      {palette && (
        <View style={s.overlay} accessibilityViewIsModal onAccessibilityEscape={() => finish()}>
          <PressableScale containerStyle={StyleSheet.absoluteFill} onPress={() => finish()}
            accessibilityRole="button" accessibilityLabel={browserTabs.switcher.cancel}>
            <View style={s.backdrop} />
          </PressableScale>
          <View style={[s.palette, {
            top: insets.top + 56,
            start: (I18nManager.isRTL ? insets.right : insets.left) + touch.min + spacing.sm,
            maxWidth: width - insets.left - insets.right - touch.min - spacing.sm * 2,
          }]} accessibilityRole="radiogroup" accessibilityLabel={G.colourLabel}>
            {GROUP_COLORS.map(color => {
              const checked = group.color === color;
              return (
                <PressableScale key={color} style={s.swatch} pressableRef={checked ? checkedSwatch : undefined}
                  accessibilityRole="radio" accessibilityLabel={G.colours[color]} accessibilityState={{ checked, selected: checked }}
                  onPress={() => finish({ color })}>
                  <View style={[s.ring, checked && { borderColor: colors.text }]}>
                    <GroupDot group={{ color }} size={28} />
                  </View>
                </PressableScale>
              );
            })}
          </View>
        </View>
      )}
      <GroupMenu group={group} tabs={tabs} onCloseGroup={props.onCloseGroup} onSelectTabs={props.onSelectTabs} visible={menuOpen} onClose={() => setMenuOpen(false)}
        onRename={() => begin('name', true)} onChangeColour={() => begin('colour', true)} onUngroup={onUngroup} onDelete={onDelete} />
    </View>
  );
}

type GroupMenuProps = Pick<GroupPageProps, 'onSelectTabs' | 'onUngroup' | 'onDelete' | 'onCloseGroup' | 'group' | 'tabs'> & {
  onRename: () => void;
  onChangeColour: () => void;
  library?: boolean;
  recent?: boolean;
  onOpen?: () => void;
  visible: boolean;
  returnFocusRef?: React.RefObject<any>;
  onClose: () => void;
};

/** The overview card and the open group expose the same actions. */
export function GroupMenu({ visible, returnFocusRef, group, tabs, library, recent, onOpen, onCloseGroup, onClose, onSelectTabs, onRename, onChangeColour, onUngroup, onDelete }: GroupMenuProps) {
  const [deleting, setDeleting] = useState<string | null>(null);
  const target = JSON.stringify([group.id, group.name, !!recent, tabs.map(t => t.id)]);
  const confirmed = deleting === target;
  useLayoutEffect(() => {
    if (deleting && (!confirmed || !visible)) setDeleting(null);
  }, [deleting, confirmed, visible]);
  const menuRow = (fn: () => void) => () => {
    onClose();
    haptic('select');
    fn();
  };
  return (
    <Sheet visible={visible} returnFocusRef={returnFocusRef} onClose={onClose}
      title={confirmed ? G.confirmDelete(groupTitle(group, tabs.length)) : G.menuLabel}
      subtitle={confirmed ? G.deleteDetail : undefined}
      footer={confirmed ? <ButtonPair>
        <Button icon="trash" label={G.deleteGroup} variant="dangerFilled" guardKey={target} fullWidth onPress={() => { haptic('warn'); onClose(); onDelete(); }} />
        <Button label={decisionCopy.cancel.tabGroup} variant="secondary" fullWidth onPress={onClose} />
      </ButtonPair> : undefined}>
      {!confirmed ? <>
      {library && onOpen && <ListRow icon="browser" title={recent ? G.reopen : G.open} onPress={menuRow(onOpen)} />}
      {!library && <>
      {onSelectTabs && <ListRow icon="select" title={browserTabs.switcher.selectTabs} onPress={menuRow(onSelectTabs)} />}
      <ListRow icon="pencil" title={G.rename} onPress={menuRow(onRename)} />
      <ListRow icon="interface" title={G.changeColour} onPress={menuRow(onChangeColour)} />
      <ListRow icon="grid" title={G.ungroup} onPress={menuRow(onUngroup)} />
      <ListRow icon="close" title={G.closeGroup} destructive onPress={menuRow(onCloseGroup)} />
      </>}
      <ListRow icon="trash" title={G.deleteGroup} destructive onPress={() => { haptic('warn'); setDeleting(target); }} />
      </> : null}
    </Sheet>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    root: { ...StyleSheet.absoluteFill, backgroundColor: c.bg, zIndex: 11 },
    backdrop: { flex: 1, backgroundColor: c.overlay },
    overlay: { ...StyleSheet.absoluteFill },
    palette: {
      position: 'absolute', flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center',
      width: touch.min * 5 + spacing.sm * 2 + 2, padding: spacing.sm, backgroundColor: c.surfaceRaised,
      borderWidth: 1, borderColor: c.border, borderRadius: radius.md,
    },
    swatch: { width: touch.min, height: touch.min, alignItems: 'center', justifyContent: 'center' },
    ring: { borderWidth: 2, borderColor: 'transparent', borderRadius: radius.pill, padding: 2 },
    header: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.xs, minHeight: 56 },
    dotButton: { width: touch.min, height: touch.min, alignItems: 'center', justifyContent: 'center' },
    titleButton: { flex: 1, minHeight: touch.min, justifyContent: 'center' },
    heading: { ...type.heading, fontSize: type.size.lg, color: c.text },
    list: { padding: spacing.md, flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    remove: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
      minHeight: 64,
      margin: spacing.md,
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: c.borderStrong,
      borderRadius: radius.md,
    },
    removeOver: { borderColor: c.danger, borderStyle: 'solid' },
    removeText: { ...type.bodyStrong, fontSize: type.size.base, color: c.textMuted },
  });
