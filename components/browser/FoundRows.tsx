import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { FlatList, StyleSheet } from 'react-native';
import type { FoundItem } from 'maglev-engine';
import { useEngineTelemetry } from '../../context/EngineContext';
import { FoundRow, type FoundRowProps } from './FoundRow';
import { matchTransfers } from './foundTransfers';
import { NONE_PLAYING, movingIds } from './nowPlaying';

/**
 * Which listed files are in Transfers. The downloads change every second while one runs, so they are read here, apart
 * from the list, and the list hears only when a match comes or goes. Mounted only while the sheet is open.
 */
export function TransferMatches({ items, onChange }: { items: readonly FoundItem[]; onChange: (matches: ReadonlyMap<string, string>, opened: boolean) => void }) {
  const { downloads } = useEngineTelemetry();
  const matches = useMemo(() => matchTransfers(items, downloads), [items, downloads]);
  const key = [...matches].flat().join(' ');
  const told = useRef(false);
  // Before the first paint, so a row never shows without its tag. The first report after opening says so: what the list
  // was sorted and filtered by until then is from the last time it was open.
  useLayoutEffect(() => {
    onChange(matches, !told.current);
    told.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return null;
}

type RowHandlers = Pick<FoundRowProps, 'onPress' | 'onLongPress' | 'onRemove' | 'onTest' | 'onNode'>;

export interface FoundRowsProps extends RowHandlers {
  shown: readonly FoundItem[];
  nameOf: (item: FoundItem) => string;
  transfers: ReadonlyMap<string, string>;
  playingIds: ReadonlySet<string>;
  refused?: Readonly<Record<string, string>>;
  /** Null: not selecting. */
  picked: ReadonlySet<string> | null;
  userAgent: string;
  smallIds: ReadonlySet<string>;
  outsideIds: ReadonlySet<string>;
  /** A new value sends the list back to the top. */
  sorted: unknown;
  /** Scrolls away with the rows. */
  header?: React.JSX.Element;
  /** Comes after the last row. */
  footer?: React.JSX.Element;
  /** The list was scrolled or took focus. */
  onTouch: () => void;
}

export function FoundRows({ shown, nameOf, transfers, playingIds, refused, picked, userAgent, smallIds, outsideIds, sorted, header, footer, onTouch, onPress, onLongPress, onRemove, onTest, onNode }: FoundRowsProps) {
  // Rows are drawn a few screens ahead. Only the ones that can be seen may animate.
  const [moving, setMoving] = useState(NONE_PLAYING);
  const onScreen = useRef(NONE_PLAYING);
  const latest = useRef(playingIds);
  const sync = useCallback(() => setMoving((last) => movingIds(latest.current, onScreen.current, last)), []);
  useEffect(() => {
    latest.current = playingIds;
    sync();
  }, [playingIds, sync]);
  const onViewable = useCallback(({ viewableItems }: { viewableItems: { key: string }[] }) => {
    onScreen.current = new Set(viewableItems.map((v) => v.key));
    sync();
  }, [sync]);
  const list = useRef<FlatList<FoundItem>>(null);
  useEffect(() => {
    list.current?.scrollToOffset({ offset: 0, animated: false });
  }, [sorted]);
  const selecting = picked !== null;
  const renderItem = useCallback(({ item }: { item: FoundItem }) => (
    <FoundRow
      item={item}
      name={nameOf(item)}
      userAgent={userAgent}
      inTransfers={transfers.has(item.id)}
      playing={playingIds.has(item.id)}
      moving={moving.has(item.id)}
      device={transfers.has(item.id) ? undefined : refused?.[item.url]}
      selecting={selecting}
      checked={picked?.has(item.id) ?? false}
      small={smallIds.has(item.id)}
      outside={outsideIds.has(item.id)}
      onPress={onPress}
      onLongPress={onLongPress}
      onRemove={onRemove}
      onTest={onTest}
      onNode={onNode}
    />
  ), [nameOf, userAgent, transfers, playingIds, moving, refused, selecting, picked, smallIds, outsideIds, onPress, onLongPress, onRemove, onTest, onNode]);
  return (
    <FlatList
      ref={list}
      data={shown}
      keyExtractor={(i) => i.id}
      style={styles.list}
      // Only rows near the screen are drawn, and only drawn rows look up their size first.
      initialNumToRender={10}
      maxToRenderPerBatch={6}
      windowSize={5}
      onViewableItemsChanged={onViewable}
      onScrollBeginDrag={onTouch}
      onFocus={onTouch}
      // The first tap on a row counts while the search keyboard is up.
      keyboardShouldPersistTaps="handled"
      ListHeaderComponent={header}
      ListFooterComponent={footer}
      renderItem={renderItem}
    />
  );
}

const styles = StyleSheet.create({
  list: { flexGrow: 1, flexShrink: 1 },
});
